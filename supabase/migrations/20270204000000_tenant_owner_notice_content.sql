begin;

create or replace function public.tenant_owner_notices_v1(
  p_limit integer default 100,
  p_offset integer default 0,
  p_notice_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_limit integer := greatest(1, least(coalesce(p_limit, 100), 200));
  v_offset integer := greatest(0, least(coalesce(p_offset, 0), 10000));
  v_result jsonb;
begin
  if v_user_id is null or public._tenant_actor('TENANT') is distinct from true then
    raise exception 'Active tenant required' using errcode = '42501';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', scoped.id,
        'propertyId', scoped.property_id,
        'propertyName', scoped.property_name,
        'title', scoped.title,
        'description', scoped.description,
        'category', scoped.category,
        'priority', scoped.priority,
        'publishedAt', scoped.published_at,
        'createdAt', scoped.created_at,
        'status', scoped.status
      )
      order by coalesce(scoped.published_at, scoped.created_at) desc, scoped.id desc
    ),
    '[]'::jsonb
  )
  into v_result
  from (
    select
      n.id,
      n.property_id,
      p.property_name,
      n.title,
      n.description,
      n.category,
      n.priority,
      n.published_at,
      n.created_at,
      n.status
    from public.owner_notice_recipients r
    join public.owner_notices n on n.id = r.notice_id
    left join public.properties p on p.id = n.property_id
    where r.user_id = v_user_id
      and n.status = 'PUBLISHED'
      and (p_notice_id is null or n.id = p_notice_id)
    order by coalesce(n.published_at, n.created_at) desc, n.id desc
    limit v_limit
    offset v_offset
  ) scoped;

  return v_result;
end
$$;

revoke all on function public.tenant_owner_notices_v1(integer, integer, uuid) from public, anon, service_role;
grant execute on function public.tenant_owner_notices_v1(integer, integer, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
