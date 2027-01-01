begin;

create or replace function public.service_security_deposit_cleanup_list_v1(p_actor uuid,p_limit integer default 20)
 returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
 select coalesce(jsonb_agg(id),'[]'::jsonb) from (
  select m.id
  from public.tenant_security_deposit_media m
  where m.status <> 'DELETED'
    and (m.lease_until is null or m.lease_until < now())
    and (
      m.status = 'DELETING'
      or (m.status in ('PENDING','FINALIZING') and m.expires_at < now() - interval '1 minute')
      or (
        m.status = 'VERIFIED'
        and m.expires_at < now() - interval '1 day'
        and (
          not exists(
            select 1
            from public.tenant_security_deposit_transactions t
            where t.media_id = m.id
          )
          or m.staging_deleted_at is null
        )
      )
    )
    and (p_actor is null or m.created_by=p_actor)
    and (p_actor is null or public._security_deposit_access_v1(m.stay_id,p_actor,true))
  order by m.expires_at
  limit greatest(1,least(coalesce(p_limit,20),100))
 ) x
$$;

create or replace function public.service_security_deposit_cleanup_scheduled_v1(p_limit integer default 20)
 returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
 select public.service_security_deposit_cleanup_list_v1(null,p_limit)
$$;

revoke all on function public.service_security_deposit_cleanup_list_v1(uuid,integer) from public,anon,authenticated,service_role;
revoke all on function public.service_security_deposit_cleanup_scheduled_v1(integer) from public,anon,authenticated,service_role;
grant execute on function public.service_security_deposit_cleanup_list_v1(uuid,integer) to service_role;
grant execute on function public.service_security_deposit_cleanup_scheduled_v1(integer) to service_role;

notify pgrst,'reload schema';
commit;
