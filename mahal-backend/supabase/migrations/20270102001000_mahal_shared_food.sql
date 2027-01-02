-- Shared food only. Requires the Mahal accounts migration.
begin;
create table public.mahal_food_weeks (
  household_id uuid not null references public.mahal_households(id) on delete cascade,
  week date not null check(extract(isodow from week)=1 and week between date '2000-01-01' and date '2100-12-31'),
  version bigint not null check(version>=1),
  plan jsonb not null check(jsonb_typeof(plan)='object' and octet_length(plan::text)<=524288),
  ingredients jsonb not null check(jsonb_typeof(ingredients)='array' and octet_length(ingredients::text)<=524288),
  planner_id uuid references auth.users(id) on delete set null,
  planner_email text not null,
  planner_display_name text not null,
  planned_at timestamptz not null,
  updated_at timestamptz not null default now(),
  primary key(household_id,week)
);
alter table public.mahal_food_weeks enable row level security;
-- Entire table is private to RPCs. In particular no direct writes or cross-tenant reads.
revoke all on public.mahal_food_weeks from public,anon,authenticated;

create function private.mahal_food_unit(s text) returns text language sql immutable strict set search_path='' as $$
  select case s when 'g' then 'kg' when 'mL' then 'L' else s end
$$;
create function private.mahal_food_key(n text,u text) returns text language sql immutable strict set search_path='' as $$
  select '[' || to_json(lower(btrim(regexp_replace(n,'[[:space:]]+',' ','g'))))::text || ',' || to_json(private.mahal_food_unit(u))::text || ']'
$$;
create function private.mahal_food_text(j jsonb,max_len integer) returns boolean language sql immutable set search_path='' as $$
  select coalesce(jsonb_typeof(j)='string' and length(btrim(j#>>'{}')) between 1 and max_len,false)
$$;
create function private.mahal_food_int(j jsonb,lo integer,hi integer) returns boolean language sql immutable set search_path='' as $$
  select case when jsonb_typeof(j)='number' then
    (j#>>'{}')::numeric between lo and hi and trunc((j#>>'{}')::numeric)=(j#>>'{}')::numeric
    else false end
$$;
create function private.mahal_food_ing(i jsonb) returns boolean language sql immutable set search_path='' as $$
  select case when jsonb_typeof(i)='object' then
    (i - array['name','qty','unit'])='{}'::jsonb
    and private.mahal_food_text(i->'name',120)
    and private.mahal_food_int(i->'qty',1,100000000)
    and coalesce(i->>'unit' in ('pcs','kg','g','L','mL','pack','box','tray','bottle','bag','cup','tbsp','tsp','other'),false)
    and jsonb_typeof(i->'unit')='string'
    else false end
$$;
create function private.mahal_food_week_ok(w date) returns boolean language sql immutable set search_path='' as $$
  select coalesce(extract(isodow from w)=1 and w between date '2000-01-01' and date '2100-12-31',false)
$$;
create function private.mahal_food_validate(p jsonb) returns void language plpgsql immutable set search_path='' as $$
declare m jsonb; k text; i jsonb; stockkeys text[]:='{}';
begin
  if p is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>524288 then raise exception 'Invalid food plan' using errcode='22023'; end if;
  if (p-array['slots','stock']) <> '{}'::jsonb or jsonb_typeof(p->'slots') is distinct from 'object' or jsonb_typeof(p->'stock') is distinct from 'array' then raise exception 'Only meal slots and pantry stock are accepted' using errcode='22023'; end if;
  if (select count(*) from jsonb_object_keys(p->'slots'))>21 or jsonb_array_length(p->'stock')>500 then raise exception 'Food plan too large' using errcode='22023'; end if;
  for k,m in select key,value from jsonb_each(p->'slots') loop
    if k !~ '^[0-6]-[0-2]$' or jsonb_typeof(m) is distinct from 'object' then raise exception 'Invalid meal slot' using errcode='22023'; end if;
    if (m-array['recipeId','name','baseServings','servings','ingredients'])<>'{}'::jsonb
      or not private.mahal_food_text(m->'recipeId',100) or not private.mahal_food_text(m->'name',120)
      or not private.mahal_food_int(m->'baseServings',1,30) or not private.mahal_food_int(m->'servings',1,30)
      or jsonb_typeof(m->'ingredients') is distinct from 'array' then raise exception 'Invalid meal' using errcode='22023'; end if;
    if jsonb_array_length(m->'ingredients') not between 1 and 60 then raise exception 'Invalid ingredient count' using errcode='22023'; end if;
    for i in select value from jsonb_array_elements(m->'ingredients') loop
      if private.mahal_food_ing(i) is distinct from true then raise exception 'Invalid ingredient' using errcode='22023'; end if;
    end loop;
  end loop;
  for i in select value from jsonb_array_elements(p->'stock') loop
    if private.mahal_food_ing(i) is distinct from true then raise exception 'Invalid pantry ingredient' using errcode='22023'; end if;
    k:=private.mahal_food_key(i->>'name',i->>'unit');
    if k=any(stockkeys) then raise exception 'Duplicate pantry ingredient' using errcode='22023'; end if;
    stockkeys:=array_append(stockkeys,k);
  end loop;
end $$;

-- Recipe servings scale all ingredients. Group before rounding. Canonical units use kg/L
-- for g/mL, quantities are integers in 1/1000 units (same as offline Mahal).
create function private.mahal_food_derive(p jsonb,prev jsonb) returns jsonb language sql immutable set search_path='' as $$
  with raw as (
    select private.mahal_food_key(i->>'name',i->>'unit') as k,
      btrim(i->>'name') as name, private.mahal_food_unit(i->>'unit') as unit,
      (i->>'qty')::numeric * (m->>'servings')::numeric /
      ((m->>'baseServings')::numeric * case when i->>'unit' in ('g','mL') then 1000 else 1 end) as quantity
    from jsonb_each(p->'slots') as s(slot,m)
    cross join lateral jsonb_array_elements(m->'ingredients') as ing(i)
  ), total as (
    select k,min(name) as name,min(unit) as unit,ceil(sum(quantity)-0.000000001)::bigint as qty from raw group by k
  ), stock as (
    select private.mahal_food_key(i->>'name',i->>'unit') as k,
      ceil((i->>'qty')::numeric / case when i->>'unit' in ('g','mL') then 1000 else 1 end)::bigint as have
    from jsonb_array_elements(p->'stock') as st(i)
  ), needs as (
    select t.*,coalesce(s.have,0) as have,greatest(0,t.qty-coalesce(s.have,0)) as need from total t left join stock s using(k)
  ), old as (
    select x->>'key' k,(x->>'need')::bigint need,(x->>'checked')::boolean checked from jsonb_array_elements(prev) as y(x)
  )
  select coalesce(jsonb_agg(jsonb_build_object('key',n.k,'name',n.name,'unit',n.unit,'qty',n.qty,'have',n.have,'need',n.need,
    'checked',coalesce(o.checked and o.need=n.need and n.need>0,false)) order by n.name,n.unit,n.k),'[]'::jsonb)
  from needs n left join old o using(k)
$$;

create function private.mahal_food_snapshot(h uuid,w date,accepted boolean) returns jsonb language sql stable set search_path='' as $$
  select coalesce((select jsonb_build_object('ok',accepted,'week',f.week,'version',f.version,'plan',f.plan,'ingredients',f.ingredients,
    'planner',jsonb_build_object('user_id',f.planner_id,'email',f.planner_email,'display_name',f.planner_display_name,'planned_at',f.planned_at))
    from public.mahal_food_weeks f where household_id=h and week=w),
    jsonb_build_object('ok',accepted,'week',w,'version',0,'plan',jsonb_build_object('slots','{}'::jsonb,'stock','[]'::jsonb),'ingredients','[]'::jsonb,'planner',null))
$$;
create function public.mahal_food_get(p_household_id uuid,p_week date) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or private.mahal_role(p_household_id) is null then raise exception 'Not authorized' using errcode='42501'; end if;
  if not private.mahal_food_week_ok(p_week) then raise exception 'Expected Monday date' using errcode='22023'; end if;
  return private.mahal_food_snapshot(p_household_id,p_week,true);
end $$;

create function public.mahal_food_save_plan(p_household_id uuid,p_week date,p_expected_version bigint,p_plan jsonb,p_display_name text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); r text; e text; label text; v bigint; oldplan jsonb; olding jsonb; derived jsonb;
begin
  if u is null or private.mahal_role(p_household_id) is null then raise exception 'Not authorized' using errcode='42501'; end if;
  -- Same lock protocol as role changes/removals, then recheck membership.
  perform id from public.mahal_households where id=p_household_id for update;
  r:=private.mahal_role(p_household_id);
  if r is null or r not in ('owner','editor') then raise exception 'Not authorized' using errcode='42501'; end if;
  select lower(btrim(email)) into e from auth.users where id=u and email_confirmed_at is not null;
  if e is null then raise exception 'Verified email required' using errcode='42501'; end if;
  if not private.mahal_food_week_ok(p_week) or p_expected_version is null or p_expected_version<0 then raise exception 'Invalid week/revision' using errcode='22023'; end if;
  if p_display_name is not null and (length(btrim(p_display_name)) not between 1 and 80 or p_display_name ~ '[[:cntrl:]]') then raise exception 'Invalid display name' using errcode='22023'; end if;
  label:=coalesce(btrim(p_display_name),e);
  perform private.mahal_food_validate(p_plan);
  select version,plan,ingredients into v,oldplan,olding from public.mahal_food_weeks where household_id=p_household_id and week=p_week;
  if coalesce(v,0)<>p_expected_version then return private.mahal_food_snapshot(p_household_id,p_week,false); end if;
  -- Avoid re-attributing a no-op or overwriting grocery progress.
  if oldplan=p_plan then return private.mahal_food_snapshot(p_household_id,p_week,true); end if;
  derived:=private.mahal_food_derive(p_plan,coalesce(olding,'[]'::jsonb));
  v:=coalesce(v,0)+1;
  insert into public.mahal_food_weeks(household_id,week,version,plan,ingredients,planner_id,planner_email,planner_display_name,planned_at)
  values(p_household_id,p_week,v,p_plan,derived,u,e,label,now())
  on conflict(household_id,week) do update set version=excluded.version,plan=excluded.plan,ingredients=excluded.ingredients,planner_id=u,planner_email=e,planner_display_name=label,planned_at=now(),updated_at=now();
  insert into public.mahal_audit(household_id,actor_id,action,revision) values(p_household_id,u,'food_plan_saved',v);
  return private.mahal_food_snapshot(p_household_id,p_week,true);
end $$;

create function public.mahal_food_check(p_household_id uuid,p_week date,p_expected_version bigint,p_key text,p_checked boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); r text; v bigint; items jsonb; idx bigint; item jsonb;
begin
  if u is null or private.mahal_role(p_household_id) is null then raise exception 'Not authorized' using errcode='42501'; end if;
  perform id from public.mahal_households where id=p_household_id for update;
  r:=private.mahal_role(p_household_id);
  if r is null or r not in ('owner','editor') then raise exception 'Not authorized' using errcode='42501'; end if;
  if not private.mahal_food_week_ok(p_week) or p_expected_version is null or p_expected_version<0 or p_key is null or length(p_key)>500 or p_checked is null then raise exception 'Invalid grocery check' using errcode='22023'; end if;
  select version,ingredients into v,items from public.mahal_food_weeks where household_id=p_household_id and week=p_week;
  if coalesce(v,0)<>p_expected_version then return private.mahal_food_snapshot(p_household_id,p_week,false); end if;
  select ord-1,x into idx,item from jsonb_array_elements(items) with ordinality as a(x,ord) where x->>'key'=p_key;
  if idx is null or (item->>'need')::bigint=0 then raise exception 'Ingredient not needed' using errcode='22023'; end if;
  if item->'checked'=to_jsonb(p_checked) then return private.mahal_food_snapshot(p_household_id,p_week,true); end if;
  update public.mahal_food_weeks set version=v+1,ingredients=jsonb_set(items,array[idx::text,'checked'],to_jsonb(p_checked)),updated_at=now()
  where household_id=p_household_id and week=p_week;
  insert into public.mahal_audit(household_id,actor_id,action,revision) values(p_household_id,u,'food_grocery_checked',v+1);
  return private.mahal_food_snapshot(p_household_id,p_week,true);
end $$;

revoke all on function private.mahal_food_unit(text),private.mahal_food_key(text,text),private.mahal_food_text(jsonb,integer),private.mahal_food_int(jsonb,integer,integer),private.mahal_food_ing(jsonb),private.mahal_food_week_ok(date),private.mahal_food_validate(jsonb),private.mahal_food_derive(jsonb,jsonb),private.mahal_food_snapshot(uuid,date,boolean) from public,anon,authenticated;
revoke all on function public.mahal_food_get(uuid,date),public.mahal_food_save_plan(uuid,date,bigint,jsonb,text),public.mahal_food_check(uuid,date,bigint,text,boolean) from public,anon,authenticated;
grant execute on function public.mahal_food_get(uuid,date),public.mahal_food_save_plan(uuid,date,bigint,jsonb,text),public.mahal_food_check(uuid,date,bigint,text,boolean) to authenticated;
commit;
