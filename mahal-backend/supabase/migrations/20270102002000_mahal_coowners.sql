-- Two-owner pilot; requires Mahal accounts. Primary owner remains household.owner_id.
-- Do not alter existing invitation or confirmation flows. No automatic role promotion.
begin;
drop index public.mahal_single_owner;
create index mahal_household_owners on public.mahal_memberships(household_id)
 where role='owner';

-- Only the primary owner can promote a verified existing member, or demote the additional owner.
-- All role/invite mutations serialize on the same household lock.
create function public.mahal_set_co_owner(p_household uuid,p_member uuid,p_role text)
returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); primary_id uuid; current_role text;
begin
  if u is null or private.mahal_role(p_household) is distinct from 'owner' then
    raise exception 'Not authorized' using errcode='42501';
  end if;
  select h.owner_id into primary_id from public.mahal_households h where h.id=p_household for update;
  if primary_id is distinct from u or private.mahal_role(p_household) is distinct from 'owner'
      or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null) then
    raise exception 'Primary owner authorization required' using errcode='42501';
  end if;
  if p_member is null or p_member=primary_id or p_role is null or p_role not in ('owner','editor','viewer') then
    raise exception 'Primary owner cannot be changed; invalid role or member' using errcode='22023';
  end if;
  select m.role into current_role from public.mahal_memberships m
   where m.household_id=p_household and m.user_id=p_member;
  if current_role is null then raise exception 'Existing member required' using errcode='22023'; end if;
  if p_role='owner' then
    if not exists(select 1 from auth.users where id=p_member and email_confirmed_at is not null and email is not null) then
      raise exception 'Verified member email required' using errcode='22023';
    end if;
    if current_role='owner' then return; end if;
    if (select count(*) from public.mahal_memberships where household_id=p_household and role='owner')>=2 then
      raise exception 'Maximum two owners per household' using errcode='22023';
    end if;
    update public.mahal_memberships set role='owner' where household_id=p_household and user_id=p_member;
    insert into public.mahal_audit(household_id,actor_id,action,target_id) values(p_household,u,'co_owner_promoted',p_member);
  else
    if current_role<>'owner' then raise exception 'Use ordinary member role control' using errcode='22023'; end if;
    update public.mahal_memberships set role=p_role where household_id=p_household and user_id=p_member;
    insert into public.mahal_audit(household_id,actor_id,action,target_id) values(p_household,u,'co_owner_demoted',p_member);
  end if;
end $$;

create function public.mahal_remove_co_owner(p_household uuid,p_member uuid)
returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); primary_id uuid; e text;
begin
  if u is null or private.mahal_role(p_household) is distinct from 'owner' then
    raise exception 'Not authorized' using errcode='42501';
  end if;
  select h.owner_id into primary_id from public.mahal_households h where h.id=p_household for update;
  if primary_id is distinct from u or private.mahal_role(p_household) is distinct from 'owner'
      or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null) then
    raise exception 'Primary owner authorization required' using errcode='42501';
  end if;
  if p_member is null or p_member=primary_id then
    raise exception 'Primary owner cannot be removed' using errcode='22023';
  end if;
  delete from public.mahal_memberships where household_id=p_household and user_id=p_member and role='owner';
  if not found then raise exception 'Additional owner not found' using errcode='22023'; end if;
  select lower(btrim(email)) into e from auth.users where id=p_member;
  update public.mahal_invites set revoked_at=now() where household_id=p_household and email=e and redeemed_at is null and revoked_at is null;
  insert into public.mahal_audit(household_id,actor_id,action,target_id) values(p_household,u,'co_owner_removed',p_member);
end $$;
revoke all on function public.mahal_set_co_owner(uuid,uuid,text),public.mahal_remove_co_owner(uuid,uuid) from public,anon,authenticated;
grant execute on function public.mahal_set_co_owner(uuid,uuid,text),public.mahal_remove_co_owner(uuid,uuid) to authenticated;
commit;
