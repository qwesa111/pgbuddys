begin;

alter table public.profiles
  add column avatar_media_id uuid references public.tenant_media(id) on delete restrict;

create index profiles_avatar_media_id_idx
  on public.profiles(avatar_media_id)
  where avatar_media_id is not null;

create function public._guard_tenant_photo_size_v1()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.category = 'PHOTO' and new.bytes > 3145728 then
    raise exception 'Tenant photograph exceeds the 3 MB maximum';
  end if;
  return new;
end
$$;

revoke all on function public._guard_tenant_photo_size_v1() from public, anon, authenticated;

create trigger tenant_media_photo_size_guard
before insert or update of category, bytes on public.tenant_media
for each row execute function public._guard_tenant_photo_size_v1();

with latest_approved_photo as (
  select distinct on (o.user_id)
    o.user_id,
    m.id as media_id
  from public.tenant_onboardings o
  join public.tenant_media m on m.onboarding_id = o.id
  where o.user_id is not null
    and o.status = 'APPROVED'
    and m.category = 'PHOTO'
    and m.status = 'VERIFIED'
  order by o.user_id, o.reviewed_at desc nulls last, o.created_at desc, m.verified_at desc nulls last, m.id desc
)
update public.profiles p
set avatar_media_id = photo.media_id,
    avatar_url = null,
    updated_at = now()
from latest_approved_photo photo
where p.id = photo.user_id
  and exists (
    select 1
    from public.user_roles r
    where r.user_id = p.id and r.role = 'TENANT'
  );

do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition := pg_get_functiondef('public.tenant_onboarding_allocate_v1(uuid,uuid,jsonb,jsonb)'::regprocedure);
  v_definition := replace(v_definition, E'\r\n', E'\n');
  v_old := E'  update public.tenant_onboardings\n  set status = ''APPROVED'',\n      reviewed_by = auth.uid(),\n      reviewed_at = now(),\n      updated_at = now(),\n      submitted_at = coalesce(submitted_at, now())\n  where id = p_id;';
  v_new := v_old || E'\n if o.user_id is not null then\n   update public.profiles\n   set avatar_media_id=(select m.id from public.tenant_media m where m.onboarding_id=p_id and m.category=''PHOTO'' and m.status=''VERIFIED'' order by m.verified_at desc nulls last,m.created_at desc,m.id desc limit 1),\n       avatar_url=null,updated_at=now()\n   where id=o.user_id and exists(select 1 from public.tenant_media m where m.onboarding_id=p_id and m.category=''PHOTO'' and m.status=''VERIFIED'');\n end if;';
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 1 then
    raise exception 'Could not safely patch tenant_onboarding_allocate_v1';
  end if;
  v_definition := replace(v_definition, v_old, v_new);
  execute v_definition;

  v_definition := pg_get_functiondef('public.tenant_claim_stay_v1(text)'::regprocedure);
  v_old := 'update public.tenant_onboardings set user_id=auth.uid(),claimed_at=now(),claim_hash=null,claim_expires_at=null where id=o.id;';
  v_new := v_old || E'\n update public.profiles\n set avatar_media_id=(select m.id from public.tenant_media m where m.onboarding_id=o.id and m.category=''PHOTO'' and m.status=''VERIFIED'' order by m.verified_at desc nulls last,m.created_at desc,m.id desc limit 1),\n     avatar_url=null,updated_at=now()\n where id=auth.uid() and exists(select 1 from public.tenant_media m where m.onboarding_id=o.id and m.category=''PHOTO'' and m.status=''VERIFIED'');';
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 1 then
    raise exception 'Could not safely patch tenant_claim_stay_v1';
  end if;
  v_definition := replace(v_definition, v_old, v_new);
  execute v_definition;

  v_definition := pg_get_functiondef('public.service_tenant_media_cleanup_v1(text,integer,integer,uuid,uuid)'::regprocedure);
  v_old := 'and (m.finalization_expires_at is null or m.finalization_expires_at<now()-interval ''1 day'')';
  v_new := v_old || ' and not exists(select 1 from public.profiles p where p.avatar_media_id=m.id)';
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 1 then
    raise exception 'Could not safely patch tenant media cleanup eligibility';
  end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := 'for m in select * from public.tenant_media where onboarding_id=o.id and status<>''DELETED''';
  v_new := 'for m in select tm.* from public.tenant_media tm where tm.onboarding_id=o.id and tm.status<>''DELETED'' and not exists(select 1 from public.profiles p where p.avatar_media_id=tm.id)';
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 1 then
    raise exception 'Could not safely patch tenant media cleanup deletion';
  end if;
  v_definition := replace(v_definition, v_old, v_new);
  execute v_definition;
end
$migration$;

notify pgrst, 'reload schema';
commit;
