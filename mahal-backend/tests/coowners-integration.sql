-- Run only in a disposable Supabase test environment after the accounts + co-owner migrations.
-- Every account/household below is fictional and transaction is rolled back.
begin;
insert into auth.users(id,email,aud,role,email_confirmed_at,created_at,updated_at) values
('deadbeef-2000-4000-8000-000000000001','co-primary@example.invalid','authenticated','authenticated',now(),now(),now()),
('deadbeef-2000-4000-8000-000000000002','co-partner@example.invalid','authenticated','authenticated',now(),now(),now()),
('deadbeef-2000-4000-8000-000000000003','co-third@example.invalid','authenticated','authenticated',now(),now(),now()),
('deadbeef-2000-4000-8000-000000000004','co-stranger@example.invalid','authenticated','authenticated',now(),now(),now()),
('deadbeef-2000-4000-8000-000000000005','co-member@example.invalid','authenticated','authenticated',now(),now(),now());
set local role authenticated;
do $$
declare
h uuid; h2 uuid; code_partner text; code_third text; code_member text; fail boolean;
p uuid:='deadbeef-2000-4000-8000-000000000001';
c uuid:='deadbeef-2000-4000-8000-000000000002';
t uuid:='deadbeef-2000-4000-8000-000000000003';
s uuid:='deadbeef-2000-4000-8000-000000000004';
m uuid:='deadbeef-2000-4000-8000-000000000005';
begin
  if has_function_privilege('anon','public.mahal_set_co_owner(uuid,uuid,text)','execute') or has_function_privilege('anon','public.mahal_remove_co_owner(uuid,uuid)','execute') or has_table_privilege(current_user,'public.mahal_memberships','update') then raise exception 'Unsafe direct privileges'; end if;
  perform set_config('request.jwt.claim.sub',p::text,true);
  h:=public.mahal_create_household('Fictional co-owner household');
  select invite_code into code_partner from public.mahal_invite(h,'co-partner@example.invalid','editor');
  select invite_code into code_third from public.mahal_invite(h,'co-third@example.invalid','viewer');
  fail:=false; begin perform public.mahal_invite(h,'co-stranger@example.invalid','owner'); exception when invalid_parameter_value then fail:=true; end; if not fail then raise exception 'Direct owner invite allowed'; end if;
  fail:=false; begin perform public.mahal_set_co_owner(h,c,'owner'); exception when invalid_parameter_value then fail:=true; end; if not fail then raise exception 'Nonmember promoted'; end if;
  if exists(select 1 from public.mahal_audit where household_id=h and target_id=c and action='co_owner_promoted') then raise exception 'Nonexistent member created false promotion audit'; end if;
  perform set_config('request.jwt.claim.sub',c::text,true);
  perform public.mahal_accept_invite(code_partner);
  fail:=false; begin perform public.mahal_set_co_owner(h,c,'owner'); exception when insufficient_privilege then fail:=true; end; if not fail then raise exception 'Editor promoted self'; end if;
  perform set_config('request.jwt.claim.sub',t::text,true);
  perform public.mahal_accept_invite(code_third);
  perform set_config('request.jwt.claim.sub',p::text,true);
  perform public.mahal_set_co_owner(h,c,'owner');
  if (select count(*) from public.mahal_memberships where household_id=h and role='owner')<>2 then raise exception 'Promotion failed'; end if;
  if (select owner_id from public.mahal_households where id=h)<>p then raise exception 'Primary owner changed'; end if;
  if not exists(select 1 from public.mahal_audit where household_id=h and actor_id=p and target_id=c and action='co_owner_promoted') then raise exception 'Missing promotion audit'; end if;
  perform public.mahal_set_co_owner(h,c,'owner');
  if (select count(*) from public.mahal_audit where household_id=h and target_id=c and action='co_owner_promoted')<>1 then raise exception 'Idempotent promotion duplicated audit'; end if;
  fail:=false; begin perform public.mahal_set_co_owner(h,t,'owner'); exception when invalid_parameter_value then fail:=true; end; if not fail then raise exception 'Third owner allowed'; end if;
  fail:=false; begin perform public.mahal_set_co_owner(h,p,'editor'); exception when invalid_parameter_value then fail:=true; end; if not fail then raise exception 'Primary owner demoted'; end if;
  fail:=false; begin perform public.mahal_remove_co_owner(h,p); exception when invalid_parameter_value then fail:=true; end; if not fail then raise exception 'Primary owner removed'; end if;
  fail:=false; begin perform public.mahal_set_member_role(h,c,'viewer'); exception when invalid_parameter_value then fail:=true; end; if not fail then raise exception 'Ordinary RPC changed co-owner'; end if;
  fail:=false; begin perform public.mahal_remove_member(h,c); exception when invalid_parameter_value then fail:=true; end; if not fail then raise exception 'Ordinary RPC removed co-owner'; end if;
  perform set_config('request.jwt.claim.sub',c::text,true);
  if private.mahal_role(h)<>'owner' or (select count(*) from public.mahal_memberships where household_id=h)<>3 then raise exception 'Co-owner lost owner visibility'; end if;
  perform public.mahal_set_member_role(h,t,'editor');
  select invite_code into code_member from public.mahal_invite(h,'co-member@example.invalid','editor');
  fail:=false; begin perform public.mahal_set_co_owner(h,t,'owner'); exception when insufficient_privilege then fail:=true; end; if not fail then raise exception 'Co-owner promoted third'; end if;
  fail:=false; begin perform public.mahal_set_co_owner(h,c,'viewer'); exception when insufficient_privilege then fail:=true; end; if not fail then raise exception 'Co-owner demoted self'; end if;
  fail:=false; begin perform public.mahal_remove_co_owner(h,p); exception when insufficient_privilege then fail:=true; end; if not fail then raise exception 'Co-owner removed primary'; end if;
  fail:=false; begin perform public.mahal_set_member_role(h,p,'editor'); exception when invalid_parameter_value then fail:=true; end; if not fail then raise exception 'Co-owner changed primary through ordinary RPC'; end if;
  fail:=false; begin perform public.mahal_remove_member(h,p); exception when invalid_parameter_value then fail:=true; end; if not fail then raise exception 'Co-owner removed primary through ordinary RPC'; end if;
  perform set_config('request.jwt.claim.sub',m::text,true);
  perform public.mahal_accept_invite(code_member);
  perform set_config('request.jwt.claim.sub',c::text,true);
  perform public.mahal_remove_member(h,m);
  if exists(select 1 from public.mahal_memberships where household_id=h and user_id=m) then raise exception 'Co-owner cannot remove ordinary member'; end if;
  perform set_config('request.jwt.claim.sub',s::text,true);
  h2:=public.mahal_create_household('Fictional other household');
  fail:=false; begin perform public.mahal_set_co_owner(h,t,'owner'); exception when insufficient_privilege then fail:=true; end; if not fail then raise exception 'Cross-tenant promotion'; end if;
  fail:=false; begin perform public.mahal_remove_co_owner(h,c); exception when insufficient_privilege then fail:=true; end; if not fail then raise exception 'Cross-tenant removal'; end if;
  perform set_config('request.jwt.claim.sub',p::text,true);
  perform public.mahal_set_co_owner(h,c,'viewer');
  if (select role from public.mahal_memberships where household_id=h and user_id=c)<>'viewer' then raise exception 'Primary demotion failed'; end if;
  if not exists(select 1 from public.mahal_audit where household_id=h and actor_id=p and target_id=c and action='co_owner_demoted') then raise exception 'Missing demotion audit'; end if;
  perform set_config('request.jwt.claim.sub',c::text,true);
  fail:=false; begin perform public.mahal_set_member_role(h,t,'viewer'); exception when insufficient_privilege then fail:=true; end; if not fail then raise exception 'Demoted co-owner retained privilege'; end if;
  perform set_config('request.jwt.claim.sub',p::text,true);
  perform public.mahal_set_co_owner(h,c,'owner');
  perform public.mahal_remove_co_owner(h,c);
  if exists(select 1 from public.mahal_memberships where household_id=h and user_id=c) then raise exception 'Primary removal failed'; end if;
  if not exists(select 1 from public.mahal_audit where household_id=h and actor_id=p and target_id=c and action='co_owner_removed') then raise exception 'Missing removal audit'; end if;
  perform set_config('request.jwt.claim.sub',c::text,true);
  if exists(select 1 from public.mahal_households where id=h) then raise exception 'Removed co-owner retained access'; end if;
  raise notice 'PASS: verified-member promotion, owner cap, co-owner ordinary management, primary-only demotion/removal, RLS, audit, no direct owner invite';
end $$;
reset role;
rollback;
