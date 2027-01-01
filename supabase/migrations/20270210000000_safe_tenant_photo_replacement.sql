begin;

alter table public.tenant_media
  add column replaces_media_id uuid;

alter table public.tenant_media
  add constraint tenant_media_replaces_media_fkey
  foreign key (replaces_media_id) references public.tenant_media(id) on delete set null,
  add constraint tenant_media_replacement_photo_only_check
  check (replaces_media_id is null or category='PHOTO'),
  add constraint tenant_media_replacement_no_self_check
  check (replaces_media_id is distinct from id);

create index tenant_media_replacement_target_idx
  on public.tenant_media(replaces_media_id)
  where replaces_media_id is not null;

do $migration$
declare
  v_verified_conflicts integer;
  v_active_conflicts integer;
begin
  select count(*) into v_verified_conflicts
  from (
    select onboarding_id
    from public.tenant_media
    where category='PHOTO' and status='VERIFIED'
    group by onboarding_id
    having count(*) > 1
  ) conflicts;
  if v_verified_conflicts > 0 then
    raise exception 'Cannot add tenant photograph replacement indexes: conflicting VERIFIED photographs exist';
  end if;

  select count(*) into v_active_conflicts
  from (
    select onboarding_id
    from public.tenant_media
    where category='PHOTO' and status in ('PENDING','FINALIZING')
    group by onboarding_id
    having count(*) > 1
  ) conflicts;
  if v_active_conflicts > 0 then
    raise exception 'Cannot add tenant photograph replacement indexes: conflicting active photographs exist';
  end if;
end
$migration$;

create unique index tenant_media_one_verified_photo
  on public.tenant_media(onboarding_id)
  where category='PHOTO' and status='VERIFIED';

create unique index tenant_media_one_active_photo
  on public.tenant_media(onboarding_id)
  where category='PHOTO' and status in ('PENDING','FINALIZING');

create function public.service_tenant_media_reserve_v2(
  p_actor uuid,
  p_id uuid,
  p_request_key uuid,
  p_category text,
  p_document_type text,
  p_description text,
  p_capture_source text,
  p_filename text,
  p_mime text,
  p_bytes integer,
  p_sha256 text,
  p_bucket text,
  p_replaces_media_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
declare
  o public.tenant_onboardings;
  target public.tenant_media;
  v_id uuid:=gen_random_uuid();
  v_ext text;
  m public.tenant_media;
  v_max integer;
  v_max_bytes integer;
begin
  o:=public._tenant_media_edit_lock(p_id,p_actor);

  select * into m
  from public.tenant_media
  where onboarding_id=p_id and request_key=p_request_key
  for update;
  if found then
    if m.sha256 is distinct from p_sha256
      or m.category is distinct from p_category
      or m.mime is distinct from p_mime
      or m.bytes is distinct from p_bytes
      or m.filename is distinct from left(regexp_replace(coalesce(p_filename,'file'),'[^a-zA-Z0-9._ -]','_','g'),120)
      or m.replaces_media_id is distinct from p_replaces_media_id
      or m.bucket is distinct from p_bucket
      or m.document_type is distinct from p_document_type
      or m.document_description is distinct from p_description
      or m.capture_source is distinct from p_capture_source
    then
      raise exception 'Upload retry metadata changed';
    end if;
    if m.status in ('PENDING','FINALIZING')
      and m.upload_expires_at<now()
      and (m.finalization_expires_at is null or m.finalization_expires_at<=now())
    then
      raise exception 'Upload expired or removed. Remove it and upload again.';
    end if;
    if m.status in ('REMOVED','FAILED','DELETING','DELETED') then
      raise exception 'Upload expired or removed. Remove it and upload again.';
    end if;
    return to_jsonb(m);
  end if;

  if p_replaces_media_id is not null and p_category is distinct from 'PHOTO' then
    raise exception 'Only tenant photographs support replacement';
  end if;

  v_max_bytes := case
    when p_mime='application/pdf' then (public.tenant_onboarding_policy_v1()->>'pdfBytes')::integer
    else (public.tenant_onboarding_policy_v1()->>'imageBytes')::integer
  end;
  if p_category is null or p_category not in ('DOCUMENT','PHOTO')
    or p_mime is null or p_mime not in ('image/jpeg','image/png','image/webp','application/pdf')
    or p_bytes is null or p_bytes<1 or p_bytes>v_max_bytes
    or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$'
    or p_bucket is null or p_bucket !~ '^[a-z0-9][a-z0-9-]{2,62}$'
  then
    raise exception 'Invalid media type, size or upload metadata';
  end if;

  if p_category='PHOTO' then
    update public.tenant_media expired
    set status='REMOVED',
        removed_at=now(),
        delete_after=greatest(now()+interval '1 day',expired.upload_expires_at+interval '1 day')
    where expired.onboarding_id=p_id
      and expired.category='PHOTO'
      and expired.replaces_media_id is not null
      and expired.status in ('PENDING','FINALIZING')
      and expired.upload_expires_at<now()
      and (expired.finalization_expires_at is null or expired.finalization_expires_at<=now());

    if p_replaces_media_id is null then
      if exists (
        select 1
        from public.tenant_media
        where onboarding_id=p_id
          and category='PHOTO'
          and status in ('PENDING','FINALIZING','VERIFIED')
      ) then
        raise exception 'Upload limit reached. Remove or replace an existing file first.';
      end if;
    else
      select * into target
      from public.tenant_media
      where id=p_replaces_media_id
      for update;
      if not found
        or target.onboarding_id<>p_id
        or target.property_id<>o.property_id
        or target.category<>'PHOTO'
        or target.status<> 'VERIFIED'
        or exists(select 1 from public.profiles p where p.avatar_media_id=target.id)
        or exists(select 1 from public.tenant_stays s where s.onboarding_id=p_id)
      then
        raise exception 'Replacement target is not an eligible verified photograph';
      end if;
      if exists (
        select 1
        from public.tenant_media
        where onboarding_id=p_id
          and category='PHOTO'
          and status in ('PENDING','FINALIZING')
      ) then
        raise exception 'A pending photograph replacement already exists';
      end if;
    end if;
  else
    v_max:= (public.tenant_onboarding_policy_v1()->>'documentFiles')::integer;
    if (
      select count(*)
      from public.tenant_media
      where onboarding_id=p_id
        and category='DOCUMENT'
        and status in ('PENDING','FINALIZING','VERIFIED')
    ) >= v_max then
      raise exception 'Upload limit reached. Remove or replace an existing file first.';
    end if;
  end if;

  v_ext:=case p_mime
    when 'image/jpeg' then 'jpg'
    when 'image/png' then 'png'
    when 'image/webp' then 'webp'
    else 'pdf'
  end;
  insert into public.tenant_media(
    id,onboarding_id,property_id,request_key,category,document_type,document_description,
    capture_source,bucket,upload_key,object_key,filename,mime,bytes,sha256,created_by,
    upload_expires_at,replaces_media_id
  )
  values(
    v_id,p_id,o.property_id,p_request_key,p_category,p_document_type,p_description,p_capture_source,p_bucket,
    'tenant-onboarding/'||o.property_id||'/'||p_id||'/uploads/'||v_id||'.'||v_ext,
    'tenant-onboarding/'||o.property_id||'/'||p_id||case when p_category='PHOTO' then '/photos/' else '/documents/' end||v_id||'.'||v_ext,
    left(regexp_replace(coalesce(p_filename,'file'),'[^a-zA-Z0-9._ -]','_','g'),120),
    p_mime,p_bytes,p_sha256,p_actor,now()+interval '5 minutes',p_replaces_media_id
  )
  returning * into m;
  return to_jsonb(m);
end
$$;

create or replace function public.service_tenant_media_reserve_v1(
  p_actor uuid,
  p_id uuid,
  p_request_key uuid,
  p_category text,
  p_document_type text,
  p_description text,
  p_capture_source text,
  p_filename text,
  p_mime text,
  p_bytes integer,
  p_sha256 text,
  p_bucket text
)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
begin
  return public.service_tenant_media_reserve_v2(
    p_actor,p_id,p_request_key,p_category,p_document_type,p_description,p_capture_source,
    p_filename,p_mime,p_bytes,p_sha256,p_bucket,null
  );
end
$$;

create or replace function public.service_tenant_media_confirm_v1(
  p_actor uuid,
  p_media uuid,
  p_action text,
  p_token uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
declare
  m public.tenant_media;
  target public.tenant_media;
begin
  select * into m from public.tenant_media where id=p_media;
  if not found then raise exception 'Upload not found'; end if;
  perform public._tenant_media_edit_lock(m.onboarding_id,p_actor);
  select * into m from public.tenant_media where id=p_media for update;
  if m.status='VERIFIED' then return to_jsonb(m); end if;

  if p_action='BEGIN' then
    if m.status not in ('PENDING','FINALIZING') or m.upload_expires_at<now() then
      raise exception 'Upload expired or removed. Remove it and upload again.';
    end if;
    if m.status='FINALIZING' and m.finalization_expires_at>now() then
      raise exception 'Upload confirmation in progress. Retry shortly.';
    end if;
    update public.tenant_media
    set status='FINALIZING',finalization_token=gen_random_uuid(),finalization_expires_at=now()+interval '2 minutes'
    where id=p_media
    returning * into m;
  elsif p_action='COMPLETE' then
    if m.status<>'FINALIZING' or m.finalization_token is distinct from p_token
      or m.finalization_expires_at<now()
    then
      raise exception 'Stale upload confirmation. Retry.';
    end if;

    if m.replaces_media_id is not null then
      if m.category is distinct from 'PHOTO' then
        raise exception 'Only tenant photographs support replacement';
      end if;
      select * into target
      from public.tenant_media
      where id=m.replaces_media_id
      for update;
      if not found
        or target.category is distinct from 'PHOTO'
        or target.onboarding_id<>m.onboarding_id
        or target.property_id<>m.property_id
        or target.status<> 'VERIFIED'
        or exists(select 1 from public.profiles p where p.avatar_media_id=target.id)
        or exists(select 1 from public.tenant_stays s where s.onboarding_id=m.onboarding_id)
      then
        raise exception 'Replacement target changed. Remove the pending replacement and retry.';
      end if;

      update public.tenant_media
      set status='REMOVED',removed_at=now(),
          delete_after=greatest(now()+interval '1 day',m.upload_expires_at+interval '1 day')
      where id=target.id;

      update public.tenant_media
      set status='VERIFIED',verified_at=now(),finalization_token=null,finalization_expires_at=null
      where id=p_media
      returning * into m;

      insert into public.tenant_onboarding_events(onboarding_id,actor_id,event,detail)
      values(
        m.onboarding_id,p_actor,'TENANT_PHOTO_REPLACED',
        jsonb_build_object('previousMediaId',target.id,'replacementMediaId',m.id)
      );
    else
      update public.tenant_media
      set status='VERIFIED',verified_at=now(),finalization_token=null,finalization_expires_at=null
      where id=p_media
      returning * into m;
    end if;
  elsif p_action='RETRY' then
    if m.status='FINALIZING' and m.finalization_token=p_token then
      update public.tenant_media
      set status='PENDING',finalization_token=null,finalization_expires_at=null
      where id=p_media
      returning * into m;
    end if;
  else
    raise exception 'Invalid confirmation operation';
  end if;
  return to_jsonb(m);
end
$$;

create or replace function public.tenant_media_remove_v1(p_media uuid)
returns void
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $$
declare
  m public.tenant_media;
begin
  select * into m from public.tenant_media where id=p_media;
  if not found then raise exception 'Upload not found'; end if;
  perform public._tenant_media_edit_lock(m.onboarding_id,auth.uid());
  select * into m from public.tenant_media where id=p_media for update;
  if m.status='FINALIZING' and m.finalization_expires_at>now() then
    raise exception 'Wait for upload confirmation before removing this file';
  end if;

  if m.category='PHOTO' then
    if exists(select 1 from public.tenant_media where replaces_media_id=m.id and status in ('PENDING','FINALIZING')) then
      raise exception 'Remove the pending replacement before removing the verified photograph';
    end if;
    if exists(select 1 from public.profiles where avatar_media_id=m.id)
      or exists(select 1 from public.tenant_stays where onboarding_id=m.onboarding_id)
    then
      raise exception 'Protected tenant photograph cannot be removed';
    end if;
  end if;

  update public.tenant_media
  set status='REMOVED',removed_at=now(),
      delete_after=greatest(now()+interval '1 day',upload_expires_at+interval '1 day')
  where id=p_media and status in ('PENDING','FINALIZING','VERIFIED','FAILED');
end
$$;

do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition := replace(pg_get_functiondef('public.service_tenant_media_cleanup_v1(text,integer,integer,uuid,uuid)'::regprocedure), E'\r\n', E'\n');
  v_old := E'  and (\n     (m.status in (''REMOVED'',''FAILED'') and m.delete_after<now())';
  v_new := E'  and (\n     (m.status in (''REMOVED'',''FAILED'') and m.delete_after<now())\n     or (m.category=''PHOTO'' and m.replaces_media_id is not null and m.status in (''PENDING'',''FINALIZING'') and (m.finalization_expires_at is null or m.finalization_expires_at<now()-interval ''1 day''))';
  v_count := (length(v_definition)-length(replace(v_definition,v_old,''))) / length(v_old);
  if v_count <> 1 then raise exception 'Could not safely patch tenant media cleanup candidate eligibility'; end if;
  v_definition := replace(v_definition,v_old,v_new);

  v_old := E'      (status in (''REMOVED'',''FAILED'') and delete_after<now())';
  v_new := E'      (status in (''REMOVED'',''FAILED'') and delete_after<now())\n      or (category=''PHOTO'' and replaces_media_id is not null and status in (''PENDING'',''FINALIZING'') and (finalization_expires_at is null or finalization_expires_at<now()-interval ''1 day''))';
  v_count := (length(v_definition)-length(replace(v_definition,v_old,''))) / length(v_old);
  if v_count <> 1 then raise exception 'Could not safely patch tenant media cleanup candidate deletion'; end if;
  v_definition := replace(v_definition,v_old,v_new);

  v_old := E'     if o.status=''DRAFT'' and m.status not in (''REMOVED'',''FAILED'',''DELETING'') then update public.tenant_onboardings set status=''CANCELLED'',updated_at=now() where id=o.id; end if;';
  v_new := E'     if o.status=''DRAFT'' and m.status not in (''REMOVED'',''FAILED'',''DELETING'') and not (m.category=''PHOTO'' and m.replaces_media_id is not null and m.status in (''PENDING'',''FINALIZING'')) then update public.tenant_onboardings set status=''CANCELLED'',updated_at=now() where id=o.id; end if;';
  v_count := (length(v_definition)-length(replace(v_definition,v_old,''))) / length(v_old);
  if v_count <> 1 then raise exception 'Could not safely patch tenant media cleanup draft cancellation'; end if;
  v_definition := replace(v_definition,v_old,v_new);
  execute v_definition;
end
$migration$;

do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition := replace(pg_get_functiondef('public.tenant_claim_stay_v1(text)'::regprocedure), E'\r\n', E'\n');
  v_old := E' set avatar_media_id=(select m.id from public.tenant_media m where m.onboarding_id=o.id and m.category=''PHOTO'' and m.status=''VERIFIED'' order by m.verified_at desc nulls last,m.created_at desc,m.id desc limit 1),';
  v_new := E' set avatar_media_id=(select m.id from public.tenant_media m where m.onboarding_id=o.id and m.category=''PHOTO'' and m.status=''VERIFIED'' order by m.verified_at desc nulls last,m.created_at desc,m.id desc limit 1 for update),';
  v_count := (length(v_definition)-length(replace(v_definition,v_old,''))) / length(v_old);
  if v_count <> 1 then raise exception 'Could not safely lock tenant claim profile photograph'; end if;
  v_definition := replace(v_definition,v_old,v_new);
  execute v_definition;

  v_definition := replace(pg_get_functiondef('public.tenant_onboarding_allocate_v1(uuid,uuid,jsonb,jsonb)'::regprocedure), E'\r\n', E'\n');
  v_old := E' set avatar_media_id=(select m.id from public.tenant_media m where m.onboarding_id=p_id and m.category=''PHOTO'' and m.status=''VERIFIED'' order by m.verified_at desc nulls last,m.created_at desc,m.id desc limit 1),';
  v_new := E' set avatar_media_id=(select m.id from public.tenant_media m where m.onboarding_id=p_id and m.category=''PHOTO'' and m.status=''VERIFIED'' order by m.verified_at desc nulls last,m.created_at desc,m.id desc limit 1 for update),';
  v_count := (length(v_definition)-length(replace(v_definition,v_old,''))) / length(v_old);
  if v_count <> 1 then raise exception 'Could not safely lock tenant approval profile photograph'; end if;
  v_definition := replace(v_definition,v_old,v_new);
  execute v_definition;
end
$migration$;

revoke all on function public.service_tenant_media_reserve_v1(uuid,uuid,uuid,text,text,text,text,text,text,integer,text,text) from public,anon,authenticated;
revoke all on function public.service_tenant_media_reserve_v2(uuid,uuid,uuid,text,text,text,text,text,text,integer,text,text,uuid) from public,anon,authenticated;
grant execute on function public.service_tenant_media_reserve_v1(uuid,uuid,uuid,text,text,text,text,text,text,integer,text,text) to service_role;
grant execute on function public.service_tenant_media_reserve_v2(uuid,uuid,uuid,text,text,text,text,text,text,integer,text,text,uuid) to service_role;

notify pgrst,'reload schema';
commit;
