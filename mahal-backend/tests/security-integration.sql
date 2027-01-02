-- Run ONLY on a disposable/test Supabase project after migration, from privileged SQL editor.
-- Everything is rolled back, including fictional auth users; never run against live household data.
begin;
insert into auth.users(id,email,aud,role,email_confirmed_at,created_at,updated_at)
values
('deadbeef-0000-4000-8000-000000000001','mahal-test-owner@example.invalid','authenticated','authenticated',now(),now(),now()),
('deadbeef-0000-4000-8000-000000000002','mahal-test-editor@example.invalid','authenticated','authenticated',now(),now(),now()),
('deadbeef-0000-4000-8000-000000000003','mahal-test-viewer@example.invalid','authenticated','authenticated',now(),now(),now()),
('deadbeef-0000-4000-8000-000000000004','mahal-test-other@example.invalid','authenticated','authenticated',now(),now(),now());
set local role authenticated;
do $$
declare h uuid; h2 uuid; code1 text; code2 text; x boolean; v bigint; i uuid; bad boolean;
owner uuid:='deadbeef-0000-4000-8000-000000000001';
editor uuid:='deadbeef-0000-4000-8000-000000000002';
viewer uuid:='deadbeef-0000-4000-8000-000000000003';
other uuid:='deadbeef-0000-4000-8000-000000000004';
begin
  perform set_config('request.jwt.claim.sub',owner::text,true);
  h:=public.mahal_create_household('Fictional A');
  if exists(select 1 from public.mahal_documents where household_id=h) then raise exception 'New household uploaded data automatically'; end if;
  select ok,version into x,v from public.mahal_save_document(h,0,'{"version":1,"test":"fictional"}'::jsonb);
  if x is distinct from true or v<>1 then raise exception 'Owner first save failed'; end if;
  select ok,version into x,v from public.mahal_save_document(h,0,'{"version":1,"test":"stale"}'::jsonb);
  if x is distinct from false or v<>1 then raise exception 'CAS accepted stale revision'; end if;
  if (select data->>'test' from public.mahal_documents where household_id=h)<>'fictional' then raise exception 'CAS overwrote data'; end if;
  select invite_code into code1 from public.mahal_invite(h,'mahal-test-editor@example.invalid','editor');
  select invite_code into code2 from public.mahal_invite(h,'mahal-test-viewer@example.invalid','viewer');
  -- Direct writes should be denied by grants, not just hidden by UI.
  if has_table_privilege(current_user,'public.mahal_documents','insert') or has_table_privilege(current_user,'public.mahal_memberships','update') or has_table_privilege(current_user,'public.mahal_invites','select') then raise exception 'Unsafe direct grant'; end if;
  perform set_config('request.jwt.claim.sub',other::text,true);
  h2:=public.mahal_create_household('Fictional B');
  if exists(select 1 from public.mahal_households where id=h) or exists(select 1 from public.mahal_documents where household_id=h) or exists(select 1 from public.mahal_memberships where household_id=h) then raise exception 'Cross-tenant leak'; end if;
  bad:=false; begin perform public.mahal_accept_invite(code1); exception when invalid_parameter_value then bad:=true; end; if not bad then raise exception 'Wrong email redeemed invite'; end if;
  bad:=false; begin perform public.mahal_save_document(h,1,'{"version":1}'::jsonb); exception when insufficient_privilege then bad:=true; end; if not bad then raise exception 'Unrelated user edited document'; end if;
  perform set_config('request.jwt.claim.sub',editor::text,true);
  if public.mahal_accept_invite(code1)<>h then raise exception 'Editor acceptance failed'; end if;
  bad:=false; begin perform public.mahal_accept_invite(code1); exception when invalid_parameter_value then bad:=true; end; if not bad then raise exception 'Invite redeemed twice'; end if;
  select ok,version into x,v from public.mahal_save_document(h,1,'{"version":1,"test":"editor"}'::jsonb);
  if x is distinct from true or v<>2 then raise exception 'Editor save failed'; end if;
  bad:=false; begin perform public.mahal_invite(h,'other@example.invalid','editor'); exception when insufficient_privilege then bad:=true; end; if not bad then raise exception 'Editor invited member'; end if;
  bad:=false; begin perform public.mahal_set_member_role(h,owner,'viewer'); exception when insufficient_privilege then bad:=true; end; if not bad then raise exception 'Editor changed owner'; end if;
  if exists(select 1 from public.mahal_audit where household_id=h) then raise exception 'Editor saw audit'; end if;
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  if public.mahal_accept_invite(code2)<>h then raise exception 'Viewer acceptance failed'; end if;
  if (select data->>'test' from public.mahal_documents where household_id=h)<>'editor' then raise exception 'Viewer read failed'; end if;
  bad:=false; begin perform public.mahal_save_document(h,2,'{"version":1}'::jsonb); exception when insufficient_privilege then bad:=true; end; if not bad then raise exception 'Viewer wrote document'; end if;
  bad:=false; begin perform public.mahal_reserve_buddy(h); exception when insufficient_privilege then bad:=true; end; if not bad then raise exception 'Viewer used paid buddy'; end if;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  if (select count(*) from public.mahal_memberships where household_id=h)<>3 then raise exception 'Owner member list failed'; end if;
  if not exists(select 1 from public.mahal_audit where household_id=h and revision=2) then raise exception 'Missing revision audit'; end if;
  bad:=false; begin perform public.mahal_set_member_role(h,owner,'viewer'); exception when invalid_parameter_value then bad:=true; end; if not bad then raise exception 'Owner role changed'; end if;
  perform public.mahal_set_member_role(h,editor,'viewer');
  perform set_config('request.jwt.claim.sub',editor::text,true);
  bad:=false; begin perform public.mahal_save_document(h,2,'{"version":1}'::jsonb); exception when insufficient_privilege then bad:=true; end; if not bad then raise exception 'Demoted editor retained writes'; end if;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  perform public.mahal_remove_member(h,viewer);
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  if exists(select 1 from public.mahal_documents where household_id=h) then raise exception 'Removed member retained reads'; end if;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  select invite_id,invite_code into i,code2 from public.mahal_invite(h,'mahal-test-viewer@example.invalid','viewer');
  perform public.mahal_revoke_invite(h,i);
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  bad:=false; begin perform public.mahal_accept_invite(code2); exception when invalid_parameter_value then bad:=true; end; if not bad then raise exception 'Revoked invite worked'; end if;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  for j in 1..10 loop if not public.mahal_reserve_buddy(h) then raise exception 'Unexpected quota failure'; end if; end loop;
  if public.mahal_reserve_buddy(h) then raise exception 'Per-user quota exceeded'; end if;
  raise notice 'PASS: household isolation, invite email binding/single-use/revocation, CAS, role demotion/removal, owner protection, audit, quota, no direct grants';
end $$;
reset role;
rollback;
