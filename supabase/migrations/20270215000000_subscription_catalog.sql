begin;

create table if not exists public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null,
  short_description text not null default '',
  detailed_description text not null default '',
  display_badge text,
  recommended boolean not null default false,
  display_order integer not null default 0,
  currency text not null default 'INR',
  original_price_paise bigint,
  selling_price_paise bigint not null,
  duration_value integer not null,
  duration_unit text not null,
  max_properties integer,
  max_floors integer,
  max_rooms integer,
  max_beds integer,
  max_tenants integer,
  max_staff integer,
  feature_ids text[] not null default '{}'::text[],
  additional_benefits text[] not null default '{}'::text[],
  status text not null default 'DRAFT',
  revision integer not null default 1,
  pending_payload jsonb,
  current_version_id uuid,
  created_by uuid not null default auth.uid(),
  updated_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  archived_at timestamptz,
  constraint subscription_plans_code_unique unique (code),
  constraint subscription_plans_code_check check (code ~ '^[A-Z0-9][A-Z0-9_-]{1,39}$'),
  constraint subscription_plans_name_check check (char_length(btrim(name)) between 2 and 100),
  constraint subscription_plans_currency_check check (currency = 'INR'),
  constraint subscription_plans_selling_check check (selling_price_paise >= 0 and selling_price_paise <= 100000000),
  constraint subscription_plans_original_check check (original_price_paise is null or (original_price_paise >= selling_price_paise and original_price_paise <= 100000000)),
  constraint subscription_plans_duration_check check (duration_value > 0 and duration_unit in ('DAYS','MONTHS','YEARS')),
  constraint subscription_plans_status_check check (status in ('DRAFT','PUBLISHED','INACTIVE','ARCHIVED')),
  constraint subscription_plans_limits_check check (
    (max_properties is null or (max_properties >= 0 and max_properties <= 1000000)) and
    (max_floors is null or (max_floors >= 0 and max_floors <= 1000000)) and
    (max_rooms is null or (max_rooms >= 0 and max_rooms <= 1000000)) and
    (max_beds is null or (max_beds >= 0 and max_beds <= 1000000)) and
    (max_tenants is null or (max_tenants >= 0 and max_tenants <= 1000000)) and
    (max_staff is null or (max_staff >= 0 and max_staff <= 1000000))
  )
);

create table if not exists public.subscription_plan_versions (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.subscription_plans(id) on delete restrict,
  version_number integer not null check (version_number > 0),
  code text not null,
  name text not null,
  original_price_paise bigint,
  selling_price_paise bigint not null,
  currency text not null default 'INR',
  duration_value integer not null,
  duration_unit text not null,
  feature_ids text[] not null default '{}'::text[],
  max_properties integer,
  max_floors integer,
  max_rooms integer,
  max_beds integer,
  max_tenants integer,
  max_staff integer,
  additional_benefits text[] not null default '{}'::text[],
  published_at timestamptz not null default now(),
  constraint subscription_plan_versions_unique unique(plan_id,version_number),
  constraint subscription_plan_versions_currency_check check(currency='INR'),
  constraint subscription_plan_versions_duration_check check(duration_value>0 and duration_unit in ('DAYS','MONTHS','YEARS')),
  constraint subscription_plan_versions_price_check check(selling_price_paise>=0 and selling_price_paise<=100000000
    and (original_price_paise is null or (original_price_paise>=selling_price_paise and original_price_paise<=100000000)))
);

do $$ begin
  if not exists(select 1 from pg_constraint where conname='subscription_plans_current_version_fk') then
    alter table public.subscription_plans
      add constraint subscription_plans_current_version_fk
      foreign key(current_version_id) references public.subscription_plan_versions(id) on delete restrict;
  end if;
end $$;

create index if not exists subscription_plans_published_order_idx
  on public.subscription_plans(display_order,name) where status='PUBLISHED';
create index if not exists subscription_plan_versions_plan_idx
  on public.subscription_plan_versions(plan_id,version_number desc);

alter table public.subscription_plans enable row level security;
alter table public.subscription_plan_versions enable row level security;

create or replace function public._subscription_admin_v1()
returns boolean language sql stable security definer set search_path=pg_catalog,public,auth
as $$ select auth.uid() is not null
  and coalesce(auth.jwt()->>'aal','')='aal2'
  and exists(select 1 from public.user_roles r join public.profiles p on p.id=r.user_id
    where r.user_id=auth.uid() and r.role='SUPER_ADMIN'
      and p.registration_status='COMPLETED' and p.account_status='ACTIVE') $$;

create or replace function public._subscription_owner_v1()
returns boolean language sql stable security definer set search_path=pg_catalog,public,auth
as $$ select auth.uid() is not null
  and exists(select 1 from public.user_roles r join public.profiles p on p.id=r.user_id
    where r.user_id=auth.uid() and r.role='OWNER'
      and p.registration_status='COMPLETED' and p.account_status='ACTIVE') $$;

create or replace function public.subscription_catalog_list_v1()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,auth
as $$
begin
  if public._subscription_admin_v1() then
    return (select coalesce(jsonb_agg(to_jsonb(p) order by p.display_order,p.name),'[]'::jsonb)
      from public.subscription_plans p);
  elsif public._subscription_owner_v1() then
    return (select coalesce(jsonb_agg(jsonb_build_object(
      'id',p.id,'current_version_id',p.current_version_id,'code',p.code,'name',p.name,
      'short_description',p.short_description,'detailed_description',p.detailed_description,
      'display_badge',p.display_badge,'recommended',p.recommended,'display_order',p.display_order,
      'currency',p.currency,'original_price_paise',p.original_price_paise,
      'selling_price_paise',p.selling_price_paise,'duration_value',p.duration_value,
      'duration_unit',p.duration_unit,'feature_ids',p.feature_ids,
      'max_properties',p.max_properties,'max_floors',p.max_floors,'max_rooms',p.max_rooms,
      'max_beds',p.max_beds,'max_tenants',p.max_tenants,'max_staff',p.max_staff,
      'additional_benefits',p.additional_benefits,'status',p.status) order by p.display_order,p.name),'[]'::jsonb)
      from public.subscription_plans p where p.status='PUBLISHED');
  end if;
  raise exception 'Active Super Admin or PG Owner required' using errcode='42501';
end $$;

create or replace function public.subscription_plan_save_v1(p_id uuid,p_expected_revision integer,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth
as $$
declare v_id uuid; v_revision integer; v_code text; v_name text; v_status text; v_published_at timestamptz;
  v_feature_ids text[]; v_benefits text[]; v_payload jsonb;
begin
  if not public._subscription_admin_v1() then raise exception 'Active AAL2 Super Admin required' using errcode='42501'; end if;
  if p_payload is null or jsonb_typeof(p_payload)<>'object' then raise exception 'Invalid plan payload' using errcode='22023'; end if;
  if jsonb_typeof(p_payload->'feature_ids') is distinct from 'array'
    or jsonb_typeof(p_payload->'additional_benefits') is distinct from 'array'
    or exists(select 1 from jsonb_array_elements(case when jsonb_typeof(p_payload->'feature_ids')='array' then p_payload->'feature_ids' else '[]'::jsonb end) x where jsonb_typeof(x)<>'string')
    or exists(select 1 from jsonb_array_elements(case when jsonb_typeof(p_payload->'additional_benefits')='array' then p_payload->'additional_benefits' else '[]'::jsonb end) x where jsonb_typeof(x)<>'string')
    or jsonb_array_length(p_payload->'feature_ids')>29
    or jsonb_array_length(p_payload->'additional_benefits')>20 then
    raise exception 'Invalid feature or benefit arrays' using errcode='22023';
  end if;
  v_feature_ids:=array(select jsonb_array_elements_text(p_payload->'feature_ids'));
  v_benefits:=array(select jsonb_array_elements_text(p_payload->'additional_benefits'));
  if coalesce(array_length(v_feature_ids,1),0) <> (select count(*)::integer from unnest(v_feature_ids))
    or exists(select 1 from unnest(v_feature_ids) f where f not in (
      'add-pg','my-properties','floors-beds','rooms-beds','qr-onboarding','all-tenants','joining-requests',
      'transfer-tenant','checkouts','tenant-documents','rent-collection','payment-history','security-deposits',
      'business-expenses','maintenance','scheduled-tasks','pg-rules','complaints','food-menu','notices',
      'parcels','visitor-management','staff-management','tracking-center','reports-analytics','reviews-ratings',
      'location-requests','startup-events','pg-finder-local'))
    or exists(select 1 from unnest(v_feature_ids) f group by f having count(*)>1)
    or exists(select 1 from unnest(v_benefits) b where b is null or char_length(b)<1 or char_length(b)>200)
    or exists(select 1 from unnest(v_feature_ids) f where f is null) then
    raise exception 'Unknown, duplicate or invalid feature identifier' using errcode='22023';
  end if;
  v_code:=upper(btrim(coalesce(p_payload->>'code','')));
  v_name:=btrim(coalesce(p_payload->>'name',''));
  if v_code !~ '^[A-Z0-9][A-Z0-9_-]{1,39}$' or char_length(v_name) not between 2 and 100
    or char_length(coalesce(p_payload->>'short_description',''))>300
    or char_length(coalesce(p_payload->>'detailed_description',''))>3000
    or char_length(coalesce(p_payload->>'display_badge',''))>40
    or coalesce((p_payload->>'display_order')::integer,0) not between -100000 and 100000 then
    raise exception 'Invalid plan identity or bounded text' using errcode='22023';
  end if;
  if coalesce(p_payload->>'currency','INR')<>'INR'
    or coalesce((p_payload->>'selling_price_paise')::bigint,-1)<0
    or coalesce((p_payload->>'selling_price_paise')::bigint,0)>100000000
    or coalesce((p_payload->>'duration_value')::integer,0)<=0
    or coalesce(p_payload->>'duration_unit','') not in ('DAYS','MONTHS','YEARS')
    or (p_payload->>'duration_unit'='DAYS' and (p_payload->>'duration_value')::integer>3650)
    or (p_payload->>'duration_unit'='MONTHS' and (p_payload->>'duration_value')::integer>120)
    or (p_payload->>'duration_unit'='YEARS' and (p_payload->>'duration_value')::integer>10)
    or (p_payload->>'original_price_paise' is not null and ((p_payload->>'original_price_paise')::bigint<(p_payload->>'selling_price_paise')::bigint or (p_payload->>'original_price_paise')::bigint>100000000))
    or exists(select 1 from jsonb_array_elements_text(jsonb_build_array(
      p_payload->'max_properties',p_payload->'max_floors',p_payload->'max_rooms',
      p_payload->'max_beds',p_payload->'max_tenants',p_payload->'max_staff')) x where x is not null and (x::integer<0 or x::integer>1000000))
    then raise exception 'Invalid plan pricing, duration or limits' using errcode='22023';
  end if;
  v_payload:=jsonb_build_object(
    'code',v_code,'name',v_name,'short_description',coalesce(p_payload->>'short_description',''),
    'detailed_description',coalesce(p_payload->>'detailed_description',''),
    'display_badge',nullif(btrim(coalesce(p_payload->>'display_badge','')),''),
    'recommended',coalesce((p_payload->>'recommended')::boolean,false),
    'display_order',coalesce((p_payload->>'display_order')::integer,0),'currency','INR',
    'original_price_paise',(p_payload->>'original_price_paise')::bigint,
    'selling_price_paise',(p_payload->>'selling_price_paise')::bigint,
    'duration_value',(p_payload->>'duration_value')::integer,'duration_unit',p_payload->>'duration_unit',
    'max_properties',(p_payload->>'max_properties')::integer,'max_floors',(p_payload->>'max_floors')::integer,
    'max_rooms',(p_payload->>'max_rooms')::integer,'max_beds',(p_payload->>'max_beds')::integer,
    'max_tenants',(p_payload->>'max_tenants')::integer,'max_staff',(p_payload->>'max_staff')::integer,
    'feature_ids',to_jsonb(v_feature_ids),'additional_benefits',to_jsonb(v_benefits));
  if p_id is null then
    if p_payload->>'status' is not null and p_payload->>'status'<> 'DRAFT' then raise exception 'New plans must start as DRAFT' using errcode='22023'; end if;
    insert into public.subscription_plans(code,name,short_description,detailed_description,display_badge,recommended,display_order,currency,
      original_price_paise,selling_price_paise,duration_value,duration_unit,max_properties,max_floors,max_rooms,max_beds,max_tenants,max_staff,
      feature_ids,additional_benefits,status,created_by,updated_by)
    select v_code,v_name,v_payload->>'short_description',v_payload->>'detailed_description',v_payload->>'display_badge',
      (v_payload->>'recommended')::boolean,(v_payload->>'display_order')::integer,'INR',
      (v_payload->>'original_price_paise')::bigint,(v_payload->>'selling_price_paise')::bigint,
      (v_payload->>'duration_value')::integer,v_payload->>'duration_unit',
      (v_payload->>'max_properties')::integer,(v_payload->>'max_floors')::integer,(v_payload->>'max_rooms')::integer,
      (v_payload->>'max_beds')::integer,(v_payload->>'max_tenants')::integer,(v_payload->>'max_staff')::integer,
      v_feature_ids,v_benefits,'DRAFT',auth.uid(),auth.uid() returning id,revision into v_id,v_revision;
  else
    select revision,status,published_at into v_revision,v_status,v_published_at from public.subscription_plans where id=p_id for update;
    if v_revision is null or v_revision<>coalesce(p_expected_revision,-1) then raise exception 'Plan changed. Reload and retry.' using errcode='40001'; end if;
    if v_status='ARCHIVED' then raise exception 'Archived plans cannot be restored or edited' using errcode='22023'; end if;
    if p_payload->>'status' is not null and p_payload->>'status'<>v_status then raise exception 'Lifecycle status cannot be changed through save' using errcode='22023'; end if;
    if v_status in ('PUBLISHED','INACTIVE') then
      if v_code<> (select code from public.subscription_plans where id=p_id) then raise exception 'Published plan code is immutable' using errcode='22023'; end if;
      update public.subscription_plans set pending_payload=v_payload,revision=revision+1,updated_by=auth.uid(),updated_at=now() where id=p_id
        returning id,revision into v_id,v_revision;
    else
      update public.subscription_plans set code=v_code,name=v_name,short_description=v_payload->>'short_description',
        detailed_description=v_payload->>'detailed_description',display_badge=v_payload->>'display_badge',
        recommended=(v_payload->>'recommended')::boolean,display_order=(v_payload->>'display_order')::integer,
        original_price_paise=(v_payload->>'original_price_paise')::bigint,selling_price_paise=(v_payload->>'selling_price_paise')::bigint,
        duration_value=(v_payload->>'duration_value')::integer,duration_unit=v_payload->>'duration_unit',
        max_properties=(v_payload->>'max_properties')::integer,max_floors=(v_payload->>'max_floors')::integer,
        max_rooms=(v_payload->>'max_rooms')::integer,max_beds=(v_payload->>'max_beds')::integer,
        max_tenants=(v_payload->>'max_tenants')::integer,max_staff=(v_payload->>'max_staff')::integer,
        feature_ids=v_feature_ids,additional_benefits=v_benefits,revision=revision+1,updated_by=auth.uid(),updated_at=now()
        where id=p_id returning id,revision into v_id,v_revision;
    end if;
  end if;
  return (select to_jsonb(p) from public.subscription_plans p where p.id=v_id);
exception when unique_violation then raise exception 'Plan code already exists' using errcode='23505';
end $$;

create or replace function public.subscription_plan_publish_v1(p_id uuid,p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth
as $$
declare v_revision integer; v_status text; v_pending jsonb; v_version integer; v_payload jsonb; v_id uuid;
begin
  if not public._subscription_admin_v1() then raise exception 'Active AAL2 Super Admin required' using errcode='42501'; end if;
  select revision,status,pending_payload into v_revision,v_status,v_pending from public.subscription_plans where id=p_id for update;
  if v_revision is null or v_revision<>coalesce(p_expected_revision,-1) then raise exception 'Plan changed. Reload and retry.' using errcode='40001'; end if;
  if v_status='ARCHIVED' then raise exception 'Archived plans cannot be republished' using errcode='22023'; end if;
  if v_status='PUBLISHED' and v_pending is null then raise exception 'No pending commercial changes to publish' using errcode='22023'; end if;
  if v_status='PUBLISHED' then v_payload:=v_pending;
  elsif v_status='INACTIVE' then v_payload:=coalesce(v_pending,(select to_jsonb(p)-'id'-'status'-'revision'-'pending_payload'-'current_version_id'-'created_by'-'updated_by'-'created_at'-'updated_at'-'published_at'-'archived_at' from public.subscription_plans p where p.id=p_id));
  else v_payload:=coalesce(v_pending,(select to_jsonb(p)-'id'-'status'-'revision'-'pending_payload'-'current_version_id'-'created_by'-'updated_by'-'created_at'-'updated_at'-'published_at'-'archived_at' from public.subscription_plans p where p.id=p_id));
  end if;
  select coalesce(max(version_number),0)+1 into v_version from public.subscription_plan_versions where plan_id=p_id;
  if v_status='PUBLISHED' or (v_status='INACTIVE' and v_pending is not null) then
    update public.subscription_plans set code=v_payload->>'code',name=v_payload->>'name',
      short_description=v_payload->>'short_description',detailed_description=v_payload->>'detailed_description',
      display_badge=v_payload->>'display_badge',recommended=(v_payload->>'recommended')::boolean,
      display_order=(v_payload->>'display_order')::integer,original_price_paise=(v_payload->>'original_price_paise')::bigint,
      selling_price_paise=(v_payload->>'selling_price_paise')::bigint,duration_value=(v_payload->>'duration_value')::integer,
      duration_unit=v_payload->>'duration_unit',max_properties=(v_payload->>'max_properties')::integer,
      max_floors=(v_payload->>'max_floors')::integer,max_rooms=(v_payload->>'max_rooms')::integer,
      max_beds=(v_payload->>'max_beds')::integer,max_tenants=(v_payload->>'max_tenants')::integer,
      max_staff=(v_payload->>'max_staff')::integer,feature_ids=array(select jsonb_array_elements_text(v_payload->'feature_ids')),
      additional_benefits=array(select jsonb_array_elements_text(v_payload->'additional_benefits')),
      pending_payload=null,status='PUBLISHED',published_at=coalesce(published_at,now()),revision=revision+1,
      updated_by=auth.uid(),updated_at=now() where id=p_id;
  elsif v_status='INACTIVE' and v_pending is null then
    update public.subscription_plans set status='PUBLISHED',published_at=coalesce(published_at,now()),revision=revision+1,
      pending_payload=null,updated_by=auth.uid(),updated_at=now() where id=p_id;
    return (select to_jsonb(p) from public.subscription_plans p where p.id=p_id);
  else
    update public.subscription_plans set status='PUBLISHED',published_at=coalesce(published_at,now()),revision=revision+1,
      pending_payload=null,updated_by=auth.uid(),updated_at=now() where id=p_id;
  end if;
  insert into public.subscription_plan_versions(plan_id,version_number,code,name,original_price_paise,selling_price_paise,currency,
    duration_value,duration_unit,feature_ids,max_properties,max_floors,max_rooms,max_beds,max_tenants,max_staff,additional_benefits,published_at)
  select p_id,v_version,p.code,p.name,p.original_price_paise,p.selling_price_paise,p.currency,p.duration_value,p.duration_unit,p.feature_ids,
    p.max_properties,p.max_floors,p.max_rooms,p.max_beds,p.max_tenants,p.max_staff,p.additional_benefits,now()
  from public.subscription_plans p where p.id=p_id returning id into v_id;
  update public.subscription_plans set current_version_id=v_id where id=p_id;
  return (select to_jsonb(p) from public.subscription_plans p where p.id=p_id);
end $$;

create or replace function public.subscription_plan_lifecycle_v1(p_id uuid,p_action text,p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth
as $$
declare v_revision integer; v_status text; v_published_at timestamptz; v_archived_at timestamptz; v_candidate text; v_counter integer; v_json jsonb;
begin
  if not public._subscription_admin_v1() then raise exception 'Active AAL2 Super Admin required' using errcode='42501'; end if;
  if p_action is null or p_action not in ('DEACTIVATE','ARCHIVE','DELETE','DUPLICATE') then raise exception 'NULL or invalid lifecycle action' using errcode='22023'; end if;
  select revision,status,published_at,archived_at into v_revision,v_status,v_published_at,v_archived_at
    from public.subscription_plans where id=p_id for update;
  if v_revision is null or v_revision<>coalesce(p_expected_revision,-1) then raise exception 'Plan changed. Reload and retry.' using errcode='40001'; end if;
  if p_action='DEACTIVATE' then
    if v_status<>'PUBLISHED' then raise exception 'Only published plans can be deactivated' using errcode='22023'; end if;
    update public.subscription_plans set status='INACTIVE',revision=revision+1,updated_by=auth.uid(),updated_at=now() where id=p_id;
  elsif p_action='ARCHIVE' then
    if v_status='ARCHIVED' then raise exception 'Plan is already archived' using errcode='22023'; end if;
    update public.subscription_plans set status='ARCHIVED',archived_at=coalesce(archived_at,now()),revision=revision+1,updated_by=auth.uid(),updated_at=now() where id=p_id;
  elsif p_action='DELETE' then
    if v_status<>'DRAFT' or v_published_at is not null or v_archived_at is not null
      or exists(select 1 from public.subscription_plan_versions where plan_id=p_id)
      then raise exception 'Permanent deletion requires never-published draft with no historical records' using errcode='22023'; end if;
    delete from public.subscription_plans where id=p_id;
    return jsonb_build_object('deleted',true);
  else
    v_candidate:=left((select code from public.subscription_plans where id=p_id),35)||'_COPY';
    v_counter:=2;
    loop
      begin
        insert into public.subscription_plans(code,name,short_description,detailed_description,display_badge,recommended,display_order,currency,
          original_price_paise,selling_price_paise,duration_value,duration_unit,max_properties,max_floors,max_rooms,max_beds,max_tenants,max_staff,
          feature_ids,additional_benefits,status,created_by,updated_by)
        select v_candidate,left(name,94)||' Copy',short_description,detailed_description,display_badge,recommended,display_order,currency,
          original_price_paise,selling_price_paise,duration_value,duration_unit,max_properties,max_floors,max_rooms,max_beds,max_tenants,max_staff,
          feature_ids,additional_benefits,'DRAFT',auth.uid(),auth.uid()
        from public.subscription_plans where id=p_id returning to_jsonb(subscription_plans.*) into v_json;
        return v_json;
      exception when unique_violation then
        v_candidate:=left((select code from public.subscription_plans where id=p_id),40-char_length('_COPY_'||v_counter))||'_COPY_'||v_counter;
        v_counter:=v_counter+1;
      end;
    end loop;
  end if;
  return (select to_jsonb(p) from public.subscription_plans p where p.id=p_id);
exception when unique_violation then raise exception 'Duplicate plan code already exists; retry duplication' using errcode='23505';
end $$;

revoke all on table public.subscription_plans from public, anon, authenticated;
revoke all on table public.subscription_plan_versions from public, anon, authenticated;
revoke all on function public._subscription_admin_v1() from public, anon, authenticated;
revoke all on function public._subscription_owner_v1() from public, anon, authenticated;
revoke all on function public.subscription_catalog_list_v1() from public, anon;
revoke all on function public.subscription_plan_save_v1(uuid,integer,jsonb) from public, anon;
revoke all on function public.subscription_plan_publish_v1(uuid,integer) from public, anon;
revoke all on function public.subscription_plan_lifecycle_v1(uuid,text,integer) from public, anon;
grant execute on function public.subscription_catalog_list_v1() to authenticated;
grant execute on function public.subscription_plan_save_v1(uuid,integer,jsonb) to authenticated;
grant execute on function public.subscription_plan_publish_v1(uuid,integer) to authenticated;
grant execute on function public.subscription_plan_lifecycle_v1(uuid,text,integer) to authenticated;

commit;
