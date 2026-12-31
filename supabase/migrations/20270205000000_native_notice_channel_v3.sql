begin;

alter table public.notification_push_queue
  drop constraint if exists notification_push_queue_channel_id_check;
alter table public.notification_push_queue
  add constraint notification_push_queue_channel_id_check
  check (channel_id in (
    'pgbuddy_transactional_v1',
    'pgbuddy_announcements_v1',
    'pgbuddy_notices_v1',
    'pgbuddy_notices_v2',
    'pgbuddy_notices_v3'
  ));

create or replace function public._notification_notice_channel_v1()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if exists (
    select 1
    from public.app_notifications n
    where n.id = new.app_notification_id
      and (n.event_type = 'OWNER_NOTICE' or n.category = 'NOTICE')
  ) then
    new.channel_id := 'pgbuddy_notices_v3';
  end if;
  return new;
end
$$;

update public.notification_push_queue q
set channel_id = 'pgbuddy_notices_v3',
    updated_at = now()
where q.state = 'PENDING'
  and q.channel_id <> 'pgbuddy_notices_v3'
  and exists (
    select 1
    from public.app_notifications n
    where n.id = q.app_notification_id
      and (n.event_type = 'OWNER_NOTICE' or n.category = 'NOTICE')
  );

revoke all on function public._notification_notice_channel_v1() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
