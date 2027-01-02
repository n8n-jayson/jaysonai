-- Disposable Supabase/test project only. Roll back fixtures.
begin;
insert into auth.users(id,email,aud,role,email_confirmed_at,created_at,updated_at) values
('deadbeef-1000-4000-8000-000000000001','food-owner@example.invalid','authenticated','authenticated',now(),now(),now()),
('deadbeef-1000-4000-8000-000000000002','food-editor@example.invalid','authenticated','authenticated',now(),now(),now()),
('deadbeef-1000-4000-8000-000000000003','food-viewer@example.invalid','authenticated','authenticated',now(),now(),now()),
('deadbeef-1000-4000-8000-000000000004','food-stranger@example.invalid','authenticated','authenticated',now(),now(),now());
set local role authenticated;
do $$
declare
h uuid; h2 uuid; ed text; vi text; a jsonb; b jsonb; r jsonb; fail boolean;
own uuid:='deadbeef-1000-4000-8000-000000000001';
editor uuid:='deadbeef-1000-4000-8000-000000000002';
viewer uuid:='deadbeef-1000-4000-8000-000000000003';
stranger uuid:='deadbeef-1000-4000-8000-000000000004';
w date:=date '2027-01-04';
p jsonb:='{"slots":{"0-0":{"recipeId":"r1","name":"Rice bowl","baseServings":2,"servings":4,"ingredients":[{"name":"Rice","qty":200000,"unit":"g"},{"name":"Salt","qty":1000,"unit":"tsp"}]},"1-0":{"recipeId":"r2","name":"Soup","baseServings":2,"servings":3,"ingredients":[{"name":" rice ","qty":200,"unit":"kg"},{"name":"Milk","qty":50000,"unit":"mL"}]}},"stock":[{"name":"Rice","qty":100,"unit":"kg"}]}'::jsonb;
key text:='["rice","kg"]';
begin
  perform set_config('request.jwt.claim.sub',own::text,true);
  h:=public.mahal_create_household('Fictional kitchen');
  a:=public.mahal_food_get(h,w);
  if a->'version'<>'0'::jsonb or a->'planner'<>'null'::jsonb or a->'ingredients'<>'[]'::jsonb then raise exception 'Empty plan not blank'; end if;
  select invite_code into ed from public.mahal_invite(h,'food-editor@example.invalid','editor');
  select invite_code into vi from public.mahal_invite(h,'food-viewer@example.invalid','viewer');
  fail:=false; begin perform public.mahal_food_save_plan(h,w,0,p||'{"cash":99}'::jsonb,'Owner'); exception when invalid_parameter_value then fail:=true; end; if not fail then raise exception 'Finance data accepted'; end if;
  fail:=false; begin perform public.mahal_food_save_plan(h,w,0,jsonb_set(p,'{slots,0-0,ingredients,0,qty}','-1'),'Owner'); exception when invalid_parameter_value then fail:=true; end; if not fail then raise exception 'Invalid qty accepted'; end if;
  if has_table_privilege(current_user,'public.mahal_food_weeks','select') or has_table_privilege(current_user,'public.mahal_food_weeks','insert') or has_function_privilege('anon','public.mahal_food_get(uuid,date)','execute') then raise exception 'Unsafe direct privileges'; end if;
  perform set_config('request.jwt.claim.sub',editor::text,true);
  perform public.mahal_accept_invite(ed);
  a:=public.mahal_food_save_plan(h,w,0,p,'Fictional Planner');
  if a->'ok'<>'true'::jsonb or a->'version'<>'1'::jsonb or a#>>'{planner,email}'<>'food-editor@example.invalid' or a#>>'{planner,user_id}'<>editor::text or a#>>'{planner,display_name}'<>'Fictional Planner' then raise exception 'Editor plan save/attribution failure'; end if;
  select x into r from jsonb_array_elements(a->'ingredients') as t(x) where x->>'key'=key;
  if r is null or r->'qty'<>'700'::jsonb or r->'have'<>'100'::jsonb or r->'need'<>'600'::jsonb or r->'checked'<>'false'::jsonb then raise exception 'Canonical quantity derivation failed: %',r; end if;
  perform set_config('request.jwt.claim.sub',own::text,true);
  b:=public.mahal_food_check(h,w,1,key,true);
  select x into r from jsonb_array_elements(b->'ingredients') as t(x) where x->>'key'=key;
  if b->'version'<>'2'::jsonb or b->'planner'<>a->'planner' or r->'checked'<>'true'::jsonb then raise exception 'Shopping check changed planner or did not save'; end if;
  a:=public.mahal_food_save_plan(h,w,1,p,'Owner');
  if a->'ok'<>'false'::jsonb or a->'version'<>'2'::jsonb or a->'planner'<>b->'planner' then raise exception 'Stale write not rejected'; end if;
  a:=public.mahal_food_save_plan(h,w,2,p,'Owner');
  if a->'version'<>'2'::jsonb or a->'planner'<>b->'planner' then raise exception 'No-op re-attribution'; end if;
  p:=jsonb_set(p,'{slots,0-0,name}','"Rice and eggs"');
  a:=public.mahal_food_save_plan(h,w,2,p,'Owner');
  select x into r from jsonb_array_elements(a->'ingredients') as t(x) where x->>'key'=key;
  if r->'checked'<>'true'::jsonb or a->'version'<>'3'::jsonb then raise exception 'Unchanged quantity did not retain check'; end if;
  p:=jsonb_set(p,'{slots,0-0,servings}','2');
  a:=public.mahal_food_save_plan(h,w,3,p,'Owner');
  select x into r from jsonb_array_elements(a->'ingredients') as t(x) where x->>'key'=key;
  if r->'checked'<>'false'::jsonb or r->'need'<>'400'::jsonb then raise exception 'Changed quantity retained stale check: %',r; end if;
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  perform public.mahal_accept_invite(vi);
  if public.mahal_food_get(h,w)->'version'<>'4'::jsonb then raise exception 'Viewer read denied'; end if;
  fail:=false; begin perform public.mahal_food_check(h,w,4,key,true); exception when insufficient_privilege then fail:=true; end; if not fail then raise exception 'Viewer check accepted'; end if;
  fail:=false; begin perform public.mahal_food_save_plan(h,w,4,p,'Viewer'); exception when insufficient_privilege then fail:=true; end; if not fail then raise exception 'Viewer write accepted'; end if;
  perform set_config('request.jwt.claim.sub',stranger::text,true);
  h2:=public.mahal_create_household('Fictional other kitchen');
  fail:=false; begin perform public.mahal_food_get(h,w); exception when insufficient_privilege then fail:=true; end; if not fail then raise exception 'Cross-home read'; end if;
  fail:=false; begin perform public.mahal_food_save_plan(h,w,4,p,'Other'); exception when insufficient_privilege then fail:=true; end; if not fail then raise exception 'Cross-home write'; end if;
  if public.mahal_food_get(h2,w)->'version'<>'0'::jsonb then raise exception 'Cross-home contamination'; end if;
  perform set_config('request.jwt.claim.sub',own::text,true);
  perform public.mahal_set_member_role(h,editor,'viewer');
  perform set_config('request.jwt.claim.sub',editor::text,true);
  fail:=false; begin perform public.mahal_food_check(h,w,4,key,true); exception when insufficient_privilege then fail:=true; end; if not fail then raise exception 'Demotion not effective'; end if;
  perform set_config('request.jwt.claim.sub',own::text,true);
  perform public.mahal_remove_member(h,viewer);
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  fail:=false; begin perform public.mahal_food_get(h,w); exception when insufficient_privilege then fail:=true; end; if not fail then raise exception 'Removed member read retained'; end if;
  raise notice 'PASS: food isolation, strict fields, canonical derivation, author identity, grocery-only changes, stale CAS, roles, no direct grants';
end $$;
reset role;
rollback;
