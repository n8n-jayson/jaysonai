-- Mahal v1 private household sync. Apply through Supabase migration tooling/SQL editor.
-- All mutations go through role-checked RPCs; the client never gets a service role key.
begin;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table public.mahal_households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table public.mahal_memberships (
  household_id uuid not null references public.mahal_households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','editor','viewer')),
  joined_email text not null check(length(joined_email) between 3 and 254),
  joined_at timestamptz not null default now(),
  primary key (household_id,user_id)
);
create index mahal_memberships_user_id on public.mahal_memberships(user_id,household_id);
create unique index mahal_single_owner on public.mahal_memberships(household_id) where role='owner';
create table public.mahal_documents (
  household_id uuid primary key references public.mahal_households(id) on delete cascade,
  version bigint not null check(version >= 1),
  data jsonb not null check(jsonb_typeof(data)='object' and octet_length(data::text)<=2097152),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
create table public.mahal_invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.mahal_households(id) on delete cascade,
  email text not null check(length(email) between 3 and 254 and email=lower(btrim(email))),
  role text not null check(role in ('editor','viewer')),
  token_hash bytea not null unique check(octet_length(token_hash)=32),
  expires_at timestamptz not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  redeemed_at timestamptz,
  redeemed_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz
);
create index mahal_invites_household on public.mahal_invites(household_id,created_at desc);
create table public.mahal_audit (
  id bigint generated always as identity primary key,
  household_id uuid not null references public.mahal_households(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  target_id uuid,
  revision bigint,
  occurred_at timestamptz not null default now()
);
create index mahal_audit_household on public.mahal_audit(household_id,occurred_at desc);
-- Optional AI rate ledger; intentionally stores no messages, context or outputs.
create table public.mahal_buddy_usage (
  household_id uuid not null references public.mahal_households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  requests integer not null check(requests > 0),
  primary key(household_id,user_id,day)
);
create index mahal_buddy_usage_day on public.mahal_buddy_usage(day,user_id);

alter table public.mahal_households enable row level security;
alter table public.mahal_memberships enable row level security;
alter table public.mahal_documents enable row level security;
alter table public.mahal_invites enable row level security;
alter table public.mahal_audit enable row level security;
alter table public.mahal_buddy_usage enable row level security;
revoke all on public.mahal_households,public.mahal_memberships,public.mahal_documents,public.mahal_invites,public.mahal_audit,public.mahal_buddy_usage from public,anon,authenticated;
grant select on public.mahal_households,public.mahal_memberships,public.mahal_documents,public.mahal_audit to authenticated;
-- No direct writes, and invite hashes/AI counters are never readable via REST.
create function private.mahal_role(h uuid) returns text language sql stable security definer
set search_path = '' as $$
  select m.role from public.mahal_memberships m
   where m.household_id=h and m.user_id=(select auth.uid())
$$;
revoke all on function private.mahal_role(uuid) from public,anon,authenticated;
grant execute on function private.mahal_role(uuid) to authenticated;
create policy mahal_households_read on public.mahal_households for select to authenticated
using (private.mahal_role(id) is not null);
create policy mahal_memberships_read on public.mahal_memberships for select to authenticated
using (user_id=(select auth.uid()) or private.mahal_role(household_id)='owner');
create policy mahal_documents_read on public.mahal_documents for select to authenticated
using (private.mahal_role(household_id) is not null);
create policy mahal_audit_read on public.mahal_audit for select to authenticated
using (private.mahal_role(household_id)='owner');

-- SECURITY DEFINER routines have fixed search path, qualified identifiers, explicit caller checks.
create function public.mahal_create_household(p_name text) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); h uuid; e text;
begin
  if u is null then raise exception 'Authentication required' using errcode='42501'; end if;
  select lower(btrim(email)) into e from auth.users where id=u and email_confirmed_at is not null;
  if e is null then raise exception 'Verify email first' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text,9042));
  if (select count(*) from public.mahal_households where owner_id=u)>=5 then raise exception 'Household limit reached' using errcode='P0001'; end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then raise exception 'Invalid household name' using errcode='22023'; end if;
  insert into public.mahal_households(name,owner_id) values(btrim(p_name),u) returning id into h;
  insert into public.mahal_memberships(household_id,user_id,role,joined_email) values(h,u,'owner',e);
  insert into public.mahal_audit(household_id,actor_id,action,target_id) values(h,u,'household_created',u);
  -- Deliberately no document until user explicitly saves one.
  return h;
end $$;

create function public.mahal_invite(p_household uuid,p_email text,p_role text)
returns table(invite_id uuid, invite_code text, expires_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); e text:=lower(btrim(p_email)); token text; i uuid; expiry timestamptz:=now()+interval '48 hours';
begin
  if u is null or private.mahal_role(p_household) is distinct from 'owner' then raise exception 'Not authorized' using errcode='42501'; end if;
  perform id from public.mahal_households where id=p_household for update;
  if private.mahal_role(p_household) is distinct from 'owner' then raise exception 'Not authorized' using errcode='42501'; end if;
  if p_role is null or p_role not in ('editor','viewer') or e is null or length(e)>254 or e !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'Invalid invitation' using errcode='22023'; end if;
  if exists(select 1 from public.mahal_memberships m join auth.users a on a.id=m.user_id where m.household_id=p_household and lower(btrim(a.email))=e) then raise exception 'Already a member' using errcode='22023'; end if;
  if (select count(*) from public.mahal_invites where household_id=p_household and created_at>now()-interval '1 day')>=30 then raise exception 'Invite limit reached' using errcode='P0001'; end if;
  update public.mahal_invites set revoked_at=now() where household_id=p_household and email=e and redeemed_at is null and revoked_at is null;
  token := encode(extensions.gen_random_bytes(32),'hex');
  insert into public.mahal_invites(household_id,email,role,token_hash,created_by,expires_at)
  values(p_household,e,p_role,extensions.digest(token,'sha256'),u,expiry) returning id into i;
  insert into public.mahal_audit(household_id,actor_id,action,target_id) values(p_household,u,'invite_created',i);
  return query select i,token,expiry;
end $$;
create function public.mahal_list_invites(p_household uuid)
returns table(id uuid,email text,role text,created_at timestamptz,expires_at timestamptz,redeemed_at timestamptz,revoked_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or private.mahal_role(p_household) is distinct from 'owner' then raise exception 'Not authorized' using errcode='42501'; end if;
  return query select i.id,i.email,i.role,i.created_at,i.expires_at,i.redeemed_at,i.revoked_at from public.mahal_invites i where i.household_id=p_household order by i.created_at desc limit 200;
end $$;
create function public.mahal_revoke_invite(p_household uuid,p_invite uuid) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
  if u is null or private.mahal_role(p_household) is distinct from 'owner' then raise exception 'Not authorized' using errcode='42501'; end if;
  perform id from public.mahal_households where id=p_household for update;
  if private.mahal_role(p_household) is distinct from 'owner' then raise exception 'Not authorized' using errcode='42501'; end if;
  update public.mahal_invites set revoked_at=now() where id=p_invite and household_id=p_household and revoked_at is null and redeemed_at is null;
  if found then insert into public.mahal_audit(household_id,actor_id,action,target_id) values(p_household,u,'invite_revoked',p_invite); end if;
end $$;
create function public.mahal_accept_invite(p_code text) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); e text; v public.mahal_invites%rowtype; h uuid; digest bytea;
begin
  if u is null or p_code is null or p_code !~ '^[0-9a-f]{64}$' then raise exception 'Invalid or expired invitation' using errcode='22023'; end if;
  select lower(btrim(email)) into e from auth.users where id=u and email_confirmed_at is not null;
  if e is null then raise exception 'Invalid or expired invitation' using errcode='22023'; end if;
  digest:=extensions.digest(p_code,'sha256');
  select household_id into h from public.mahal_invites where token_hash=digest;
  if h is null then raise exception 'Invalid or expired invitation' using errcode='22023'; end if;
  -- Same lock order as invite/revoke/role changes, avoiding deadlocks and races.
  perform id from public.mahal_households where id=h for update;
  select * into v from public.mahal_invites where token_hash=digest for update;
  if not found or v.email is distinct from e or v.expires_at<=now() or v.redeemed_at is not null or v.revoked_at is not null then
    raise exception 'Invalid or expired invitation' using errcode='22023';
  end if;
  if exists(select 1 from public.mahal_memberships where household_id=h and user_id=u) then raise exception 'Invalid or expired invitation' using errcode='22023'; end if;
  insert into public.mahal_memberships(household_id,user_id,role,joined_email) values(h,u,v.role,e);
  update public.mahal_invites set redeemed_at=now(),redeemed_by=u where id=v.id;
  insert into public.mahal_audit(household_id,actor_id,action,target_id) values(h,u,'invite_accepted',u);
  return h;
end $$;
create function public.mahal_set_member_role(p_household uuid,p_member uuid,p_role text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
  if u is null or private.mahal_role(p_household) is distinct from 'owner' then raise exception 'Not authorized' using errcode='42501'; end if;
  perform id from public.mahal_households where id=p_household for update;
  if private.mahal_role(p_household) is distinct from 'owner' then raise exception 'Not authorized' using errcode='42501'; end if;
  if p_role is null or p_role not in ('editor','viewer') then raise exception 'Invalid role' using errcode='22023'; end if;
  update public.mahal_memberships set role=p_role where household_id=p_household and user_id=p_member and role<>'owner';
  if not found then raise exception 'Member not found or role cannot be changed' using errcode='22023'; end if;
  insert into public.mahal_audit(household_id,actor_id,action,target_id) values(p_household,u,'member_role_changed',p_member);
end $$;
create function public.mahal_remove_member(p_household uuid,p_member uuid) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); e text;
begin
  if u is null or private.mahal_role(p_household) is distinct from 'owner' then raise exception 'Not authorized' using errcode='42501'; end if;
  perform id from public.mahal_households where id=p_household for update;
  if private.mahal_role(p_household) is distinct from 'owner' then raise exception 'Not authorized' using errcode='42501'; end if;
  delete from public.mahal_memberships where household_id=p_household and user_id=p_member and role<>'owner';
  if not found then raise exception 'Member not found or role cannot be changed' using errcode='22023'; end if;
  -- Revoke any pending invite for the removed member.
  select lower(btrim(email)) into e from auth.users where id=p_member;
  update public.mahal_invites set revoked_at=now() where household_id=p_household and email=e and redeemed_at is null and revoked_at is null;
  insert into public.mahal_audit(household_id,actor_id,action,target_id) values(p_household,u,'member_removed',p_member);
end $$;
create function public.mahal_save_document(p_household uuid,p_expected_version bigint,p_data jsonb)
returns table(ok boolean, version bigint)
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); v bigint; r text;
begin
  if u is null then raise exception 'Not authorized' using errcode='42501'; end if;
  perform id from public.mahal_households where id=p_household for update;
  r:=private.mahal_role(p_household);
  if r is null or r not in ('owner','editor') then raise exception 'Not authorized' using errcode='42501'; end if;
  if p_expected_version is null or p_expected_version < 0 or p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>2097152 then raise exception 'Invalid document or revision' using errcode='22023'; end if;
  -- The state envelope is schema version 1; the revision counter is independent.
  if p_data->'version' is distinct from '1'::jsonb then raise exception 'Unsupported Mahal state schema' using errcode='22023'; end if;
  select d.version into v from public.mahal_documents d where d.household_id=p_household;
  if coalesce(v,0)<>p_expected_version then return query select false,coalesce(v,0); return; end if;
  if v is null then
    insert into public.mahal_documents(household_id,version,data,updated_by) values(p_household,1,p_data,u);
    v:=1;
  else
    v:=v+1;
    update public.mahal_documents set version=v,data=p_data,updated_at=now(),updated_by=u where household_id=p_household;
  end if;
  insert into public.mahal_audit(household_id,actor_id,action,revision) values(p_household,u,'document_saved',v);
  return query select true,v;
end $$;
-- Per-household lock serializes per-user and per-household rate budgets.
create function public.mahal_reserve_buddy(p_household uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); d date:=(now() at time zone 'UTC')::date; r text; user_count integer; group_count bigint; global_count bigint;
begin
  if u is null then raise exception 'Not authorized' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(90420001::bigint);
  perform id from public.mahal_households where id=p_household for update;
  r:=private.mahal_role(p_household);
  if r is null or r not in ('owner','editor') then raise exception 'Not authorized' using errcode='42501'; end if;
  select coalesce(sum(requests),0) into user_count from public.mahal_buddy_usage where user_id=u and day=d;
  select coalesce(sum(requests),0) into group_count from public.mahal_buddy_usage where household_id=p_household and day=d;
  select coalesce(sum(requests),0) into global_count from public.mahal_buddy_usage where day=d;
  if user_count>=10 or group_count>=30 or global_count>=100 then return false; end if;
  insert into public.mahal_buddy_usage(household_id,user_id,day,requests) values(p_household,u,d,1)
  on conflict(household_id,user_id,day) do update set requests=mahal_buddy_usage.requests+1;
  return true;
end $$;
-- PostgreSQL grants function execution to PUBLIC by default; deny anonymous first.
revoke all on function public.mahal_create_household(text),public.mahal_invite(uuid,text,text),public.mahal_list_invites(uuid),public.mahal_revoke_invite(uuid,uuid),public.mahal_accept_invite(text),public.mahal_set_member_role(uuid,uuid,text),public.mahal_remove_member(uuid,uuid),public.mahal_save_document(uuid,bigint,jsonb),public.mahal_reserve_buddy(uuid)
from public,anon,authenticated;
grant execute on function public.mahal_create_household(text),public.mahal_invite(uuid,text,text),public.mahal_list_invites(uuid),public.mahal_revoke_invite(uuid,uuid),public.mahal_accept_invite(text),public.mahal_set_member_role(uuid,uuid,text),public.mahal_remove_member(uuid,uuid),public.mahal_save_document(uuid,bigint,jsonb),public.mahal_reserve_buddy(uuid)
to authenticated;
commit;
