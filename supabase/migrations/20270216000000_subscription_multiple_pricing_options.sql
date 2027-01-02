begin;

create unique index if not exists subscription_plan_versions_id_plan_unique
  on public.subscription_plan_versions(id,plan_id);

create table if not exists public.subscription_plan_pricing_options (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.subscription_plans(id) on delete cascade,
  option_id text not null,
  display_label text,
  duration_value integer not null,
  duration_unit text not null,
  original_price_paise bigint,
  selling_price_paise bigint not null,
  is_default boolean not null default false,
  is_recommended boolean not null default false,
  display_order integer not null default 0,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subscription_plan_pricing_options_option_unique unique(plan_id,option_id),
  constraint subscription_plan_pricing_options_duration_unique unique(plan_id,duration_value,duration_unit),
  constraint subscription_plan_pricing_options_option_check check(option_id ~ '^[A-Z0-9][A-Z0-9_-]{1,39}$'),
  constraint subscription_plan_pricing_options_label_check check(display_label is null or char_length(display_label)<=80),
  constraint subscription_plan_pricing_options_duration_check check(duration_value>0 and duration_unit in ('DAYS','MONTHS','YEARS')),
  constraint subscription_plan_pricing_options_price_check check(selling_price_paise>=0 and selling_price_paise<=100000000
    and (original_price_paise is null or (original_price_paise>=selling_price_paise and original_price_paise<=100000000))),
  constraint subscription_plan_pricing_options_order_check check(display_order between -100000 and 100000)
);

create table if not exists public.subscription_plan_pricing_option_versions (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null,
  version_id uuid not null,
  option_id text not null,
  display_label text,
  duration_value integer not null,
  duration_unit text not null,
  original_price_paise bigint,
  selling_price_paise bigint not null,
  is_default boolean not null,
  is_recommended boolean not null,
  display_order integer not null,
  enabled boolean not null,
  published_at timestamptz not null default now(),
  constraint subscription_plan_pricing_option_versions_plan_fk foreign key(plan_id) references public.subscription_plans(id) on delete restrict,
  constraint subscription_plan_pricing_option_versions_version_fk foreign key(version_id) references public.subscription_plan_versions(id) on delete restrict,
  constraint subscription_plan_pricing_option_versions_version_plan_fk
    foreign key(version_id,plan_id) references public.subscription_plan_versions(id,plan_id) on delete restrict,
  constraint subscription_plan_pricing_option_versions_option_unique unique(version_id,option_id),
  constraint subscription_plan_pricing_option_versions_duration_unique unique(version_id,duration_value,duration_unit),
  constraint subscription_plan_pricing_option_versions_option_check check(option_id ~ '^[A-Z0-9][A-Z0-9_-]{1,39}$'),
  constraint subscription_plan_pricing_option_versions_price_check check(selling_price_paise>=0 and selling_price_paise<=100000000
    and (original_price_paise is null or (original_price_paise>=selling_price_paise and original_price_paise<=100000000))),
  constraint subscription_plan_pricing_option_versions_duration_check check(duration_value>0 and duration_unit in ('DAYS','MONTHS','YEARS'))
);

insert into public.subscription_plan_pricing_options(
  plan_id,option_id,display_label,duration_value,duration_unit,original_price_paise,selling_price_paise,
  is_default,is_recommended,display_order,enabled)
select p.id,'LEGACY_'||p.duration_value||'_'||p.duration_unit,
  p.duration_value||' '||lower(p.duration_unit),p.duration_value,p.duration_unit,p.original_price_paise,
  p.selling_price_paise,true,false,0,true
from public.subscription_plans p
where not exists(select 1 from public.subscription_plan_pricing_options o where o.plan_id=p.id);

insert into public.subscription_plan_pricing_option_versions(
  plan_id,version_id,option_id,display_label,duration_value,duration_unit,original_price_paise,
  selling_price_paise,is_default,is_recommended,display_order,enabled,published_at)
select v.plan_id,v.id,'LEGACY_'||v.duration_value||'_'||v.duration_unit,
  v.duration_value||' '||lower(v.duration_unit),v.duration_value,v.duration_unit,v.original_price_paise,
  v.selling_price_paise,true,false,0,true,v.published_at
from public.subscription_plan_versions v
where not exists(select 1 from public.subscription_plan_pricing_option_versions s where s.version_id=v.id);

update public.subscription_plans p
set pending_payload=
  case
    when jsonb_typeof(p.pending_payload->'pricing_options')='array' then p.pending_payload
    else jsonb_set(
      coalesce(p.pending_payload,'{}'::jsonb),
      '{pricing_options}',
      jsonb_build_array(jsonb_build_object(
        'option_id','LEGACY_PENDING',
        'display_label',coalesce(p.pending_payload->>'duration_value','')||' '||lower(coalesce(p.pending_payload->>'duration_unit','months')),
        'duration_value',(p.pending_payload->>'duration_value')::integer,
        'duration_unit',coalesce(p.pending_payload->>'duration_unit','MONTHS'),
        'original_price_paise',(p.pending_payload->>'original_price_paise')::bigint,
        'selling_price_paise',(p.pending_payload->>'selling_price_paise')::bigint,
        'is_default',true,'is_recommended',false,'display_order',0,'enabled',true
      )),
      true
    )
  end
where p.pending_payload is not null
  and p.status in ('PUBLISHED','INACTIVE')
  and jsonb_typeof(p.pending_payload->'pricing_options') is distinct from 'array';

alter table public.subscription_plans drop constraint if exists subscription_plans_current_version_fk;
alter table public.subscription_plans
  add constraint subscription_plans_current_version_fk
  foreign key(current_version_id,id) references public.subscription_plan_versions(id,plan_id) on delete restrict;

create or replace function public._subscription_immutable_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog,public
as $$ begin raise exception 'Published subscription versions are immutable' using errcode='55000'; end $$;

drop trigger if exists subscription_plan_versions_immutable on public.subscription_plan_versions;
create trigger subscription_plan_versions_immutable
before update or delete on public.subscription_plan_versions
for each row execute function public._subscription_immutable_v1();

drop trigger if exists subscription_plan_pricing_option_versions_immutable on public.subscription_plan_pricing_option_versions;
create trigger subscription_plan_pricing_option_versions_immutable
before update or delete on public.subscription_plan_pricing_option_versions
for each row execute function public._subscription_immutable_v1();

alter table public.subscription_plan_pricing_options enable row level security;
alter table public.subscription_plan_pricing_option_versions enable row level security;

create or replace function public._subscription_validate_pricing_options_v1(p_options jsonb)
returns void language plpgsql stable security definer set search_path=pg_catalog,public
as $$
declare v_option jsonb; v_option_id text; v_duration_key text; v_seen_ids text[]:=array[]::text[];
  v_seen_durations text[]:=array[]::text[]; v_enabled integer:=0; v_defaults integer:=0; v_recommended integer:=0;
begin
  if jsonb_typeof(p_options) is distinct from 'array' then
    raise exception 'Pricing options must be a JSON array' using errcode='22023';
  end if;
  if jsonb_array_length(p_options)<1 or jsonb_array_length(p_options)>20 then
    raise exception 'At least one and at most twenty pricing options required' using errcode='22023';
  end if;
  for v_option in select value from jsonb_array_elements(p_options) loop
    if jsonb_typeof(v_option) is distinct from 'object'
      or jsonb_typeof(v_option->'option_id') is distinct from 'string'
      or jsonb_typeof(v_option->'duration_value') is distinct from 'number'
      or jsonb_typeof(v_option->'duration_unit') is distinct from 'string'
      or jsonb_typeof(v_option->'selling_price_paise') is distinct from 'number'
      or jsonb_typeof(v_option->'enabled') is distinct from 'boolean'
      or jsonb_typeof(v_option->'is_default') is distinct from 'boolean'
      or jsonb_typeof(v_option->'is_recommended') is distinct from 'boolean'
      or jsonb_typeof(v_option->'display_order') is distinct from 'number'
      or (jsonb_typeof(v_option->'original_price_paise') not in ('null','number'))
      or (jsonb_typeof(v_option->'display_label') not in ('null','string'))
      then raise exception 'Invalid pricing option JSON types' using errcode='22023'; end if;
    v_option_id:=upper(btrim(v_option->>'option_id'));
    if v_option_id !~ '^[A-Z0-9][A-Z0-9_-]{1,39}$'
      or (v_option->>'duration_value')::numeric<>trunc((v_option->>'duration_value')::numeric)
      or (v_option->>'duration_value')::integer<=0
      or (v_option->>'selling_price_paise')::numeric<>trunc((v_option->>'selling_price_paise')::numeric)
      or (v_option->>'selling_price_paise')::bigint<0
      or (v_option->>'selling_price_paise')::bigint>100000000
      or (v_option->>'display_order')::numeric<>trunc((v_option->>'display_order')::numeric)
      or (v_option->>'display_order')::integer not between -100000 and 100000
      or char_length(coalesce(v_option->>'display_label',''))>80
      then raise exception 'Invalid pricing option values' using errcode='22023'; end if;
    if v_option->>'duration_unit'='DAYS' then
      v_duration_key:='DAYS:'||(v_option->>'duration_value')::integer;
      if (v_option->>'duration_value')::integer>3650 then raise exception 'Invalid day duration' using errcode='22023'; end if;
    elsif v_option->>'duration_unit'='MONTHS' then
      v_duration_key:='MONTHS:'||(v_option->>'duration_value')::integer;
      if (v_option->>'duration_value')::integer>120 then raise exception 'Invalid month duration' using errcode='22023'; end if;
    elsif v_option->>'duration_unit'='YEARS' then
      v_duration_key:='MONTHS:'||((v_option->>'duration_value')::integer*12);
      if (v_option->>'duration_value')::integer>10 then raise exception 'Invalid year duration' using errcode='22023'; end if;
    else raise exception 'Unsupported duration unit' using errcode='22023'; end if;
    if jsonb_typeof(v_option->'original_price_paise')='number'
      and ((v_option->>'original_price_paise')::numeric<>trunc((v_option->>'original_price_paise')::numeric)
        or (v_option->>'original_price_paise')::bigint<(v_option->>'selling_price_paise')::bigint
        or (v_option->>'original_price_paise')::bigint>100000000)
      then raise exception 'Invalid original price' using errcode='22023'; end if;
    if v_option_id=any(v_seen_ids) or v_duration_key=any(v_seen_durations) then
      raise exception 'Duplicate option identifier or equivalent duration' using errcode='22023';
    end if;
    v_seen_ids:=array_append(v_seen_ids,v_option_id); v_seen_durations:=array_append(v_seen_durations,v_duration_key);
    if (v_option->>'enabled')::boolean then
      v_enabled:=v_enabled+1;
      if (v_option->>'is_default')::boolean then v_defaults:=v_defaults+1; end if;
      if (v_option->>'is_recommended')::boolean then v_recommended:=v_recommended+1; end if;
    elsif (v_option->>'is_default')::boolean then raise exception 'Disabled option cannot be default' using errcode='22023'; end if;
  end loop;
  if v_enabled<1 or v_defaults<>1 or v_recommended>1 then
    raise exception 'Exactly one enabled default and at most one recommended option required' using errcode='22023';
  end if;
end $$;

create or replace function public._subscription_sync_legacy_pricing_v1(p_plan_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public
as $$ begin
  update public.subscription_plans p
  set original_price_paise=o.original_price_paise,
    selling_price_paise=o.selling_price_paise,
    duration_value=o.duration_value,
    duration_unit=o.duration_unit
  from public.subscription_plan_pricing_options o
  where o.plan_id=p.id and p.id=p_plan_id and o.is_default=true and o.enabled=true;
  if not found then raise exception 'Default pricing option not found' using errcode='22023'; end if;
end $$;

create or replace function public.subscription_catalog_list_v1()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,auth
as $$
begin
  if public._subscription_admin_v1() then
    return (select coalesce(jsonb_agg(
      to_jsonb(p)||jsonb_build_object('pricing_options',
        case
          when p.status in ('PUBLISHED','INACTIVE') and p.pending_payload is not null
            then coalesce(p.pending_payload->'pricing_options','[]'::jsonb)
          else (select coalesce(jsonb_agg(to_jsonb(o) order by o.display_order,o.option_id),'[]'::jsonb)
            from public.subscription_plan_pricing_options o where o.plan_id=p.id)
        end) order by p.display_order,p.name),'[]'::jsonb)
      from public.subscription_plans p);
  elsif public._subscription_owner_v1() then
    return (select coalesce(jsonb_agg(jsonb_build_object(
      'id',p.id,'current_version_id',p.current_version_id,'code',p.code,'name',p.name,
      'short_description',p.short_description,'detailed_description',p.detailed_description,
      'display_badge',p.display_badge,'recommended',p.recommended,'display_order',p.display_order,
      'currency',p.currency,'feature_ids',p.feature_ids,'additional_benefits',p.additional_benefits,
      'max_properties',p.max_properties,'max_floors',p.max_floors,'max_rooms',p.max_rooms,
      'max_beds',p.max_beds,'max_tenants',p.max_tenants,'max_staff',p.max_staff,'status',p.status,
      'pricing_options',
        (select coalesce(jsonb_agg(jsonb_build_object(
          'id',s.id,'option_id',s.option_id,'display_label',s.display_label,'duration_value',s.duration_value,
          'duration_unit',s.duration_unit,'original_price_paise',s.original_price_paise,
          'selling_price_paise',s.selling_price_paise,'is_default',s.is_default,
          'is_recommended',s.is_recommended,'display_order',s.display_order,'enabled',s.enabled)
          order by s.display_order,s.option_id),'[]'::jsonb)
         from public.subscription_plan_pricing_option_versions s
         where s.version_id=p.current_version_id and s.enabled=true))
      order by p.display_order,p.name),'[]'::jsonb)
      from public.subscription_plans p
      where p.status='PUBLISHED' and p.current_version_id is not null);
  end if;
  raise exception 'Active Super Admin or PG Owner required' using errcode='42501';
end $$;

create or replace function public.subscription_plan_save_v1(p_id uuid,p_expected_revision integer,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth
as $$
declare v_id uuid; v_revision integer; v_code text; v_name text; v_status text;
  v_option jsonb; v_option_id text; v_duration_key text; v_seen_ids text[]:=array[]::text[];
  v_seen_durations text[]:=array[]::text[]; v_enabled integer:=0; v_defaults integer:=0; v_recommended integer:=0;
  v_payload jsonb; v_feature_ids text[]; v_benefits text[];
begin
  if not public._subscription_admin_v1() then raise exception 'Active AAL2 Super Admin required' using errcode='42501'; end if;
  if p_payload is null or jsonb_typeof(p_payload)<>'object' then raise exception 'Invalid plan payload' using errcode='22023'; end if;
  if jsonb_typeof(p_payload->'feature_ids') is distinct from 'array'
    or jsonb_typeof(p_payload->'additional_benefits') is distinct from 'array'
    then raise exception 'Missing required feature or benefit arrays' using errcode='22023'; end if;
  if jsonb_array_length(p_payload->'feature_ids')>29 or jsonb_array_length(p_payload->'additional_benefits')>20
    or exists(select 1 from jsonb_array_elements(case when jsonb_typeof(p_payload->'feature_ids')='array' then p_payload->'feature_ids' else '[]'::jsonb end) x where jsonb_typeof(x)<>'string')
    or exists(select 1 from jsonb_array_elements(case when jsonb_typeof(p_payload->'additional_benefits')='array' then p_payload->'additional_benefits' else '[]'::jsonb end) x where jsonb_typeof(x)<>'string')
    then raise exception 'Invalid feature or benefit arrays' using errcode='22023'; end if;
  v_feature_ids:=array(select jsonb_array_elements_text(p_payload->'feature_ids'));
  v_benefits:=array(select jsonb_array_elements_text(p_payload->'additional_benefits'));
  if exists(select 1 from unnest(v_feature_ids) f where f not in (
    'add-pg','my-properties','floors-beds','rooms-beds','qr-onboarding','all-tenants','joining-requests','transfer-tenant',
    'checkouts','tenant-documents','rent-collection','payment-history','security-deposits','business-expenses','maintenance',
    'scheduled-tasks','pg-rules','complaints','food-menu','notices','parcels','visitor-management','staff-management',
    'tracking-center','reports-analytics','reviews-ratings','location-requests','startup-events','pg-finder-local'))
    or exists(select 1 from unnest(v_feature_ids) f group by f having count(*)>1)
    or exists(select 1 from unnest(v_benefits) b where b is null or char_length(b)<1 or char_length(b)>200)
    then raise exception 'Unknown, duplicate or invalid feature/benefit' using errcode='22023'; end if;
  if jsonb_typeof(p_payload->'pricing_options') is distinct from 'array'
    then raise exception 'Missing required pricing_options array' using errcode='22023'; end if;
  if jsonb_array_length(p_payload->'pricing_options')<1 or jsonb_array_length(p_payload->'pricing_options')>20
    then raise exception 'At least one and at most twenty pricing options required' using errcode='22023'; end if;
  perform public._subscription_validate_pricing_options_v1(p_payload->'pricing_options');
  for v_option in select value from jsonb_array_elements(p_payload->'pricing_options') loop
    if jsonb_typeof(v_option)<>'object' then raise exception 'Invalid pricing option' using errcode='22023'; end if;
    v_option_id:=upper(btrim(coalesce(v_option->>'option_id','')));
    v_duration_key:=case when v_option->>'duration_unit'='YEARS' then 'MONTHS:'||((v_option->>'duration_value')::integer*12)
      when v_option->>'duration_unit'='MONTHS' then 'MONTHS:'||(v_option->>'duration_value')::integer
      else 'DAYS:'||coalesce(v_option->>'duration_value','') end;
    if v_option_id !~ '^[A-Z0-9][A-Z0-9_-]{1,39}$'
      or char_length(coalesce(v_option->>'display_label',''))>80
      or coalesce((v_option->>'duration_value')::integer,0)<=0
      or coalesce(v_option->>'duration_unit','') not in ('DAYS','MONTHS','YEARS')
      or (v_option->>'duration_unit'='DAYS' and (v_option->>'duration_value')::integer>3650)
      or (v_option->>'duration_unit'='MONTHS' and (v_option->>'duration_value')::integer>120)
      or (v_option->>'duration_unit'='YEARS' and (v_option->>'duration_value')::integer>10)
      or coalesce((v_option->>'selling_price_paise')::bigint,-1)<0
      or coalesce((v_option->>'selling_price_paise')::bigint,0)>100000000
      or (v_option->>'original_price_paise' is not null and ((v_option->>'original_price_paise')::bigint<(v_option->>'selling_price_paise')::bigint or (v_option->>'original_price_paise')::bigint>100000000))
      or v_option->>'enabled' is null or v_option->>'is_default' is null or v_option->>'is_recommended' is null
      or coalesce((v_option->>'display_order')::integer,-100001) not between -100000 and 100000
      or v_option_id=any(v_seen_ids) or v_duration_key=any(v_seen_durations)
      then raise exception 'Invalid, duplicate or equivalent pricing option' using errcode='22023'; end if;
    v_seen_ids:=array_append(v_seen_ids,v_option_id); v_seen_durations:=array_append(v_seen_durations,v_duration_key);
    if (v_option->>'enabled')::boolean then
      v_enabled:=v_enabled+1;
      if (v_option->>'is_default')::boolean then v_defaults:=v_defaults+1; end if;
      if (v_option->>'is_recommended')::boolean then v_recommended:=v_recommended+1; end if;
    elsif (v_option->>'is_default')::boolean then raise exception 'Disabled option cannot be default' using errcode='22023'; end if;
  end loop;
  if v_enabled<1 or v_defaults<>1 or v_recommended>1 then raise exception 'Exactly one enabled default and at most one recommended option required' using errcode='22023'; end if;
  v_code:=upper(btrim(coalesce(p_payload->>'code','')));
  v_name:=btrim(coalesce(p_payload->>'name',''));
  if v_code !~ '^[A-Z0-9][A-Z0-9_-]{1,39}$' or char_length(v_name) not between 2 and 100
    or char_length(coalesce(p_payload->>'short_description',''))>300
    or char_length(coalesce(p_payload->>'detailed_description',''))>3000
    or char_length(coalesce(p_payload->>'display_badge',''))>40
    or coalesce((p_payload->>'display_order')::integer,0) not between -100000 and 100000
    or coalesce(p_payload->>'currency','INR')<>'INR'
    or (p_payload->>'max_properties' is not null and ((p_payload->>'max_properties')::integer<0 or (p_payload->>'max_properties')::integer>1000000))
    or (p_payload->>'max_floors' is not null and ((p_payload->>'max_floors')::integer<0 or (p_payload->>'max_floors')::integer>1000000))
    or (p_payload->>'max_rooms' is not null and ((p_payload->>'max_rooms')::integer<0 or (p_payload->>'max_rooms')::integer>1000000))
    or (p_payload->>'max_beds' is not null and ((p_payload->>'max_beds')::integer<0 or (p_payload->>'max_beds')::integer>1000000))
    or (p_payload->>'max_tenants' is not null and ((p_payload->>'max_tenants')::integer<0 or (p_payload->>'max_tenants')::integer>1000000))
    or (p_payload->>'max_staff' is not null and ((p_payload->>'max_staff')::integer<0 or (p_payload->>'max_staff')::integer>1000000))
    then raise exception 'Invalid plan identity or configuration' using errcode='22023'; end if;
  v_payload:=jsonb_build_object(
    'code',v_code,'name',v_name,'short_description',coalesce(p_payload->>'short_description',''),
    'detailed_description',coalesce(p_payload->>'detailed_description',''),
    'display_badge',nullif(btrim(coalesce(p_payload->>'display_badge','')),''),
    'recommended',coalesce((p_payload->>'recommended')::boolean,false),
    'display_order',coalesce((p_payload->>'display_order')::integer,0),'currency','INR',
    'max_properties',(p_payload->>'max_properties')::integer,'max_floors',(p_payload->>'max_floors')::integer,
    'max_rooms',(p_payload->>'max_rooms')::integer,'max_beds',(p_payload->>'max_beds')::integer,
    'max_tenants',(p_payload->>'max_tenants')::integer,'max_staff',(p_payload->>'max_staff')::integer,
    'feature_ids',to_jsonb(v_feature_ids),'additional_benefits',to_jsonb(v_benefits),
    'pricing_options',p_payload->'pricing_options');
  if p_id is null then
    if p_payload->>'status' is not null and p_payload->>'status'<> 'DRAFT' then raise exception 'New plans must start as DRAFT' using errcode='22023'; end if;
    insert into public.subscription_plans(code,name,short_description,detailed_description,display_badge,recommended,display_order,currency,
      original_price_paise,selling_price_paise,duration_value,duration_unit,max_properties,max_floors,max_rooms,max_beds,max_tenants,max_staff,
      feature_ids,additional_benefits,status,created_by,updated_by)
    values(v_code,v_name,v_payload->>'short_description',v_payload->>'detailed_description',v_payload->>'display_badge',
      (v_payload->>'recommended')::boolean,(v_payload->>'display_order')::integer,'INR',0,0,1,'MONTHS',
      (v_payload->>'max_properties')::integer,(v_payload->>'max_floors')::integer,(v_payload->>'max_rooms')::integer,
      (v_payload->>'max_beds')::integer,(v_payload->>'max_tenants')::integer,(v_payload->>'max_staff')::integer,
      v_feature_ids,v_benefits,'DRAFT',auth.uid(),auth.uid())
    returning id,revision into v_id,v_revision;
    insert into public.subscription_plan_pricing_options(plan_id,option_id,display_label,duration_value,duration_unit,
      original_price_paise,selling_price_paise,is_default,is_recommended,display_order,enabled)
    select v_id,upper(btrim(x.option_id)),nullif(btrim(x.display_label),''),x.duration_value,x.duration_unit,
      x.original_price_paise,x.selling_price_paise,x.is_default,x.is_recommended,x.display_order,x.enabled
    from jsonb_to_recordset(p_payload->'pricing_options') as x(option_id text,display_label text,duration_value integer,duration_unit text,
      original_price_paise bigint,selling_price_paise bigint,is_default boolean,is_recommended boolean,display_order integer,enabled boolean);
    perform public._subscription_sync_legacy_pricing_v1(v_id);
  else
    select revision,status into v_revision,v_status from public.subscription_plans where id=p_id for update;
    if v_revision is null or v_revision<>coalesce(p_expected_revision,-1) then raise exception 'Plan changed. Reload and retry.' using errcode='40001'; end if;
    if v_status='ARCHIVED' then raise exception 'Archived plans cannot be restored or edited' using errcode='22023'; end if;
    if p_payload->>'status' is not null and p_payload->>'status'<>v_status then raise exception 'Lifecycle status cannot be changed through save' using errcode='22023'; end if;
    if v_status in ('PUBLISHED','INACTIVE') then
      if v_code<> (select code from public.subscription_plans where id=p_id) then raise exception 'Published plan code is immutable' using errcode='22023'; end if;
      if exists(select 1 from jsonb_array_elements(p_payload->'pricing_options') x
        where x->>'id' is not null and (
          case when x->>'id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
            then (select option_id from public.subscription_plan_pricing_options
              where id=(x->>'id')::uuid and plan_id=p_id)
            else null end
        ) is distinct from upper(btrim(x->>'option_id')))
        or exists(select 1 from jsonb_array_elements(p_payload->'pricing_options') x
          where x->>'id' is null and exists(select 1 from public.subscription_plan_pricing_options
            where plan_id=p_id and option_id=upper(btrim(x->>'option_id'))))
        then raise exception 'Published pricing option identifiers are immutable' using errcode='22023'; end if;
      update public.subscription_plans set pending_payload=v_payload,revision=revision+1,updated_by=auth.uid(),updated_at=now()
        where id=p_id returning id,revision into v_id,v_revision;
    else
      update public.subscription_plans set code=v_code,name=v_name,short_description=v_payload->>'short_description',
        detailed_description=v_payload->>'detailed_description',display_badge=v_payload->>'display_badge',
        recommended=(v_payload->>'recommended')::boolean,display_order=(v_payload->>'display_order')::integer,
        max_properties=(v_payload->>'max_properties')::integer,max_floors=(v_payload->>'max_floors')::integer,
        max_rooms=(v_payload->>'max_rooms')::integer,max_beds=(v_payload->>'max_beds')::integer,
        max_tenants=(v_payload->>'max_tenants')::integer,max_staff=(v_payload->>'max_staff')::integer,
        feature_ids=v_feature_ids,additional_benefits=v_benefits,
        revision=revision+1,updated_by=auth.uid(),updated_at=now() where id=p_id returning id,revision into v_id,v_revision;
      delete from public.subscription_plan_pricing_options where plan_id=p_id;
      insert into public.subscription_plan_pricing_options(plan_id,option_id,display_label,duration_value,duration_unit,
        original_price_paise,selling_price_paise,is_default,is_recommended,display_order,enabled)
      select p_id,upper(btrim(x.option_id)),nullif(btrim(x.display_label),''),x.duration_value,x.duration_unit,
        x.original_price_paise,x.selling_price_paise,x.is_default,x.is_recommended,x.display_order,x.enabled
      from jsonb_to_recordset(p_payload->'pricing_options') as x(option_id text,display_label text,duration_value integer,duration_unit text,
        original_price_paise bigint,selling_price_paise bigint,is_default boolean,is_recommended boolean,display_order integer,enabled boolean);
      perform public._subscription_sync_legacy_pricing_v1(v_id);
    end if;
  end if;
  return (select to_jsonb(p) from public.subscription_plans p where p.id=v_id);
exception when unique_violation then raise exception 'Plan code or pricing option already exists' using errcode='23505';
end $$;

create or replace function public.subscription_plan_publish_v1(p_id uuid,p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth
as $$
declare v_revision integer; v_status text; v_pending jsonb; v_current uuid; v_version integer; v_version_id uuid;
  v_option jsonb;
begin
  if not public._subscription_admin_v1() then raise exception 'Active AAL2 Super Admin required' using errcode='42501'; end if;
  select revision,status,pending_payload,current_version_id into v_revision,v_status,v_pending,v_current
    from public.subscription_plans where id=p_id for update;
  if v_revision is null or v_revision<>coalesce(p_expected_revision,-1) then raise exception 'Plan changed. Reload and retry.' using errcode='40001'; end if;
  if v_status='ARCHIVED' then raise exception 'Archived plans cannot be republished' using errcode='22023'; end if;
  if v_status='PUBLISHED' and v_pending is null then raise exception 'No pending commercial changes to publish' using errcode='22023'; end if;
  if v_pending is not null then
    perform public._subscription_validate_pricing_options_v1(v_pending->'pricing_options');
  else
    perform public._subscription_validate_pricing_options_v1(
      (select coalesce(jsonb_agg(to_jsonb(o)),'[]'::jsonb)
       from public.subscription_plan_pricing_options o where o.plan_id=p_id));
  end if;
  if v_status='INACTIVE' and v_pending is null then
    update public.subscription_plans set status='PUBLISHED',published_at=coalesce(published_at,now()),revision=revision+1,
      updated_by=auth.uid(),updated_at=now() where id=p_id;
    return (select to_jsonb(p) from public.subscription_plans p where p.id=p_id);
  end if;
  if v_pending is not null then
    update public.subscription_plans set name=v_pending->>'name',short_description=v_pending->>'short_description',
      detailed_description=v_pending->>'detailed_description',display_badge=v_pending->>'display_badge',
      recommended=(v_pending->>'recommended')::boolean,display_order=(v_pending->>'display_order')::integer,
      max_properties=(v_pending->>'max_properties')::integer,max_floors=(v_pending->>'max_floors')::integer,
      max_rooms=(v_pending->>'max_rooms')::integer,max_beds=(v_pending->>'max_beds')::integer,
      max_tenants=(v_pending->>'max_tenants')::integer,max_staff=(v_pending->>'max_staff')::integer,
      feature_ids=array(select jsonb_array_elements_text(v_pending->'feature_ids')),
      additional_benefits=array(select jsonb_array_elements_text(v_pending->'additional_benefits')),
      pending_payload=null,status='PUBLISHED',published_at=coalesce(published_at,now()),revision=revision+1,
      updated_by=auth.uid(),updated_at=now() where id=p_id;
    delete from public.subscription_plan_pricing_options where plan_id=p_id;
    insert into public.subscription_plan_pricing_options(plan_id,option_id,display_label,duration_value,duration_unit,
      original_price_paise,selling_price_paise,is_default,is_recommended,display_order,enabled)
    select p_id,upper(btrim(x.option_id)),nullif(btrim(x.display_label),''),x.duration_value,x.duration_unit,
      x.original_price_paise,x.selling_price_paise,x.is_default,x.is_recommended,x.display_order,x.enabled
    from jsonb_to_recordset(v_pending->'pricing_options') as x(option_id text,display_label text,duration_value integer,duration_unit text,
      original_price_paise bigint,selling_price_paise bigint,is_default boolean,is_recommended boolean,display_order integer,enabled boolean);
    perform public._subscription_sync_legacy_pricing_v1(p_id);
  else
    update public.subscription_plans set status='PUBLISHED',published_at=coalesce(published_at,now()),revision=revision+1,
      updated_by=auth.uid(),updated_at=now() where id=p_id;
  end if;
  select coalesce(max(version_number),0)+1 into v_version from public.subscription_plan_versions where plan_id=p_id;
  insert into public.subscription_plan_versions(plan_id,version_number,code,name,original_price_paise,selling_price_paise,currency,
    duration_value,duration_unit,feature_ids,max_properties,max_floors,max_rooms,max_beds,max_tenants,max_staff,additional_benefits,published_at)
  select p_id,v_version,p.code,p.name,p.original_price_paise,p.selling_price_paise,p.currency,p.duration_value,p.duration_unit,p.feature_ids,
    p.max_properties,p.max_floors,p.max_rooms,p.max_beds,p.max_tenants,p.max_staff,p.additional_benefits,now()
  from public.subscription_plans p where p.id=p_id returning id into v_version_id;
  insert into public.subscription_plan_pricing_option_versions(
    plan_id,version_id,option_id,display_label,duration_value,duration_unit,original_price_paise,selling_price_paise,
    is_default,is_recommended,display_order,enabled,published_at)
  select p_id,v_version_id,o.option_id,o.display_label,o.duration_value,o.duration_unit,o.original_price_paise,o.selling_price_paise,
    o.is_default,o.is_recommended,o.display_order,o.enabled,now()
  from public.subscription_plan_pricing_options o where o.plan_id=p_id;
  update public.subscription_plans set current_version_id=v_version_id where id=p_id;
  return (select to_jsonb(p) from public.subscription_plans p where p.id=p_id);
end $$;

create or replace function public.subscription_plan_lifecycle_v1(p_id uuid,p_action text,p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth
as $$
declare v_revision integer; v_status text; v_published_at timestamptz; v_archived_at timestamptz;
  v_candidate text; v_counter integer; v_json jsonb;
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
      or exists(select 1 from public.subscription_plan_pricing_option_versions where plan_id=p_id)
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
        insert into public.subscription_plan_pricing_options(plan_id,option_id,display_label,duration_value,duration_unit,
          original_price_paise,selling_price_paise,is_default,is_recommended,display_order,enabled)
        select (v_json->>'id')::uuid,o.option_id,o.display_label,o.duration_value,o.duration_unit,o.original_price_paise,
          o.selling_price_paise,o.is_default,o.is_recommended,o.display_order,o.enabled
        from public.subscription_plan_pricing_options o where o.plan_id=p_id;
        perform public._subscription_sync_legacy_pricing_v1((v_json->>'id')::uuid);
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

revoke all on table public.subscription_plan_pricing_options from public, anon, authenticated;
revoke all on table public.subscription_plan_pricing_option_versions from public, anon, authenticated;
revoke all on function public._subscription_immutable_v1() from public, anon, authenticated;
revoke all on function public._subscription_validate_pricing_options_v1(jsonb) from public, anon, authenticated;
revoke all on function public._subscription_sync_legacy_pricing_v1(uuid) from public, anon, authenticated;

notify pgrst,'reload schema';
commit;
