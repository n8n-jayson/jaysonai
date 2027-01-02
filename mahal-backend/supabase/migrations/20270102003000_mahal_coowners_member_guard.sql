-- Correct reserved CURRENT_ROLE-name collision and require actual changed membership.
begin;
create or replace function public.mahal_set_co_owner(p_household uuid,p_member uuid,p_role text)
returns void language plpgsql security definer set search_path='' as $$
declare
  u uuid:=auth.uid();
  v_primary_id uuid;
  v_member_role text;
  v_updated_role text;
begin
  if u is null or private.mahal_role(p_household) is distinct from 'owner' then
    raise exception 'Not authorized' using errcode='42501';
  end if;
  select h.owner_id into v_primary_id from public.mahal_households h where h.id=p_household for update;
  if not found or v_primary_id is distinct from u or private.mahal_role(p_household) is distinct from 'owner'
      or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null) then
    raise exception 'Primary owner authorization required' using errcode='42501';
  end if;
  if p_member is null or p_member=v_primary_id or p_role is null or p_role not in ('owner','editor','viewer') then
    raise exception 'Primary owner cannot be changed; invalid role or member' using errcode='22023';
  end if;
  select m.role into v_member_role from public.mahal_memberships m
    where m.household_id=p_household and m.user_id=p_member;
  if not found or v_member_role is null then
    raise exception 'Existing member required' using errcode='22023';
  end if;

  if p_role='owner' then
    if not exists(select 1 from auth.users where id=p_member and email_confirmed_at is not null and email is not null) then
      raise exception 'Verified member email required' using errcode='22023';
    end if;
    if v_member_role='owner' then return; end if;
    if (select count(*) from public.mahal_memberships m where m.household_id=p_household and m.role='owner')>=2 then
      raise exception 'Maximum two owners per household' using errcode='22023';
    end if;
    -- Require an actual pre-existing nonowner membership to change.
    update public.mahal_memberships m set role='owner'
      where m.household_id=p_household and m.user_id=p_member and m.role=v_member_role and m.role in ('editor','viewer')
      returning m.role into v_updated_role;
    if not found or v_updated_role is distinct from 'owner' then
      raise exception 'Existing member could not be promoted' using errcode='22023';
    end if;
    insert into public.mahal_audit(household_id,actor_id,action,target_id)
      values(p_household,u,'co_owner_promoted',p_member);
  else
    if v_member_role is distinct from 'owner' then
      raise exception 'Use ordinary member role control' using errcode='22023';
    end if;
    update public.mahal_memberships m set role=p_role
      where m.household_id=p_household and m.user_id=p_member and m.role='owner'
      returning m.role into v_updated_role;
    if not found or v_updated_role is distinct from p_role then
      raise exception 'Additional owner could not be demoted' using errcode='22023';
    end if;
    insert into public.mahal_audit(household_id,actor_id,action,target_id)
      values(p_household,u,'co_owner_demoted',p_member);
  end if;
end $$;
revoke all on function public.mahal_set_co_owner(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.mahal_set_co_owner(uuid,uuid,text) to authenticated;
commit;
