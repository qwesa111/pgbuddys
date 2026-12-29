begin;

alter table public.notification_device_tokens
  drop constraint if exists notification_device_tokens_platform_check;
alter table public.notification_device_tokens
  add constraint notification_device_tokens_platform_check
  check (platform in ('ANDROID', 'WEB'));

create or replace function public._notification_device_platform_v1()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  new.platform := case
    when left(new.installation_id, 4) = 'web-' then 'WEB'
    else 'ANDROID'
  end;
  return new;
end
$$;

drop trigger if exists notification_device_platform on public.notification_device_tokens;
create trigger notification_device_platform
before insert or update on public.notification_device_tokens
for each row execute function public._notification_device_platform_v1();

update public.notification_device_tokens
set platform = case when left(installation_id, 4) = 'web-' then 'WEB' else 'ANDROID' end
where platform is distinct from
  case when left(installation_id, 4) = 'web-' then 'WEB' else 'ANDROID' end;

alter table public.notification_push_queue
  drop constraint if exists notification_push_queue_channel_id_check;
alter table public.notification_push_queue
  add constraint notification_push_queue_channel_id_check
  check (channel_id in (
    'pgbuddy_transactional_v1',
    'pgbuddy_announcements_v1',
    'pgbuddy_notices_v1'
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
    new.channel_id := 'pgbuddy_notices_v1';
  end if;
  return new;
end
$$;

drop trigger if exists notification_notice_channel on public.notification_push_queue;
create trigger notification_notice_channel
before insert on public.notification_push_queue
for each row execute function public._notification_notice_channel_v1();

do $$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_catalog.pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'app_notifications'
     )
  then
    alter publication supabase_realtime add table public.app_notifications;
  end if;
end
$$;

revoke all on function public._notification_device_platform_v1() from public, anon, authenticated;
revoke all on function public._notification_notice_channel_v1() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
