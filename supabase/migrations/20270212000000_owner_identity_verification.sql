begin;

alter table public.owner_profiles
  add column if not exists avatar_media_id uuid;

create table if not exists public.owner_identity_verifications (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.owner_profiles(user_id) on delete cascade,
  revision integer not null default 1,
  status text not null default 'INCOMPLETE',
  submitted_profile_snapshot jsonb,
  submitted_media_ids uuid[],
  submitted_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id),
  review_reason text,
  correction_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint owner_identity_verifications_status_check
    check (status in ('INCOMPLETE','PENDING','APPROVED','CORRECTION_REQUIRED','REJECTED')),
  constraint owner_identity_verifications_owner_revision_key unique(owner_id, revision)
);

create table if not exists public.owner_identity_media (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.owner_profiles(user_id) on delete cascade,
  verification_id uuid not null references public.owner_identity_verifications(id) on delete cascade,
  request_key uuid not null,
  category text not null,
  document_type text,
  document_description text,
  capture_source text,
  filename text not null,
  mime text not null,
  bytes integer not null check(bytes > 0),
  sha256 text not null check(sha256 ~ '^[0-9a-f]{64}$'),
  bucket text not null,
  upload_key text not null,
  object_key text not null,
  upload_status text not null default 'PENDING',
  finalization_token uuid,
  finalization_expires_at timestamptz,
  upload_expires_at timestamptz,
  staging_deleted_at timestamptz,
  verified_at timestamptz,
  removed_at timestamptz,
  delete_after timestamptz,
  deletion_claim_token uuid,
  deletion_claim_expires_at timestamptz,
  replaces_media_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint owner_identity_media_category_check check(category in ('PHOTO','DOCUMENT')),
  constraint owner_identity_media_status_check check(upload_status in ('PENDING','FINALIZING','VERIFIED','FAILED','REMOVED','DELETING','DELETED')),
  constraint owner_identity_media_request_key_key unique(owner_id, request_key),
  constraint owner_identity_media_replacement_no_self_check
    check (replaces_media_id is distinct from id),
  constraint owner_identity_media_capture_source_check
    check(capture_source is not null and capture_source in ('CAMERA','GALLERY','UPLOAD')),
  constraint owner_identity_media_filename_check check(nullif(btrim(filename),'') is not null),
  constraint owner_identity_media_mime_check check(mime in ('image/jpeg','image/png','image/webp','application/pdf')),
  constraint owner_identity_media_document_type_check
    check(category <> 'DOCUMENT' or document_type in ('AADHAAR','PAN','DRIVING_LICENCE','VOTER_ID','PASSPORT','OTHER')),
  constraint owner_identity_media_other_description_check
    check(category <> 'DOCUMENT' or document_type <> 'OTHER' or nullif(btrim(document_description),'') is not null)
);

create table if not exists public.owner_identity_deletion_queue (
  id uuid primary key default gen_random_uuid(),
  media_id uuid,
  owner_id uuid,
  bucket text not null,
  upload_key text not null,
  object_key text not null,
  delete_after timestamptz not null default now(),
  deletion_claim_token uuid,
  deletion_claim_expires_at timestamptz,
  status text not null default 'PENDING',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint owner_identity_deletion_queue_status_check check(status in ('PENDING','DELETING','DELETED'))
);

create unique index if not exists owner_identity_verifications_id_owner_key
  on public.owner_identity_verifications(id,owner_id);

create unique index if not exists owner_identity_media_id_owner_key
  on public.owner_identity_media(id,owner_id);

create table if not exists public.owner_identity_revision_media (
  verification_id uuid not null,
  media_id uuid not null,
  owner_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (verification_id,media_id),
  foreign key (owner_id,verification_id) references public.owner_identity_verifications(owner_id,id) on delete cascade,
  foreign key (owner_id,media_id) references public.owner_identity_media(owner_id,id) on delete cascade
);

create index if not exists owner_identity_revision_media_media_idx
  on public.owner_identity_revision_media(media_id);

create unique index if not exists owner_identity_media_upload_key_key
  on public.owner_identity_media(upload_key);
create unique index if not exists owner_identity_media_object_key_key
  on public.owner_identity_media(object_key);

alter table public.owner_identity_media
  add constraint owner_identity_media_replaces_media_fkey
  foreign key (replaces_media_id) references public.owner_identity_media(id) on delete set null,
  add constraint owner_identity_media_owner_verification_fkey
  foreign key (owner_id,verification_id) references public.owner_identity_verifications(owner_id,id);

alter table public.owner_profiles
  drop constraint if exists owner_profiles_avatar_media_id_owner_identity_fk;
alter table public.owner_profiles
  add constraint owner_profiles_avatar_media_id_owner_identity_fk
  foreign key (avatar_media_id,user_id) references public.owner_identity_media(id,owner_id) on delete set null (avatar_media_id);

create index if not exists owner_identity_verifications_owner_status_idx
  on public.owner_identity_verifications(owner_id,status,revision desc);
create unique index if not exists owner_identity_verifications_one_active_idx
  on public.owner_identity_verifications(owner_id)
  where status in ('INCOMPLETE','PENDING');
create index if not exists owner_identity_media_owner_status_idx
  on public.owner_identity_media(owner_id,category,upload_status);

alter table public.owner_identity_verifications enable row level security;
alter table public.owner_identity_media enable row level security;
alter table public.owner_identity_deletion_queue enable row level security;
alter table public.owner_identity_revision_media enable row level security;

revoke all on public.owner_identity_deletion_queue from public,anon,authenticated;
revoke all on public.owner_identity_revision_media from public,anon,authenticated;

create or replace function public.owner_identity_authorized(p_owner uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public,auth as $$
  select p_owner is not null
    and p_owner = auth.uid()
    and exists (
      select 1
      from public.user_roles r
      join public.profiles p on p.id=r.user_id
      where r.user_id=p_owner and r.role='OWNER'
        and p.registration_status='COMPLETED' and p.account_status='ACTIVE'
    );
$$;

create or replace function public.owner_identity_authorized_actor(p_owner uuid,p_actor uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
  select p_owner is not null and p_actor is not null and p_owner=p_actor
    and exists (
      select 1
      from public.user_roles r
      join public.profiles p on p.id=r.user_id
      where r.user_id=p_actor and r.role='OWNER'
        and p.registration_status='COMPLETED' and p.account_status='ACTIVE'
    );
$$;

create or replace function public.owner_identity_get_v1()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,auth as $$
declare v_owner uuid:=auth.uid(); v_result jsonb;
begin
  if not public.owner_identity_authorized(v_owner) then
    raise exception 'Active Owner account required' using errcode='42501';
  end if;
  select jsonb_build_object(
    'verification', coalesce((
      select to_jsonb(v) - 'submitted_profile_snapshot' - 'submitted_media_ids'
      from public.owner_identity_verifications v
      where v.owner_id=v_owner
      order by v.revision desc limit 1
    ), '{}'::jsonb),
    'effectiveApprovedVerification', coalesce((
      select to_jsonb(v) - 'submitted_profile_snapshot' - 'submitted_media_ids'
      from public.owner_identity_verifications v
      where v.owner_id=v_owner and v.status='APPROVED'
      order by v.revision desc limit 1
    ), '{}'::jsonb),
    'effectiveApprovedMedia', coalesce((
      select jsonb_agg(to_jsonb(m) - 'upload_key' - 'object_key' - 'sha256' - 'finalization_token' order by m.created_at)
      from public.owner_identity_media m
      where m.owner_id=v_owner
        and (m.verification_id=(select v.id from public.owner_identity_verifications v
          where v.owner_id=v_owner and v.status='APPROVED' order by v.revision desc limit 1)
          or exists(select 1 from public.owner_identity_revision_media r
            where r.owner_id=v_owner
              and r.verification_id=(select v.id from public.owner_identity_verifications v
                where v.owner_id=v_owner and v.status='APPROVED' order by v.revision desc limit 1)
              and r.media_id=m.id))
        and m.upload_status='VERIFIED'
        and m.removed_at is null
    ), '[]'::jsonb),
    'media', coalesce((
      select jsonb_agg(to_jsonb(m) - 'upload_key' - 'object_key' - 'sha256' - 'finalization_token' order by m.created_at)
      from public.owner_identity_media m
      where m.owner_id=v_owner
        and (m.verification_id=(select v.id from public.owner_identity_verifications v
          where v.owner_id=v_owner order by v.revision desc limit 1)
          or exists(select 1 from public.owner_identity_revision_media r
            where r.verification_id=(select v.id from public.owner_identity_verifications v
              where v.owner_id=v_owner order by v.revision desc limit 1)
              and r.media_id=m.id))
        and m.removed_at is null
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end $$;

create or replace function public.owner_identity_submit_v1()
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare v_owner uuid:=auth.uid(); v_verification public.owner_identity_verifications; v_photo_count integer; v_document_count integer;
begin
  if not public.owner_identity_authorized(v_owner) then
    raise exception 'Active Owner account required' using errcode='42501';
  end if;
  select * into v_verification from public.owner_identity_verifications
    where owner_id=v_owner order by revision desc limit 1 for update;
  if not found or v_verification.status<> 'INCOMPLETE' then
    raise exception 'Only the current editable verification revision may be submitted' using errcode='40900';
  end if;
  select count(*) filter(where category='PHOTO' and upload_status='VERIFIED'),
         count(*) filter(where category='DOCUMENT' and upload_status='VERIFIED')
    into v_photo_count,v_document_count
  from public.owner_identity_media m
  where m.owner_id=v_owner and m.removed_at is null
    and (m.verification_id=v_verification.id
      or exists(select 1 from public.owner_identity_revision_media r
        where r.verification_id=v_verification.id and r.media_id=m.id));
  if v_photo_count<>1 or v_document_count<1 or v_document_count>3 then
    raise exception 'One owner photograph and one to three verified identity documents are required' using errcode='22023';
  end if;
  if exists(select 1 from public.owner_identity_media
    where owner_id=v_owner and verification_id=v_verification.id
      and removed_at is null and upload_status<> 'VERIFIED') then
    raise exception 'Required identity media is still uploading or finalizing' using errcode='40900';
  end if;
  if not exists(select 1 from public.profiles p where p.id=v_owner
    and nullif(btrim(p.full_name),'') is not null
    and nullif(btrim(p.mobile_number),'') is not null) then
    raise exception 'Complete personal information is required' using errcode='22023';
  end if;
  update public.owner_identity_verifications set
    status='PENDING',
    submitted_profile_snapshot=(select jsonb_build_object('fullName',p.full_name,'mobileNumber',p.mobile_number,'email',u.email)
      from public.profiles p join auth.users u on u.id=p.id where p.id=v_owner),
    submitted_media_ids=array(select m.id from public.owner_identity_media m
      where m.owner_id=v_owner and m.upload_status='VERIFIED' and m.removed_at is null
        and (m.verification_id=v_verification.id
          or exists(select 1 from public.owner_identity_revision_media r
            where r.verification_id=v_verification.id and r.media_id=m.id))),
    submitted_at=now(), updated_at=now()
  where id=v_verification.id returning * into v_verification;
  return to_jsonb(v_verification);
end $$;

create or replace function public.owner_identity_reuse_media_v1(p_media_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare v_owner uuid:=auth.uid(); v_verification public.owner_identity_verifications; v_media public.owner_identity_media;
declare v_photo_count integer; v_document_count integer;
begin
  if not public.owner_identity_authorized(v_owner) then raise exception 'Active Owner account required' using errcode='42501'; end if;
  perform 1 from public.owner_profiles where user_id=v_owner for update;
  select * into v_verification from public.owner_identity_verifications
    where owner_id=v_owner and status='INCOMPLETE' order by revision desc limit 1 for update;
  if not found then raise exception 'No editable verification revision'; end if;
  select * into v_media from public.owner_identity_media
    where id=p_media_id and owner_id=v_owner and upload_status='VERIFIED' and removed_at is null;
  if not found then raise exception 'Media is unavailable'; end if;
  if not exists(select 1 from public.owner_identity_verifications source
    where source.owner_id=v_owner
      and (source.status='APPROVED'
        or source.submitted_media_ids @> array[v_media.id]::uuid[]
        or exists(select 1 from public.owner_identity_revision_media r
          where r.media_id=v_media.id and r.owner_id=v_owner)))
    then raise exception 'Media is not reusable'; end if;
  if v_media.verification_id=v_verification.id
    or exists(select 1 from public.owner_identity_revision_media r
      where r.verification_id=v_verification.id and r.media_id=v_media.id)
    then return; end if;
  select
    count(*) filter(where m.category='PHOTO'),
    count(*) filter(where m.category='DOCUMENT')
  into v_photo_count,v_document_count
  from public.owner_identity_media m
  where m.owner_id=v_owner
    and m.removed_at is null
    and m.upload_status in ('PENDING','FINALIZING','VERIFIED')
    and (m.verification_id=v_verification.id
      or exists(select 1 from public.owner_identity_revision_media r
        where r.verification_id=v_verification.id and r.media_id=m.id));
  if v_media.category='PHOTO' and v_photo_count>=1 then
    raise exception 'An owner photograph already exists';
  end if;
  if v_media.category='DOCUMENT' and v_document_count>=3 then
    raise exception 'Only three government ID documents are allowed';
  end if;
  insert into public.owner_identity_revision_media(verification_id,media_id,owner_id)
  values(v_verification.id,v_media.id,v_owner)
  on conflict do nothing;
end $$;

create or replace function public.owner_identity_ensure_revision_v1()
returns uuid language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare v_owner uuid:=auth.uid(); v_id uuid; v_revision integer; v_status text;
begin
  if not public.owner_identity_authorized(v_owner) then raise exception 'Active Owner account required' using errcode='42501'; end if;
  perform 1 from public.owner_profiles where user_id=v_owner for update;
  select id,revision,status into v_id,v_revision,v_status from public.owner_identity_verifications
    where owner_id=v_owner order by revision desc limit 1 for update;
  if found and v_status='INCOMPLETE' then return v_id; end if;
  if found and v_status in ('CORRECTION_REQUIRED','REJECTED') then
    insert into public.owner_identity_verifications(owner_id,revision,status)
    values(v_owner,v_revision+1,'INCOMPLETE') returning id into v_id;
    return v_id;
  end if;
  if found and v_status='APPROVED' then
    insert into public.owner_identity_verifications(owner_id,revision,status)
    values(v_owner,v_revision+1,'INCOMPLETE') returning id into v_id;
    return v_id;
  end if;
  if found and v_status='PENDING' then raise exception 'A verification review is pending' using errcode='40900'; end if;
  insert into public.owner_identity_verifications(owner_id,revision,status)
  values(v_owner,1,'INCOMPLETE') returning id into v_id;
  return v_id;
end $$;

create or replace function public.service_owner_identity_media_reserve_v1(
  p_actor uuid,
  p_owner_id uuid,
  p_verification_id uuid,
  p_request_key uuid,
  p_category text,
  p_document_type text,
  p_document_description text,
  p_capture_source text,
  p_filename text,
  p_mime text,
  p_bytes integer,
  p_sha256 text,
  p_bucket text,
  p_replaces_media_id uuid default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare v_verification public.owner_identity_verifications; v_media public.owner_identity_media; v_target public.owner_identity_media; v_ext text;
begin
  if p_actor is null or p_owner_id is null or p_owner_id<>p_actor
    or not public.owner_identity_authorized_actor(p_owner_id,p_actor) then
    raise exception 'Owner identity media access denied' using errcode='42501';
  end if;
  select * into v_verification from public.owner_identity_verifications
    where id=p_verification_id and owner_id=p_owner_id for update;
  if not found or v_verification.status<> 'INCOMPLETE'
    then raise exception 'Verification is locked'; end if;
  select * into v_media from public.owner_identity_media
    where owner_id=p_owner_id and request_key=p_request_key;
  if found then
    if v_media.sha256 is distinct from p_sha256 or v_media.mime is distinct from p_mime
      or v_media.bytes is distinct from p_bytes or v_media.category is distinct from p_category
        or v_media.verification_id is distinct from p_verification_id
        or v_media.document_type is distinct from p_document_type
        or v_media.document_description is distinct from p_document_description
        or v_media.capture_source is distinct from p_capture_source
        or v_media.filename is distinct from left(regexp_replace(coalesce(p_filename,'file'),'[^a-zA-Z0-9._ -]','_','g'),120)
        or v_media.bucket is distinct from p_bucket
        or v_media.replaces_media_id is distinct from p_replaces_media_id
      then raise exception 'Upload retry metadata changed'; end if;
      if v_media.upload_status in ('REMOVED','FAILED','DELETED','DELETING')
        or (v_media.upload_status in ('PENDING','FINALIZING') and v_media.upload_expires_at<now()
          and (v_media.finalization_expires_at is null or v_media.finalization_expires_at<=now()))
        then raise exception 'Upload expired or removed. Remove it and upload again.'; end if;
    return to_jsonb(v_media);
  end if;
  if p_category not in ('PHOTO','DOCUMENT')
    or p_mime not in ('image/jpeg','image/png','image/webp','application/pdf')
    or p_bytes<1 or p_sha256 !~ '^[0-9a-f]{64}$'
    or p_bucket !~ '^[a-z0-9][a-z0-9-]{2,62}$'
    then raise exception 'Invalid owner identity media metadata'; end if;
  if p_capture_source is null or p_capture_source not in ('CAMERA','GALLERY','UPLOAD')
    or nullif(btrim(coalesce(p_filename,'')),'') is null
    or p_mime is null or p_bytes is null or p_sha256 is null
    then raise exception 'Invalid owner identity media metadata'; end if;
  if p_category='PHOTO' and p_mime='application/pdf' then raise exception 'Owner photograph must be an image'; end if;
  if p_category='PHOTO' and p_bytes>3*1024*1024 then raise exception 'Owner photograph exceeds 3 MiB'; end if;
  if p_category='DOCUMENT' and p_mime='application/pdf' and p_bytes>10*1024*1024 then raise exception 'PDF exceeds 10 MiB'; end if;
  if p_category='DOCUMENT' and p_mime<> 'application/pdf' and p_bytes>5*1024*1024 then raise exception 'Government ID image exceeds 5 MiB'; end if;
  if p_category='DOCUMENT' and p_document_type is null then raise exception 'Government ID type is required'; end if;
  if p_category='DOCUMENT' and p_document_type='OTHER' and nullif(btrim(coalesce(p_document_description,'')),'') is null
    then raise exception 'Document description is required'; end if;
  if p_category='DOCUMENT' and p_document_type is distinct from 'OTHER' and p_document_description is not null
    and nullif(btrim(p_document_description),'') is null then raise exception 'Invalid document description'; end if;
  if p_mime='application/pdf' and p_bytes>10*1024*1024 then raise exception 'PDF exceeds 10 MiB'; end if;
  if p_mime<> 'application/pdf' and p_bytes>5*1024*1024 then raise exception 'Image exceeds 5 MiB'; end if;
  if p_category='PHOTO' and p_mime='application/pdf' then raise exception 'Owner photograph must be an image'; end if;
  if p_category='PHOTO' then
    if p_replaces_media_id is not null then
      select * into v_target from public.owner_identity_media
        where id=p_replaces_media_id and owner_id=p_owner_id
          and category='PHOTO' and upload_status='VERIFIED' and removed_at is null
          and (verification_id=p_verification_id or exists(select 1
            from public.owner_identity_revision_media r
            where r.verification_id=p_verification_id and r.media_id=public.owner_identity_media.id))
        for update;
      if not found then raise exception 'Replacement target is not an eligible verified photograph'; end if;
      if exists(select 1 from public.owner_identity_media
        where owner_id=p_owner_id and category='PHOTO'
          and replaces_media_id=p_replaces_media_id
          and upload_status in ('PENDING','FINALIZING')) then
        raise exception 'A pending photograph replacement already exists';
      end if;
    elsif exists(select 1 from public.owner_identity_media
      where owner_id=p_owner_id
        and category='PHOTO'
        and removed_at is null
        and upload_status in ('PENDING','FINALIZING','VERIFIED')
        and (verification_id=p_verification_id or exists(select 1
          from public.owner_identity_revision_media r
          where r.verification_id=p_verification_id and r.media_id=public.owner_identity_media.id))) then
      raise exception 'An owner photograph already exists';
    end if;
  end if;
  if p_category='DOCUMENT' and p_replaces_media_id is null
    and (select count(*) from public.owner_identity_media
      where owner_id=p_owner_id
        and category='DOCUMENT'
        and removed_at is null
        and upload_status in ('PENDING','FINALIZING','VERIFIED')
        and (verification_id=p_verification_id or exists(select 1
          from public.owner_identity_revision_media r
          where r.verification_id=p_verification_id and r.media_id=public.owner_identity_media.id)))>=3
    then raise exception 'Only three government ID documents are allowed'; end if;
  if p_category='DOCUMENT' and p_replaces_media_id is not null then
    select * into v_target from public.owner_identity_media
      where id=p_replaces_media_id and owner_id=p_owner_id
        and category='DOCUMENT' and upload_status='VERIFIED' and removed_at is null
        and (verification_id=p_verification_id or exists(select 1
          from public.owner_identity_revision_media r
          where r.verification_id=p_verification_id and r.media_id=public.owner_identity_media.id))
      for update;
    if not found then raise exception 'Replacement target is not an eligible verified document'; end if;
    if exists(select 1 from public.owner_identity_media
      where owner_id=p_owner_id and replaces_media_id=p_replaces_media_id
        and upload_status in ('PENDING','FINALIZING')) then
      raise exception 'A pending document replacement already exists';
    end if;
  end if;
  v_ext:=case p_mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' else 'pdf' end;
  insert into public.owner_identity_media(
    owner_id,verification_id,request_key,category,document_type,document_description,capture_source,
    filename,mime,bytes,sha256,bucket,upload_key,object_key,upload_expires_at,replaces_media_id
  ) values(
    p_owner_id,p_verification_id,p_request_key,p_category,p_document_type,p_document_description,p_capture_source,
    left(regexp_replace(coalesce(p_filename,'file'),'[^a-zA-Z0-9._ -]','_','g'),120),
    p_mime,p_bytes,p_sha256,p_bucket,
    'owner-identity/'||p_owner_id||'/uploads/'||gen_random_uuid()||'.'||v_ext,
    'owner-identity/'||p_owner_id||'/media/'||gen_random_uuid()||'.'||v_ext,
    now()+interval '5 minutes',p_replaces_media_id
  ) returning * into v_media;
  return to_jsonb(v_media);
end $$;

create or replace function public.service_owner_identity_media_confirm_v1(
  p_actor uuid,p_media_id uuid,p_action text,p_finalization_token uuid default null
)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare v_media public.owner_identity_media;
begin
  if p_actor is null then raise exception 'Actor is required' using errcode='42501'; end if;
  select * into v_media from public.owner_identity_media where id=p_media_id;
  if not found or v_media.owner_id<>p_actor or not public.owner_identity_authorized_actor(p_actor,p_actor)
    then raise exception 'Media not found or access denied' using errcode='42501'; end if;
  perform 1 from public.owner_identity_verifications v
    where v.id=v_media.verification_id and v.owner_id=p_actor
    for update;
  select * into v_media from public.owner_identity_media where id=p_media_id for update;
  if not exists(select 1 from public.owner_identity_verifications v
    where v.id=v_media.verification_id and v.owner_id=v_media.owner_id and v.status='INCOMPLETE')
    then raise exception 'Only the current editable verification revision may be changed'; end if;
  if p_action='BEGIN' then
    if v_media.upload_status='VERIFIED' then return to_jsonb(v_media); end if;
    if v_media.upload_status not in ('PENDING','FINALIZING') or v_media.upload_expires_at<now()
      then raise exception 'Upload expired or removed'; end if;
    if v_media.upload_status='FINALIZING' and v_media.finalization_expires_at>now()
      then raise exception 'Upload confirmation is already in progress'; end if;
    update public.owner_identity_media set upload_status='FINALIZING',
      finalization_token=gen_random_uuid(),finalization_expires_at=now()+interval '2 minutes',updated_at=now()
      where id=p_media_id returning * into v_media;
  elsif p_action='COMPLETE' then
    if v_media.upload_status='VERIFIED' then return to_jsonb(v_media); end if;
    if v_media.upload_status<> 'FINALIZING' or v_media.finalization_token is distinct from p_finalization_token
      or v_media.finalization_expires_at is null or v_media.finalization_expires_at<now()
      then raise exception 'Upload confirmation is stale'; end if;
    if v_media.replaces_media_id is not null then
      perform 1 from public.owner_identity_media target
        where target.id=v_media.replaces_media_id
          and target.owner_id=v_media.owner_id
          and target.category=v_media.category
          and target.upload_status='VERIFIED'
          and target.removed_at is null
        for update;
      if not found then raise exception 'Replacement target changed'; end if;
      if not exists(select 1 from public.owner_identity_verifications target_v
        where target_v.id=(select target.verification_id from public.owner_identity_media target
          where target.id=v_media.replaces_media_id)
          and (target_v.status in ('PENDING','APPROVED')
            or target_v.submitted_media_ids @> array[v_media.replaces_media_id]::uuid[]))
        and not exists(select 1 from public.owner_identity_revision_media r
          where r.media_id=v_media.replaces_media_id
            and r.verification_id<>v_media.verification_id)
        and not exists(select 1 from public.owner_profiles op
          where op.avatar_media_id=v_media.replaces_media_id)
        then
        update public.owner_identity_media set upload_status='REMOVED',removed_at=now(),
          delete_after=greatest(now()+interval '1 day',coalesce(upload_expires_at,now())+interval '1 day'),
          updated_at=now()
          where id=v_media.replaces_media_id;
      else
        delete from public.owner_identity_revision_media r
        where r.verification_id=v_media.verification_id
          and r.media_id=v_media.replaces_media_id;
      end if;
    end if;
    update public.owner_identity_media set upload_status='VERIFIED',verified_at=now(),
      finalization_token=null,finalization_expires_at=null,updated_at=now()
      where id=p_media_id returning * into v_media;
    if not found then raise exception 'Upload confirmation is stale'; end if;
  elsif p_action='RETRY' then
    if v_media.upload_status='FINALIZING' and v_media.finalization_token is not distinct from p_finalization_token then
      update public.owner_identity_media set upload_status='PENDING',
        finalization_token=null,finalization_expires_at=null,updated_at=now()
        where id=p_media_id returning * into v_media;
    end if;
  else raise exception 'Invalid confirmation action'; end if;
  return to_jsonb(v_media);
end $$;

create or replace function public._owner_identity_admin_authorized()
returns boolean language sql stable security definer set search_path=pg_catalog,public,auth as $$
  select coalesce(auth.jwt()->>'aal','')='aal2'
    and exists(select 1 from public.user_roles r join public.profiles p on p.id=r.user_id
      where r.user_id=auth.uid() and r.role='SUPER_ADMIN'
        and p.registration_status='COMPLETED' and p.account_status='ACTIVE');
$$;

create or replace function public.admin_owner_identity_decide_v1(p_verification_id uuid,p_decision text,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare v_record public.owner_identity_verifications; v_media public.owner_identity_media;
begin
  if not public._owner_identity_admin_authorized() then raise exception 'Active AAL2 Super Admin required' using errcode='42501'; end if;
  if p_decision not in ('APPROVED','CORRECTION_REQUIRED','REJECTED') then raise exception 'Invalid decision'; end if;
  if p_decision<> 'APPROVED' and nullif(btrim(coalesce(p_reason,'')),'') is null then raise exception 'A reason is required'; end if;
  select * into v_record from public.owner_identity_verifications where id=p_verification_id for update;
  if not found or v_record.status<> 'PENDING' then raise exception 'Verification is not pending'; end if;
  for v_media in
    select m.* from public.owner_identity_media m
    where m.id=any(v_record.submitted_media_ids)
      and (m.verification_id=v_record.id or exists(select 1
        from public.owner_identity_revision_media r
        where r.verification_id=v_record.id and r.media_id=m.id))
    order by m.id
    for update
  loop
    if v_media.owner_id<>v_record.owner_id
      then raise exception 'Submitted media ownership mismatch'; end if;
  end loop;
  update public.owner_identity_verifications set status=p_decision,reviewed_at=now(),reviewed_by=auth.uid(),
    review_reason=p_reason,correction_notes=case when p_decision='CORRECTION_REQUIRED' then p_reason else null end,
    updated_at=now() where id=p_verification_id returning * into v_record;
  if p_decision='APPROVED' then
    if v_record.submitted_media_ids is null
      or cardinality(v_record.submitted_media_ids)<2
      or not exists(select 1 from public.owner_identity_media m
        where m.id=any(v_record.submitted_media_ids)
          and (m.verification_id=v_record.id or exists(select 1
            from public.owner_identity_revision_media r
            where r.verification_id=v_record.id and r.media_id=m.id))
          and m.category='PHOTO' and m.upload_status='VERIFIED')
      or not exists(select 1 from public.owner_identity_media m
        where m.id=any(v_record.submitted_media_ids)
          and (m.verification_id=v_record.id or exists(select 1
            from public.owner_identity_revision_media r
            where r.verification_id=v_record.id and r.media_id=m.id))
          and m.category='DOCUMENT' and m.upload_status='VERIFIED')
      or cardinality(v_record.submitted_media_ids) <> (
        select count(*) from public.owner_identity_media m
        where m.id=any(v_record.submitted_media_ids)
          and (m.verification_id=v_record.id or exists(select 1
            from public.owner_identity_revision_media r
            where r.verification_id=v_record.id and r.media_id=m.id))
          and m.upload_status='VERIFIED'
          and m.removed_at is null
      )
      or exists(select 1 from public.owner_identity_media m
        where m.id=any(v_record.submitted_media_ids)
          and (m.verification_id=v_record.id or exists(select 1
            from public.owner_identity_revision_media r
            where r.verification_id=v_record.id and r.media_id=m.id))
          and (m.upload_status<> 'VERIFIED' or m.removed_at is not null))
      then raise exception 'Submitted identity media is incomplete'; end if;
    update public.owner_profiles set avatar_media_id=(
      select m.id from public.owner_identity_media m
      where m.id=any(v_record.submitted_media_ids)
        and (m.verification_id=p_verification_id or exists(select 1
          from public.owner_identity_revision_media r
          where r.verification_id=p_verification_id and r.media_id=m.id))
        and m.category='PHOTO'
        and m.upload_status='VERIFIED'
      limit 1
    ),updated_at=now() where user_id=v_record.owner_id;
  end if;
  insert into public.app_notifications(
    user_id,target_role,title,body,route,category,reference_type,reference_id
  ) values(
    v_record.owner_id,'PG_OWNER',
    case p_decision when 'APPROVED' then 'Owner identity verified'
      when 'CORRECTION_REQUIRED' then 'Owner identity correction required'
      else 'Owner identity verification rejected' end,
    case p_decision when 'APPROVED' then 'Your owner identity has been verified successfully.'
      when 'CORRECTION_REQUIRED' then 'Your identity verification requires corrections.'
      else 'Your identity verification was not approved.' end,
    '/owner/profile','OWNER_IDENTITY','OWNER_IDENTITY_REVISION',v_record.id
  )
  on conflict do nothing;
  return to_jsonb(v_record);
end $$;

create or replace function public._owner_identity_property_guard()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if tg_op='INSERT' and new.owner_id is not null
    and not exists(select 1 from public.properties p
      where p.creation_request_id=new.creation_request_id
        and p.owner_id=new.owner_id)
    and not exists(select 1 from public.owner_identity_verifications v
      where v.owner_id=new.owner_id and v.status='APPROVED'
      and exists(select 1 from public.owner_profiles op
        where op.user_id=v.owner_id and op.avatar_media_id is not null)) then
    raise exception 'Approved owner identity verification is required before creating a property' using errcode='42501';
  end if;
  if tg_op='UPDATE' and new.approval_status in ('PENDING_APPROVAL','RESUBMITTED')
    and old.approval_status not in ('PENDING_APPROVAL','RESUBMITTED')
    and old.approval_status in ('DRAFT','CORRECTIONS_REQUIRED')
    and not exists(select 1 from public.owner_identity_verifications v
      where v.owner_id=new.owner_id and v.status='APPROVED'
      and exists(select 1 from public.owner_profiles op
        where op.user_id=v.owner_id and op.avatar_media_id is not null)) then
    raise exception 'Approved owner identity verification is required before submitting a property' using errcode='42501';
  end if;
  return new;
end $$;

drop trigger if exists owner_identity_property_creation_guard on public.properties;
create trigger owner_identity_property_creation_guard
before insert on public.properties
for each row execute function public._owner_identity_property_guard();
drop trigger if exists owner_identity_property_submission_guard on public.properties;
create trigger owner_identity_property_submission_guard
before update on public.properties
for each row execute function public._owner_identity_property_guard();

revoke all on public.owner_identity_verifications from anon,authenticated;
revoke all on public.owner_identity_media from anon,authenticated;
revoke all on function public.owner_identity_authorized(uuid) from public,anon,authenticated;
revoke all on function public.owner_identity_authorized_actor(uuid,uuid) from public,anon,authenticated;
revoke all on function public.owner_identity_ensure_revision_v1() from public,anon;
revoke all on function public.owner_identity_submit_v1() from public,anon;
revoke all on function public.owner_identity_get_v1() from public,anon;
revoke all on function public.owner_identity_reuse_media_v1(uuid) from public,anon;
revoke all on function public.service_owner_identity_media_reserve_v1(uuid,uuid,uuid,uuid,text,text,text,text,text,text,integer,text,text,uuid) from public,anon,authenticated;
revoke all on function public.service_owner_identity_media_confirm_v1(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.owner_identity_get_v1() to authenticated;
grant execute on function public.owner_identity_submit_v1() to authenticated;
grant execute on function public.owner_identity_ensure_revision_v1() to authenticated;
grant execute on function public.owner_identity_reuse_media_v1(uuid) to authenticated;
grant execute on function public.admin_owner_identity_decide_v1(uuid,text,text) to authenticated;
grant execute on function public.service_owner_identity_media_reserve_v1(uuid,uuid,uuid,uuid,text,text,text,text,text,text,integer,text,text,uuid) to service_role;
grant execute on function public.service_owner_identity_media_confirm_v1(uuid,uuid,text,uuid) to service_role;

create or replace function public.admin_owner_identity_list_v1(
  p_search text default null,
  p_status text default 'PENDING',
  p_limit integer default 50,
  p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,auth as $$
declare v_rows jsonb; v_total integer;
begin
  if not public._owner_identity_admin_authorized()
    then raise exception 'Active AAL2 Super Admin required' using errcode='42501'; end if;
  select count(*) into v_total
  from public.owner_identity_verifications v
  join public.owner_profiles op on op.user_id=v.owner_id
  join public.profiles p on p.id=v.owner_id
  join auth.users u on u.id=v.owner_id
  where v.status = coalesce(p_status,v.status)
    and (p_search is null or p.full_name ilike '%'||p_search||'%'
      or p.mobile_number ilike '%'||p_search||'%' or u.email ilike '%'||p_search||'%');

  select jsonb_build_object(
    'items', coalesce(jsonb_agg(row_to_json(x) order by x.submitted_at desc), '[]'::jsonb),
    'total', v_total
  ) into v_rows
  from (
    select v.id,v.owner_id,v.revision,v.status,v.submitted_at,v.reviewed_at,v.review_reason,
      p.full_name,p.mobile_number,u.email,
      (select count(*) from public.owner_identity_media m
        where m.upload_status='VERIFIED' and m.removed_at is null
          and (m.verification_id=v.id or exists(select 1
            from public.owner_identity_revision_media r
            where r.verification_id=v.id and r.media_id=m.id))) as media_count
    from public.owner_identity_verifications v
    join public.owner_profiles op on op.user_id=v.owner_id
    join public.profiles p on p.id=v.owner_id
    join auth.users u on u.id=v.owner_id
    where v.status = coalesce(p_status,v.status)
      and (p_search is null or p.full_name ilike '%'||p_search||'%'
        or p.mobile_number ilike '%'||p_search||'%' or u.email ilike '%'||p_search||'%')
    order by v.submitted_at desc
    limit greatest(0,least(coalesce(p_limit,50),100))
    offset greatest(coalesce(p_offset,0),0)
  ) x;
  return coalesce(v_rows,'{"items":[],"total":0}'::jsonb);
end $$;

create or replace function public.admin_owner_identity_details_v1(p_verification_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,auth as $$
begin
  if not public._owner_identity_admin_authorized()
    then raise exception 'Active AAL2 Super Admin required' using errcode='42501'; end if;
  return (
    select jsonb_build_object(
      'verification', to_jsonb(v) - 'submitted_profile_snapshot' - 'submitted_media_ids',
      'personal', v.submitted_profile_snapshot,
      'media', coalesce((
        select jsonb_agg(to_jsonb(m) - 'upload_key' - 'object_key' - 'sha256' - 'finalization_token' order by m.created_at)
        from public.owner_identity_media m
        where m.id = any(v.submitted_media_ids)
          and (m.verification_id=v.id
            or exists(select 1 from public.owner_identity_revision_media r
              where r.verification_id=v.id and r.media_id=m.id))
          and m.upload_status='VERIFIED'
          and m.removed_at is null
      ),'[]'::jsonb)
    )
    from public.owner_identity_verifications v
    where v.id=p_verification_id
  );
end $$;

create or replace function public.owner_identity_media_remove_v1(p_media_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare v_media public.owner_identity_media; v_editable_id uuid;
begin
  if not public.owner_identity_authorized(auth.uid()) then raise exception 'Active Owner account required' using errcode='42501'; end if;
  select * into v_media from public.owner_identity_media m where m.id=p_media_id and m.owner_id=auth.uid();
  if not found then raise exception 'Media not found or access denied' using errcode='42501'; end if;
  perform 1 from public.owner_identity_verifications v
    where v.owner_id=auth.uid()
    order by v.revision desc
    for update;
  select * into v_media from public.owner_identity_media m where m.id=p_media_id for update;
  if not exists(select 1 from public.owner_identity_verifications v
    where v.id=v_media.verification_id and v.owner_id=auth.uid() and v.status='INCOMPLETE') then
    select id into v_editable_id from public.owner_identity_verifications
      where owner_id=auth.uid() and status='INCOMPLETE' order by revision desc limit 1;
    if v_editable_id is null or not exists(select 1
      from public.owner_identity_revision_media r
      where r.verification_id=v_editable_id and r.media_id=v_media.id)
      then raise exception 'Only current editable verification media may be removed'; end if;
  else
    v_editable_id:=v_media.verification_id;
  end if;
  if v_media.upload_status in ('DELETING','DELETED','REMOVED') then
    raise exception 'Deleted media cannot be removed';
  end if;
  delete from public.owner_identity_revision_media r
  where r.verification_id=v_editable_id and r.media_id=v_media.id;
  if v_media.verification_id<>v_editable_id then return; end if;
  if v_media.upload_status='FINALIZING' and v_media.finalization_expires_at>now()
    then raise exception 'Wait for upload confirmation before removing this file'; end if;
  if exists(select 1 from public.owner_identity_media replacement
    where replacement.replaces_media_id=v_media.id
      and replacement.upload_status in ('PENDING','FINALIZING','VERIFIED')) then
    raise exception 'Remove the pending replacement before removing this media';
  end if;
  update public.owner_identity_media set removed_at=now(),upload_status='REMOVED',
    delete_after=greatest(now()+interval '1 day',coalesce(upload_expires_at,now())+interval '1 day'),
    updated_at=now()
    where id=p_media_id;
end $$;

create or replace function public._owner_identity_account_cleanup()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  insert into public.owner_identity_deletion_queue(
    media_id,owner_id,bucket,upload_key,object_key,delete_after,status
  )
  select m.id,m.owner_id,m.bucket,m.upload_key,m.object_key,
    greatest(now(),coalesce(m.delete_after,now()),m.upload_expires_at,
      coalesce(m.finalization_expires_at,now()))+interval '1 day',
    'PENDING'
  from public.owner_identity_media m
  where m.owner_id=old.user_id
    and m.upload_status in ('PENDING','FINALIZING','VERIFIED','FAILED','REMOVED','DELETING');
  update public.owner_identity_media
  set upload_status='REMOVED',removed_at=now(),
      delete_after=greatest(now(),coalesce(delete_after,now()),upload_expires_at,
        coalesce(finalization_expires_at,now()))+interval '1 day',updated_at=now()
  where owner_id=old.user_id
    and upload_status in ('PENDING','FINALIZING','VERIFIED','FAILED');
  return old;
end $$;

drop trigger if exists owner_identity_account_cleanup on public.owner_profiles;
create trigger owner_identity_account_cleanup
before delete on public.owner_profiles
for each row execute function public._owner_identity_account_cleanup();

create or replace function public.service_owner_identity_media_cleanup_claim_v1(p_limit integer default 25)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_claim uuid:=gen_random_uuid(); v_rows jsonb;
begin
  update public.owner_identity_deletion_queue q
  set status='DELETING',deletion_claim_token=v_claim,
      deletion_claim_expires_at=now()+interval '10 minutes',updated_at=now()
  where q.id in (
    select q2.id
    from public.owner_identity_deletion_queue q2
    where (q2.status='PENDING' and q2.delete_after<=now())
      or (q2.status='DELETING' and q2.deletion_claim_expires_at<=now())
    order by q2.delete_after
    limit greatest(1,least(coalesce(p_limit,25),100))
    for update skip locked
  );

  update public.owner_identity_media m
  set upload_status='DELETING',
      deletion_claim_token=v_claim,
      deletion_claim_expires_at=now()+interval '10 minutes',
      updated_at=now()
  where m.id in (
    select m2.id
    from public.owner_identity_media m2
    where (
      (m2.upload_status in ('REMOVED','FAILED') and m2.delete_after<now())
      or (m2.upload_status in ('PENDING','FINALIZING')
        and m2.upload_expires_at<now()
        and (m2.finalization_expires_at is null or m2.finalization_expires_at<now()))
      or (m2.upload_status='DELETING'
        and m2.deletion_claim_expires_at<now())
    )
      and not exists(select 1 from public.owner_identity_verifications v
        where v.id=m2.verification_id and v.status in ('PENDING','APPROVED'))
      and not exists(select 1 from public.owner_identity_verifications v
        where v.id=m2.verification_id
          and v.submitted_media_ids @> array[m2.id]::uuid[])
    order by m2.delete_after
    limit greatest(1,least(coalesce(p_limit,25),100))
    for update skip locked
  );
  select jsonb_agg(to_jsonb(m) order by m.delete_after)
    into v_rows
  from public.owner_identity_media m
  where m.deletion_claim_token=v_claim;
  select coalesce(v_rows,'[]'::jsonb) || coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',q.id,'media_id',q.media_id,'bucket',q.bucket,'upload_key',q.upload_key,
      'object_key',q.object_key,'delete_after',q.delete_after,
      'deletion_claim_token',q.deletion_claim_token,'queue',true
    ) order by q.delete_after)
    from public.owner_identity_deletion_queue q
    where q.deletion_claim_token=v_claim
  ),'[]'::jsonb) into v_rows;
  return coalesce(v_rows,'[]'::jsonb);
end $$;

create or replace function public.service_owner_identity_media_cleanup_complete_v1(p_media_id uuid,p_claim_token uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  update public.owner_identity_deletion_queue
  set status='DELETED',deletion_claim_token=null,deletion_claim_expires_at=null,updated_at=now()
  where (id=p_media_id or media_id=p_media_id) and status='DELETING'
    and deletion_claim_token=p_claim_token
    and deletion_claim_expires_at>now();
  update public.owner_identity_media
  set upload_status='DELETED',removed_at=coalesce(removed_at,now()),
      deletion_claim_token=null,deletion_claim_expires_at=null,updated_at=now()
  where id=p_media_id and upload_status='DELETING'
    and deletion_claim_token=p_claim_token
    and deletion_claim_expires_at>now();
end $$;

create or replace function public.service_owner_identity_media_staging_cleanup_claim_v1(p_limit integer default 25)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_claim uuid:=gen_random_uuid(); v_rows jsonb;
begin
  update public.owner_identity_media m
  set deletion_claim_token=v_claim,
      deletion_claim_expires_at=now()+interval '10 minutes',
      updated_at=now()
  where m.id in (
    select m2.id
    from public.owner_identity_media m2
    where m2.upload_status='VERIFIED'
      and m2.staging_deleted_at is null
      and m2.upload_expires_at<now()
      and (m2.finalization_expires_at is null or m2.finalization_expires_at<now())
      and (m2.deletion_claim_expires_at is null or m2.deletion_claim_expires_at<now())
    order by m2.upload_expires_at
    limit greatest(1,least(coalesce(p_limit,25),100))
    for update skip locked
  );
  select jsonb_agg(jsonb_build_object(
    'id',m.id,'bucket',m.bucket,'media_id',m.id,'upload_key',m.upload_key,
    'deletion_claim_token',m.deletion_claim_token,'staging',true
  ) order by m.upload_expires_at)
    into v_rows
  from public.owner_identity_media m
  where m.deletion_claim_token=v_claim;
  return coalesce(v_rows,'[]'::jsonb);
end $$;

create or replace function public.service_owner_identity_media_staging_cleanup_complete_v1(p_media_id uuid,p_claim_token uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  update public.owner_identity_media
  set staging_deleted_at=now(),deletion_claim_token=null,
      deletion_claim_expires_at=null,updated_at=now()
  where id=p_media_id and upload_status='VERIFIED'
    and staging_deleted_at is null
    and deletion_claim_token=p_claim_token
    and deletion_claim_expires_at>now();
end $$;

revoke all on function public.service_owner_identity_media_staging_cleanup_claim_v1(integer) from public,anon,authenticated;
revoke all on function public.service_owner_identity_media_staging_cleanup_complete_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.service_owner_identity_media_staging_cleanup_claim_v1(integer) to service_role;
grant execute on function public.service_owner_identity_media_staging_cleanup_complete_v1(uuid,uuid) to service_role;

revoke all on function public.service_owner_identity_media_cleanup_claim_v1(integer) from public,anon,authenticated;
revoke all on function public.service_owner_identity_media_cleanup_complete_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.service_owner_identity_media_cleanup_claim_v1(integer) to service_role;
grant execute on function public.service_owner_identity_media_cleanup_complete_v1(uuid,uuid) to service_role;

revoke all on function public.admin_owner_identity_list_v1(text,text,integer,integer) from public,anon;
revoke all on function public.admin_owner_identity_details_v1(uuid) from public,anon;
revoke all on function public.admin_owner_identity_decide_v1(uuid,text,text) from public,anon;
revoke all on function public.owner_identity_media_remove_v1(uuid) from public,anon;
grant execute on function public.admin_owner_identity_list_v1(text,text,integer,integer) to authenticated;
grant execute on function public.admin_owner_identity_details_v1(uuid) to authenticated;
grant execute on function public.owner_identity_media_remove_v1(uuid) to authenticated;

commit;
