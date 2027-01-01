begin;
-- Source-only migration. Reconcile hosted history before manually applying.
-- No rent payment is evidence of a deposit. Legacy balances require reconciliation.
create table public.tenant_security_deposits (
 stay_id uuid primary key, property_id uuid not null,
 agreed numeric check(agreed is null or (agreed>=0 and agreed=round(agreed,2) and agreed<10000000000)),
 reconciliation_required boolean not null default false,
 reconciliation_note text, reconciled_by uuid, reconciled_at timestamptz,
 created_at timestamptz not null default now(),
 unique(stay_id,property_id),
 foreign key(stay_id,property_id) references public.tenant_stays(id,property_id) on delete restrict
);
create index security_deposits_property on public.tenant_security_deposits(property_id,stay_id);
create table public.tenant_security_deposit_media (
 id uuid primary key default gen_random_uuid(), stay_id uuid not null, property_id uuid not null,
 request_key uuid not null, created_by uuid not null, filename text not null check(length(filename) between 1 and 120),
 mime text not null check(mime in ('image/jpeg','image/png','image/webp')),
 bytes integer not null check(bytes between 1 and 5242880), sha256 text not null check(sha256 ~ '^[0-9a-f]{64}$'),
 bucket text not null check(bucket='pgbuddy-payment-private'), upload_key text not null unique, object_key text not null unique,
 status text not null default 'PENDING' check(status in ('PENDING','FINALIZING','VERIFIED','DELETING','DELETED')),
 expires_at timestamptz not null default now()+interval '10 minutes',
 lease_token uuid, lease_until timestamptz, verified_at timestamptz, staging_deleted_at timestamptz, created_at timestamptz not null default now(),
 unique(created_by,request_key), unique(id,stay_id,property_id),
 foreign key(stay_id,property_id) references public.tenant_security_deposits(stay_id,property_id) on delete restrict
);
create index security_deposit_media_cleanup on public.tenant_security_deposit_media(status,expires_at);
create table public.tenant_security_deposit_transactions (
 id uuid primary key default gen_random_uuid(), stay_id uuid not null, property_id uuid not null,
 kind text not null check(kind in ('COLLECTION','REFUND')),
 amount numeric not null check(amount>0 and amount=round(amount,2) and amount<10000000000),
 payment_method text not null check(payment_method in ('CASH','UPI','BANK_TRANSFER','CARD','OTHER')),
 payment_date date not null, reference text check(length(reference)<=200), notes text check(length(notes)<=2000),
 media_id uuid unique, recorded_by uuid not null, request_key uuid not null, payload jsonb not null,
 receipt_number bigint generated always as identity unique, created_at timestamptz not null default now(),
 unique(recorded_by,request_key),
 foreign key(stay_id,property_id) references public.tenant_security_deposits(stay_id,property_id) on delete restrict,
 foreign key(media_id,stay_id,property_id) references public.tenant_security_deposit_media(id,stay_id,property_id) on delete restrict
);
create index security_deposit_transactions_stay on public.tenant_security_deposit_transactions(stay_id,kind,payment_date desc,id);
create index security_deposit_transactions_property on public.tenant_security_deposit_transactions(property_id,payment_date desc,id);
create table public.tenant_security_deposit_settlements (
 stay_id uuid primary key, property_id uuid not null, id uuid not null unique default gen_random_uuid(),
 collected numeric not null check(collected>=0 and collected=round(collected,2)),
 deduction numeric not null check(deduction>=0 and deduction<=collected and deduction=round(deduction,2)),
 deductions jsonb not null check(jsonb_typeof(deductions)='array'),
 refundable numeric generated always as (collected-deduction) stored,
 checkout_date date not null, refund_period_days integer check(refund_period_days between 0 and 365),
 refund_deadline date, approved_by uuid not null, approved_at timestamptz not null default now(),
 request_key uuid not null, payload jsonb not null, unique(approved_by,request_key),
 foreign key(stay_id,property_id) references public.tenant_security_deposits(stay_id,property_id) on delete restrict
);
create index security_deposit_settlements_property on public.tenant_security_deposit_settlements(property_id,approved_at desc);
create or replace function public._security_deposit_property_retention_blocker(p_property_id uuid) returns text
 language plpgsql security definer set search_path=pg_catalog,public as $$
declare unresolved text;
begin
 select case
  when exists(select 1 from public.tenant_security_deposit_transactions t where t.property_id=p_property_id)
   then 'Property deletion is blocked because security deposit financial transactions are retained.'
  when exists(select 1 from public.tenant_security_deposit_settlements s where s.property_id=p_property_id)
   then 'Property deletion is blocked because security deposit settlements are retained.'
  when exists(select 1 from public.tenant_security_deposits d where d.property_id=p_property_id and (d.reconciliation_required or d.agreed is null))
   then 'Property deletion is blocked because unresolved security deposit balances require reconciliation.'
  when exists(select 1 from public.tenant_security_deposit_media m where m.property_id=p_property_id and m.status<> 'DELETED')
   then 'Property deletion is blocked because security deposit proof cleanup is pending.'
  else null end into unresolved;
 return unresolved;
end $$;
revoke all on function public._security_deposit_property_retention_blocker(uuid) from public,anon,authenticated;
create or replace function public._property_permanent_delete_blocker(p_property_id uuid)
returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_reference record; v_has_records boolean;
begin
 if exists(select 1 from public.property_beds where property_id=p_property_id and status in ('OCCUPIED','RESERVED') and archived_at is null) then
  return 'Occupied or reserved inventory blocks permanent deletion.';
 end if;
 if exists (select 1 from public.properties child join public.property_revisions parent
     on parent.id in (child.approved_revision_id,child.pending_revision_id,child.draft_revision_id)
     where parent.property_id=p_property_id and child.id<>p_property_id)
  or exists(select 1 from public.property_photos child join public.property_photos parent on parent.id=child.replaces_photo_id
     where parent.property_id=p_property_id and child.property_id<>p_property_id)
  or exists(select 1 from public.property_photos child join public.property_revisions parent on parent.id=child.revision_id
     where parent.property_id=p_property_id and child.property_id<>p_property_id)
  or exists(select 1 from public.property_revisions child join public.property_revisions parent on parent.id=child.base_revision_id
     where parent.property_id=p_property_id and child.property_id<>p_property_id)
  or exists(select 1 from public.property_revision_photos rp join public.property_photos ph on ph.id=rp.photo_id
     join public.property_revisions r on r.id=rp.revision_id
     where ph.property_id=p_property_id and r.property_id<>p_property_id) then
  return 'Cross-property media or revision dependencies require review before permanent deletion.';
 end if;
 select child_ns.nspname as schema_name,child.relname as table_name into v_reference
 from pg_constraint fk
 join pg_class parent on parent.oid=fk.confrelid join pg_namespace parent_ns on parent_ns.oid=parent.relnamespace
 join pg_class child on child.oid=fk.conrelid join pg_namespace child_ns on child_ns.oid=child.relnamespace
 where fk.contype='f' and parent_ns.nspname='public' and parent.relname=any(array[
  'property_rent_settings','property_floors','property_sharing_types','property_rooms','property_beds',
  'property_admin_deletion_jobs','property_locations','property_photos','property_amenities','property_food_settings',
  'property_verification_requests','property_status_history','property_food_menus','property_rules','property_nearby_facilities',
  'property_amenity_settings','property_service_timings','property_custom_rules','property_revisions',
  'property_revision_photos','property_revision_publications'])
  and not (child_ns.nspname='public' and child.relname=any(array[
   'property_rent_settings','property_floors','property_sharing_types','property_rooms','property_beds',
   'property_admin_deletion_jobs','property_locations','property_photos','property_amenities','property_food_settings',
   'property_verification_requests','property_status_history','property_food_menus','property_rules','property_nearby_facilities',
   'property_amenity_settings','property_service_timings','property_custom_rules','property_revisions',
   'property_revision_photos','property_revision_publications']))
  and not (fk.conrelid='public.properties'::regclass and fk.confrelid='public.property_revisions'::regclass
   and cardinality(fk.conkey)=1 and cardinality(fk.confkey)=1
   and exists(select 1 from pg_attribute a where a.attrelid=fk.conrelid and a.attnum=fk.conkey[1]
    and a.attname in ('approved_revision_id','pending_revision_id','draft_revision_id'))
   and exists(select 1 from pg_attribute a where a.attrelid=fk.confrelid and a.attnum=fk.confkey[1] and a.attname='id'))
 limit 1;
 if found then return format('Protected dependency %I.%I references property history/media; deletion requires dependency review.',v_reference.schema_name,v_reference.table_name); end if;
 for v_reference in
  select distinct dependency.schema_name,dependency.table_name,dependency.column_name
  from (
   select child_ns.nspname schema_name,child.relname table_name,child_column.attname column_name
   from pg_constraint fk join pg_class child on child.oid=fk.conrelid join pg_namespace child_ns on child_ns.oid=child.relnamespace
   join pg_attribute child_column on child_column.attrelid=child.oid and child_column.attnum=fk.conkey[1]
   where fk.contype='f' and fk.confrelid='public.properties'::regclass and cardinality(fk.conkey)=1 and child_ns.nspname='public'
   union
   select table_ns.nspname,table_class.relname,table_column.attname
   from pg_class table_class join pg_namespace table_ns on table_ns.oid=table_class.relnamespace
   join pg_attribute table_column on table_column.attrelid=table_class.oid
   where table_ns.nspname='public' and table_class.relkind in ('r','p') and table_column.attnum>0
    and not table_column.attisdropped and table_column.attname='property_id' and table_column.atttypid='uuid'::regtype
  ) dependency
  where dependency.table_name not in (
   'property_admin_deletion_jobs','property_locations','property_photos','property_amenities','property_food_settings',
   'property_verification_requests','property_status_history','property_food_menus','property_rules','property_nearby_facilities',
   'property_amenity_settings','property_service_timings','property_custom_rules','property_revisions',
   'property_rent_settings','property_floors','property_sharing_types','property_rooms','property_beds',
   'tenant_security_deposits',
   'tenant_security_deposit_media','tenant_security_deposit_transactions','tenant_security_deposit_settlements'
  )
 loop
  execute format('select exists(select 1 from %I.%I where %I=$1)',v_reference.schema_name,v_reference.table_name,v_reference.column_name)
   into v_has_records using p_property_id;
  if v_has_records then return format('Dependent records exist in %I.%I; permanent deletion is blocked.',v_reference.schema_name,v_reference.table_name); end if;
 end loop;
 return public._security_deposit_property_retention_blocker(p_property_id);
end $$;
revoke all on function public._property_permanent_delete_blocker(uuid) from public,anon,authenticated;
create function public._security_deposit_property_delete_guard_v1() returns trigger
 language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 delete from public.tenant_security_deposit_media m
 where m.property_id=old.id and m.status='DELETED';
 delete from public.tenant_security_deposits d
 where d.property_id=old.id
   and d.reconciliation_required=false
   and d.agreed is not null
   and not exists(select 1 from public.tenant_security_deposit_transactions t where t.stay_id=d.stay_id)
   and not exists(select 1 from public.tenant_security_deposit_settlements s where s.stay_id=d.stay_id)
   and not exists(select 1 from public.tenant_security_deposit_media m where m.stay_id=d.stay_id and m.status<> 'DELETED');
 if exists(select 1 from public.tenant_security_deposits where property_id=old.id) then
  raise exception 'Property deletion is blocked while security deposit financial records or unresolved balances remain.'
   using errcode='23503';
 end if;
 return old;
end $$;
create trigger security_deposit_property_delete_guard before delete on public.properties
 for each row execute function public._security_deposit_property_delete_guard_v1();
create function public._security_deposit_account_delete_guard_v1() returns trigger
 language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 delete from public.tenant_security_deposit_media m
 where m.status='DELETED'
   and m.property_id in (select p.id from public.properties p where p.owner_id=old.id);
 delete from public.tenant_security_deposits d
 where d.property_id in (select p.id from public.properties p where p.owner_id=old.id)
   and d.reconciliation_required=false
   and d.agreed is not null
   and not exists(select 1 from public.tenant_security_deposit_transactions t where t.stay_id=d.stay_id)
   and not exists(select 1 from public.tenant_security_deposit_settlements s where s.stay_id=d.stay_id)
   and not exists(select 1 from public.tenant_security_deposit_media m where m.stay_id=d.stay_id and m.status<> 'DELETED');
 if exists(select 1 from public.tenant_security_deposits d join public.properties p on p.id=d.property_id where p.owner_id=old.id) then
  raise exception 'Account deletion is blocked while security deposit financial records or unresolved balances remain.'
   using errcode='23503';
 end if;
 return old;
end $$;
create trigger security_deposit_account_delete_guard before delete on public.profiles
 for each row execute function public._security_deposit_account_delete_guard_v1();
alter table public.tenant_security_deposits enable row level security;
alter table public.tenant_security_deposit_transactions enable row level security;
alter table public.tenant_security_deposit_settlements enable row level security;
alter table public.tenant_security_deposit_media enable row level security;
revoke all on public.tenant_security_deposits,public.tenant_security_deposit_transactions,
 public.tenant_security_deposit_settlements,public.tenant_security_deposit_media from public,anon,authenticated;

create function public._security_deposit_immutable_v1() returns trigger language plpgsql set search_path=pg_catalog as $$
begin raise exception 'Financial history is immutable'; end $$;
create trigger security_deposit_transactions_immutable before update or delete on public.tenant_security_deposit_transactions
 for each row execute function public._security_deposit_immutable_v1();
create trigger security_deposit_settlements_immutable before update or delete on public.tenant_security_deposit_settlements
 for each row execute function public._security_deposit_immutable_v1();

create function public._security_deposit_access_v1(p_stay uuid,p_actor uuid,p_owner boolean default false)
 returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select p_actor is not null and exists(select 1 from public.tenant_stays s
 join public.properties p on p.id=s.property_id join public.profiles u on u.id=p_actor
 where s.id=p_stay and u.account_status='ACTIVE' and u.registration_status='COMPLETED'
 and ((p.owner_id=p_actor and exists(select 1 from public.user_roles r where r.user_id=p_actor and r.role='OWNER'))
 or (not p_owner and s.user_id=p_actor and exists(select 1 from public.user_roles r where r.user_id=p_actor and r.role='TENANT'))))
$$;
-- All financial writers lock property, then stay, then account, then media.
-- The property lock serializes with the existing checkout/deletion lifecycle.
create function public._security_deposit_lock_v1(p_stay uuid) returns void
 language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare v_property uuid;
begin
 select property_id into v_property from public.tenant_stays where id=p_stay;
 perform 1 from public.properties where id=v_property for no key update;
 if not public._security_deposit_access_v1(p_stay,auth.uid(),true) then raise exception 'Owner access denied' using errcode='42501'; end if;
 perform 1 from public.tenant_stays where id=p_stay for update;
 perform 1 from public.tenant_security_deposits where stay_id=p_stay for update;
 if not found then raise exception 'Deposit account unavailable'; end if;
end $$;

insert into public.tenant_security_deposits(stay_id,property_id,agreed,reconciliation_required)
  select id,property_id,security_deposit,
  security_deposit is distinct from 0
 from public.tenant_stays;
create function public._security_deposit_initialize_v1() returns trigger
 language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.tenant_stays; inserted_count integer;
begin
 select * into s from public.tenant_stays where id=new.stay_id;
 insert into public.tenant_security_deposits(stay_id,property_id,agreed,reconciliation_required)
 values(s.id,s.property_id,s.security_deposit,
   s.security_deposit is null) on conflict(stay_id) do nothing;
 get diagnostics inserted_count=row_count;
 if inserted_count=1 and s.security_deposit is distinct from 0 then
  insert into public.app_notifications(user_id,target_role,title,body,route,category,reference_type,reference_id)
  select p.owner_id,'PG_OWNER','Security deposit collection reminder','Tenant allocation is complete. Review the agreed deposit and record any payment received.',
   '/owner/security-deposits?propertyId='||s.property_id||'&stayId='||s.id||'&collect=1','FINANCE','deposit_allocation',s.id
  from public.properties p where p.id=s.property_id on conflict do nothing;
 end if;
 return new;
end $$;
create trigger security_deposit_initialize after insert on public.tenant_bed_assignments
 for each row execute function public._security_deposit_initialize_v1();

-- An existing transfer may update the agreed stay deposit. Follow that stored
-- agreement without creating a second account or changing transfer calculations.
create function public._security_deposit_agreement_v1() returns trigger
 language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if old.security_deposit is distinct from new.security_deposit then
  update public.tenant_security_deposits set agreed=new.security_deposit,
   reconciliation_required=reconciliation_required or new.security_deposit is null
    or new.security_deposit<(select coalesce(sum(amount),0) from public.tenant_security_deposit_transactions where stay_id=new.id and kind='COLLECTION')
  where stay_id=new.id;
 end if;
 return new;
end $$;
create trigger security_deposit_agreement after update of security_deposit on public.tenant_stays
 for each row execute function public._security_deposit_agreement_v1();

-- This private view contains no duplicated tenant identity or accommodation.
create view public._security_deposit_balances_v1 as
 select a.*,s.user_id,s.status stay_status,s.joining_date,s.actual_checkout_date,
 p.property_name,p.owner_id,o.full_name tenant_name,o.mobile tenant_mobile,
 coalesce(ca.floor_name,s.terms->>'floorName') floor_name,
 coalesce(ca.room_number,s.terms->>'roomNumber') room_number,
 coalesce(ca.bed_label,s.terms->>'bedLabel') bed_code,
 (select m.id from public.tenant_media m where m.onboarding_id=s.onboarding_id and m.category='PHOTO' and m.status='VERIFIED' order by m.created_at desc limit 1) photo_media_id,
 coalesce(t.collected,0) collected,coalesce(t.refunded,0) refunded,
 case when a.reconciliation_required or a.agreed is null then null else greatest(a.agreed-coalesce(t.collected,0),0) end outstanding,
 st.deduction,st.refundable,st.refund_deadline,st.deductions,st.approved_at,st.approved_by,st.checkout_date,
 case when st.stay_id is not null then greatest(st.refundable-coalesce(t.refunded,0),0) else null end refund_pending,
 case when a.reconciliation_required or a.agreed is null then 'RECONCILIATION_REQUIRED'
 when a.agreed=0 then 'NOT_REQUIRED' when coalesce(t.collected,0)>=a.agreed then 'FULLY_PAID'
 when coalesce(t.collected,0)>0 then 'PARTIALLY_PAID' else 'UNPAID' end collection_status,
 case when st.stay_id is null then 'SETTLEMENT_REQUIRED' when st.refundable=0 then 'SETTLED'
 when coalesce(t.refunded,0)>=st.refundable then 'REFUNDED' when coalesce(t.refunded,0)>0 then 'PARTIALLY_REFUNDED' else 'REFUND_PENDING' end refund_status
 from public.tenant_security_deposits a join public.tenant_stays s on s.id=a.stay_id
 join public.properties p on p.id=a.property_id join public.tenant_onboardings o on o.id=s.onboarding_id
 left join public.tenant_security_deposit_settlements st on st.stay_id=a.stay_id
 left join lateral (
  select f.name floor_name,r.room_number,b.label bed_label
  from public.tenant_bed_assignments assignment
  join public.property_beds b on b.id=assignment.bed_id and b.property_id=s.property_id
  join public.property_rooms r on r.id=b.room_id and r.property_id=s.property_id
  join property_floors f on f.id=r.floor_id and f.property_id=s.property_id
  where assignment.stay_id=s.id and assignment.property_id=s.property_id
    and (s.status='ACTIVE' and assignment.ended_at is null or s.status='ENDED')
  order by assignment.started_at desc,assignment.id desc limit 1
 ) ca on true
 left join lateral(select sum(amount) filter(where kind='COLLECTION') collected,sum(amount) filter(where kind='REFUND') refunded
 from public.tenant_security_deposit_transactions t where t.stay_id=a.stay_id) t on true;
revoke all on public._security_deposit_balances_v1 from public,anon,authenticated;

create function public.owner_security_deposit_list_v1(p_property_id uuid default null,p_filters jsonb default '{}',p_offset integer default 0,p_limit integer default 20)
 returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,auth as $$
begin
 if public._tenant_actor('OWNER') is distinct from true then raise exception 'Active owner required' using errcode='42501'; end if;
 return (with scoped as materialized(select b.* from public._security_deposit_balances_v1 b where owner_id=auth.uid()
 and (p_property_id is null or property_id=p_property_id)
 and (nullif(p_filters->>'stayId','') is null or stay_id=(p_filters->>'stayId')::uuid)
 and (nullif(p_filters->>'search','') is null or tenant_name ilike '%'||left(p_filters->>'search',100)||'%' or tenant_mobile ilike '%'||left(p_filters->>'search',100)||'%')
 and (nullif(p_filters->>'floor','') is null or floor_name ilike '%'||left(p_filters->>'floor',100)||'%')
 and (nullif(p_filters->>'room','') is null or room_number ilike '%'||left(p_filters->>'room',100)||'%')
 and (nullif(p_filters->>'status','') is null or collection_status=p_filters->>'status' or refund_status=p_filters->>'status')),
 listed as (select * from scoped where coalesce(p_filters->>'tab','COLLECTIONS')<>'REFUNDS' or stay_status='ENDED')
 select jsonb_build_object('totalCount',(select count(*) from listed),'items',coalesce((select jsonb_agg(to_jsonb(x)) from
 (select * from listed order by created_at desc,stay_id limit greatest(1,least(coalesce(p_limit,20),100)) offset greatest(0,coalesce(p_offset,0))) x),'[]'::jsonb),
 'summary',(select jsonb_build_object('required',coalesce(sum(agreed) filter(where stay_status='ACTIVE'),0),
 'collected',coalesce(sum(collected),0),'outstanding',coalesce(sum(outstanding) filter(where stay_status='ACTIVE'),0),
 'refundPending',coalesce(sum(refund_pending) filter(where stay_status='ENDED'),0),'refunded',coalesce(sum(refunded),0),
 'reconciliationCount',count(*) filter(where reconciliation_required or agreed is null)) from scoped)));
end $$;

create function public.security_deposit_detail_v1(p_stay_id uuid) returns jsonb
 language plpgsql stable security definer set search_path=pg_catalog,public,auth as $$
begin
 if not public._security_deposit_access_v1(p_stay_id,auth.uid()) then raise exception 'Stay access denied' using errcode='42501'; end if;
 return (select to_jsonb(b) from public._security_deposit_balances_v1 b where stay_id=p_stay_id);
end $$;
create function public.security_deposit_history_v1(p_stay_id uuid default null,p_property_id uuid default null,p_search text default null,p_kind text default null,p_offset integer default 0,p_limit integer default 20)
 returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,auth as $$
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 return (with accounts as materialized(select b.* from public._security_deposit_balances_v1 b
 where public._security_deposit_access_v1(b.stay_id,auth.uid()) and (p_stay_id is null or b.stay_id=p_stay_id)
 and (p_property_id is null or b.property_id=p_property_id)
 and (nullif(p_search,'') is null or b.tenant_name ilike '%'||left(p_search,100)||'%' or b.tenant_mobile ilike '%'||left(p_search,100)||'%')),
 entries as (select t.id,t.stay_id,t.kind,t.amount,t.payment_method,t.payment_date,t.reference,t.notes,t.media_id,t.recorded_by,
 'SD-'||t.receipt_number receipt_number,t.created_at,b.tenant_name,b.property_name from public.tenant_security_deposit_transactions t join accounts b using(stay_id)
 union all select st.id,st.stay_id,'DEDUCTION',st.deduction,null,st.checkout_date,null,st.deductions::text,null,st.approved_by,
 'SET-'||st.id,st.approved_at,b.tenant_name,b.property_name from public.tenant_security_deposit_settlements st join accounts b using(stay_id) where st.deduction>0),
 filtered as (select e.*,p.full_name recorded_by_name from entries e left join public.profiles p on p.id=e.recorded_by where nullif(p_kind,'') is null or e.kind=p_kind)
 select jsonb_build_object('totalCount',(select count(*) from filtered),'items',coalesce((select jsonb_agg(to_jsonb(x)) from
 (select * from filtered order by payment_date desc,created_at desc,id limit greatest(1,least(coalesce(p_limit,20),100)) offset greatest(0,coalesce(p_offset,0))) x),'[]'::jsonb)));
end $$;

create function public.owner_security_deposit_record_v1(p_stay_id uuid,p_kind text,p_amount numeric,p_method text,p_date date,p_request_key uuid,p_reference text default null,p_notes text default null,p_media_id uuid default null)
 returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare b record; old_tx public.tenant_security_deposit_transactions; tx public.tenant_security_deposit_transactions;
 payload jsonb; m public.tenant_security_deposit_media; title text;
begin
 perform public._security_deposit_lock_v1(p_stay_id);
 payload:=jsonb_build_object('stay',p_stay_id,'kind',p_kind,'amount',p_amount,'method',p_method,'date',p_date,'reference',p_reference,'notes',p_notes,'media',p_media_id);
 if p_request_key is null then raise exception 'Request key required'; end if;
 select * into old_tx from public.tenant_security_deposit_transactions where recorded_by=auth.uid() and request_key=p_request_key;
 if found then
  if old_tx.payload is distinct from payload then raise exception 'Request key was used with different values'; end if;
  return jsonb_build_object('id',old_tx.id,'receiptNumber','SD-'||old_tx.receipt_number);
 end if;
 select * into b from public._security_deposit_balances_v1 where stay_id=p_stay_id;
 if p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2) or p_amount>=10000000000 or p_amount::text in ('NaN','Infinity','-Infinity') then raise exception 'Enter a positive amount with at most two decimal places'; end if;
 if p_date is null or p_date>timezone('Asia/Kolkata',now())::date then raise exception 'Actual payment date cannot be in the future'; end if;
 if p_kind='COLLECTION' then
  if b.agreed is null then raise exception 'Agreed deposit is unknown; reconcile the historical balance before collecting'; end if;
  if b.approved_at is not null or p_amount>greatest(b.agreed-b.collected,0) then raise exception 'Collection exceeds the agreed balance or settlement is already approved'; end if;
  if b.stay_status='ENDED' and (not b.reconciliation_required or p_date>coalesce(b.actual_checkout_date,p_date-1)) then raise exception 'Only genuine historical collections may be reconciled after checkout'; end if;
 elsif p_kind='REFUND' then
  if b.approved_at is null or b.stay_status<>'ENDED' or p_amount>b.refund_pending or p_date<b.checkout_date then raise exception 'Refund exceeds the approved remaining balance or has an invalid date'; end if;
 else raise exception 'Invalid transaction type'; end if;
 if p_media_id is not null then
  select * into m from public.tenant_security_deposit_media where id=p_media_id for update;
  if m.id is null or m.stay_id<>p_stay_id or m.property_id<>b.property_id or m.status<>'VERIFIED' or m.created_by<>auth.uid() then raise exception 'Verified proof for this stay is required'; end if;
 end if;
 insert into public.tenant_security_deposit_transactions(stay_id,property_id,kind,amount,payment_method,payment_date,reference,notes,media_id,recorded_by,request_key,payload)
 values(p_stay_id,b.property_id,p_kind,p_amount,p_method,p_date,p_reference,p_notes,p_media_id,auth.uid(),p_request_key,payload) returning * into tx;
 title:=case when p_kind='COLLECTION' and p_amount=greatest(b.agreed-b.collected,0) then 'Security deposit fully paid' when p_kind='COLLECTION' then 'Security deposit collection recorded'
 when p_amount=b.refund_pending then 'Security deposit fully refunded' else 'Security deposit partial refund recorded' end;
 if b.user_id is not null then
  insert into public.app_notifications(user_id,target_role,title,body,route,category,reference_type,reference_id)
  values(b.user_id,'TENANT',title,'An actual '||lower(p_kind)||' of INR '||p_amount||' was recorded. View your receipt for details.',
   '/tenant/security-deposit/'||p_stay_id,'FINANCE','deposit_transaction',tx.id) on conflict do nothing;
 end if;
 return jsonb_build_object('id',tx.id,'receiptNumber','SD-'||tx.receipt_number);
end $$;

create function public.owner_security_deposit_reconcile_v1(p_stay_id uuid,p_note text) returns jsonb
 language plpgsql security definer set search_path=pg_catalog,public,auth as $$
begin
 perform public._security_deposit_lock_v1(p_stay_id);
 if length(btrim(coalesce(p_note,''))) not between 10 and 2000 then raise exception 'Explain the evidence checked (10 to 2000 characters)'; end if;
 if exists(select 1 from public.tenant_security_deposits where stay_id=p_stay_id and agreed is null) then raise exception 'Agreed deposit is unconfigured; reconcile the stay agreement first'; end if;
 if exists(select 1 from public._security_deposit_balances_v1 where stay_id=p_stay_id and collected>agreed) then
  raise exception 'Revised agreed deposit is lower than actual collected funds; resolve the discrepancy before reconciling';
 end if;
 update public.tenant_security_deposits set reconciliation_required=false,reconciliation_note=p_note,reconciled_by=auth.uid(),reconciled_at=now()
 where stay_id=p_stay_id and reconciliation_required;
 return public.security_deposit_detail_v1(p_stay_id);
end $$;

create function public.owner_security_deposit_settle_v1(p_stay_id uuid,p_deductions jsonb,p_request_key uuid)
 returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare b record; d jsonb; total numeric:=0; amount numeric; days integer; old_set public.tenant_security_deposit_settlements;
 payload jsonb; settlement public.tenant_security_deposit_settlements;
begin
 perform public._security_deposit_lock_v1(p_stay_id);
 payload:=jsonb_build_object('stay',p_stay_id,'deductions',p_deductions);
 if p_request_key is null then raise exception 'Request key required'; end if;
 select * into old_set from public.tenant_security_deposit_settlements where approved_by=auth.uid() and request_key=p_request_key;
 if found then
  if old_set.payload is distinct from payload then raise exception 'Request key was used with different settlement values'; end if;
  return to_jsonb(old_set);
 end if;
 select * into b from public._security_deposit_balances_v1 where stay_id=p_stay_id;
 if b.stay_status<>'ENDED' or b.actual_checkout_date is null then raise exception 'Complete checkout before approving settlement'; end if;
 if b.reconciliation_required or b.agreed is null then raise exception 'Reconcile historical deposit records before approving settlement'; end if;
 if p_deductions is null or jsonb_typeof(p_deductions)<>'array' or jsonb_array_length(p_deductions)>30 then raise exception 'Invalid deductions'; end if;
 for d in select value from jsonb_array_elements(p_deductions) loop
  amount:=(d->>'amount')::numeric;
  if amount is null or amount<=0 or amount<>round(amount,2) or amount::text in ('NaN','Infinity','-Infinity') or length(btrim(coalesce(d->>'reason',''))) not between 3 and 500 then raise exception 'Each deduction requires a positive amount and reason'; end if;
  total:=total+amount;
 end loop;
 if total>b.collected then raise exception 'Deductions exceed actual collected funds'; end if;
 if exists(select 1 from public.tenant_security_deposit_transactions where stay_id=p_stay_id and kind='COLLECTION' and payment_date>b.actual_checkout_date) then
  raise exception 'Checkout date precedes a recorded deposit collection; review the actual checkout date';
 end if;
 select deposit_refund_period_days into days from public.property_rules where property_id=b.property_id;
 insert into public.tenant_security_deposit_settlements(stay_id,property_id,collected,deduction,deductions,checkout_date,refund_period_days,refund_deadline,approved_by,request_key,payload)
 values(p_stay_id,b.property_id,b.collected,total,p_deductions,b.actual_checkout_date,days,b.actual_checkout_date+days,auth.uid(),p_request_key,payload) returning * into settlement;
 if b.user_id is not null then
 insert into public.app_notifications(user_id,target_role,title,body,route,category,reference_type,reference_id)
 values(b.user_id,'TENANT','Security deposit settlement approved','Your approved refundable amount is INR '||settlement.refundable||'. Approval does not mean money has been returned.',
 '/tenant/security-deposit/'||p_stay_id,'FINANCE','deposit_settlement',settlement.id) on conflict do nothing;
 end if;
 return to_jsonb(settlement);
end $$;

create function public.owner_checkout_with_deposit_v1(p_request_id uuid,p_actual_checkout_date date,p_owner_remarks text,p_idempotency_key uuid,p_deductions jsonb,p_settle_later boolean default false)
 returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare request_row public.tenant_checkout_requests; result jsonb; deposit record;
begin
 select * into request_row from public.tenant_checkout_requests where id=p_request_id;
 if not found then raise exception 'Checkout request unavailable'; end if;
 -- Existing review locks the property first; settlement uses the same ordering.
 result:=public.owner_checkout_request_approve_v1(p_request_id,p_actual_checkout_date,p_owner_remarks,p_idempotency_key::text);
 select * into deposit from public._security_deposit_balances_v1 where stay_id=request_row.stay_id;
 if p_settle_later then
  if not deposit.reconciliation_required and deposit.agreed is not null then
   raise exception 'Settlement can be deferred only for unresolved historical or unknown deposit balances';
  end if;
  if p_deductions is not null and jsonb_typeof(p_deductions)='array' and jsonb_array_length(p_deductions)>0 then
   raise exception 'Do not provide deductions when deferring unresolved deposit settlement';
  end if;
 else
  perform public.owner_security_deposit_settle_v1(request_row.stay_id,p_deductions,p_idempotency_key);
 end if;
 return result;
end $$;

-- Administrative, disputed, and legacy callers still terminate stays normally.
-- Without an approved settlement the balance remains visible as SETTLEMENT_REQUIRED.
create function public._security_deposit_checkout_reminder_v1() returns trigger
 language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if old.status='ACTIVE' and new.status='ENDED' then
  insert into public.app_notifications(user_id,target_role,title,body,route,category,reference_type,reference_id)
  select p.owner_id,'PG_OWNER','Review security deposit settlement','Checkout has completed. Review collected funds and approve the deposit settlement.',
  '/owner/security-deposits/'||new.id,'FINANCE','deposit_checkout',new.id from public.properties p where p.id=new.property_id on conflict do nothing;
 end if;
 return new;
end $$;
create trigger security_deposit_checkout_reminder after update of status on public.tenant_stays
 for each row execute function public._security_deposit_checkout_reminder_v1();

create function public.service_security_deposit_media_v1(p_actor uuid,p_action text,p_input jsonb)
 returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare m public.tenant_security_deposit_media; s public.tenant_stays; v_media_id uuid; v_request_key uuid; prefix text;
begin
 if p_action='RECOVER_RESERVE' then
  select * into s from public.tenant_stays where id=(p_input->>'stayId')::uuid;
  if not public._security_deposit_access_v1(s.id,p_actor,true) then raise exception 'Owner access denied' using errcode='42501'; end if;
  v_request_key:=(p_input->>'requestKey')::uuid;
  select * into m from public.tenant_security_deposit_media where created_by=p_actor and request_key=v_request_key for update;
  if not found then return 'null'::jsonb; end if;
  if m.stay_id<>s.id or m.mime is distinct from p_input->>'mime' or m.bytes is distinct from (p_input->>'bytes')::integer
   or m.sha256 is distinct from p_input->>'sha256' or m.filename is distinct from p_input->>'filename' then raise exception 'Upload key reused with different values'; end if;
  if m.status='VERIFIED' then return to_jsonb(m); end if;
  if m.status='PENDING' and m.expires_at>=now()+interval '10 seconds' then return to_jsonb(m); end if;
  if m.status='FINALIZING' and m.lease_until>now() then raise exception 'Verification in progress'; end if;
  if m.status='DELETING' and m.lease_until>now() then raise exception 'Upload cleanup in progress'; end if;
  if exists(select 1 from public.tenant_security_deposit_transactions where media_id=m.id) then raise exception 'Committed proof cannot be recovered as a new upload'; end if;
  return to_jsonb(m);
 end if;
 if p_action='RESERVE' then
  select * into s from public.tenant_stays where id=(p_input->>'stayId')::uuid;
  if not public._security_deposit_access_v1(s.id,p_actor,true) then raise exception 'Owner access denied' using errcode='42501'; end if;
  perform 1 from public.tenant_security_deposits where stay_id=s.id for update;
  v_request_key:=(p_input->>'requestKey')::uuid;
  select * into m from public.tenant_security_deposit_media where created_by=p_actor and request_key=v_request_key for update;
  if found then
   if m.stay_id<>s.id or m.mime is distinct from p_input->>'mime' or m.bytes is distinct from (p_input->>'bytes')::integer
    or m.sha256 is distinct from p_input->>'sha256' or m.filename is distinct from p_input->>'filename' then raise exception 'Upload key reused with different values'; end if;
   if m.status='VERIFIED' then return to_jsonb(m); end if;
   if m.status='PENDING' and m.expires_at>=now()+interval '10 seconds' then return to_jsonb(m); end if;
   if m.status='FINALIZING' and m.lease_until>now() then raise exception 'Verification in progress'; end if;
   if m.status='DELETING' and m.lease_until>now() then raise exception 'Upload cleanup in progress'; end if;
   if exists(select 1 from public.tenant_security_deposit_transactions where media_id=m.id) then raise exception 'Committed proof cannot be recovered as a new upload'; end if;
   raise exception 'Expired reservation requires physical cleanup before retry';
  end if;
  if (select count(*) from public.tenant_security_deposit_media where created_by=p_actor and status in ('PENDING','FINALIZING') and expires_at>now())>=20 then raise exception 'Too many pending uploads'; end if;
  v_media_id:=gen_random_uuid(); prefix:='security-deposits/'||s.property_id||'/'||s.id||'/'||v_media_id;
  insert into public.tenant_security_deposit_media(id,stay_id,property_id,request_key,created_by,filename,mime,bytes,sha256,bucket,upload_key,object_key)
  values(v_media_id,s.id,s.property_id,v_request_key,p_actor,p_input->>'filename',p_input->>'mime',(p_input->>'bytes')::integer,p_input->>'sha256',
  'pgbuddy-payment-private',prefix||'/staging',prefix||'/verified') returning * into m;
  return to_jsonb(m);
 end if;
 select * into m from public.tenant_security_deposit_media where id=(p_input->>'mediaId')::uuid for update;
  if m.id is null or (
   p_actor is not null and not public._security_deposit_access_v1(m.stay_id,p_actor,p_action<>'READ')
  ) then raise exception 'Proof access denied' using errcode='42501'; end if;
  if p_actor is null and p_action not in ('CLEANUP_BEGIN','CLEANUP_COMPLETE','STAGING_COMPLETE') then raise exception 'Proof access denied' using errcode='42501'; end if;
 if p_action='READ' then
  if m.status<>'VERIFIED' or (m.created_by<>p_actor and not exists(select 1 from public.tenant_security_deposit_transactions where media_id=m.id)) then raise exception 'Proof unavailable'; end if;
 elsif p_action='BEGIN' then
  if m.created_by<>p_actor then raise exception 'Upload access denied'; end if;
  if m.status='VERIFIED' then return to_jsonb(m); end if;
  if m.status not in ('PENDING','FINALIZING') or m.expires_at<now() then raise exception 'Upload expired'; end if;
  if m.status='FINALIZING' and m.lease_until>now() then raise exception 'Verification in progress'; end if;
  update public.tenant_security_deposit_media set status='FINALIZING',lease_token=gen_random_uuid(),lease_until=now()+interval '90 seconds' where id=m.id returning * into m;
 elsif p_action='COMPLETE' then
  if m.status<>'FINALIZING' or m.lease_token is distinct from (p_input->>'token')::uuid or m.lease_until<now() then raise exception 'Verification lease expired'; end if;
  update public.tenant_security_deposit_media set status='VERIFIED',verified_at=now(),lease_token=null,lease_until=null where id=m.id returning * into m;
 elsif p_action='STAGING_COMPLETE' then
  if m.expires_at>now()-interval '1 minute' or m.status<>'VERIFIED' then raise exception 'Staging upload remains active'; end if;
  update public.tenant_security_deposit_media set staging_deleted_at=now() where id=m.id returning * into m;
 elsif p_action='CLEANUP_BEGIN' then
  if m.expires_at>now()-interval '1 minute' or (m.lease_until>now()) then raise exception 'Upload or verification lease remains active'; end if;
  if exists(select 1 from public.tenant_security_deposit_transactions where media_id=m.id) then
   -- Attached proof: only the expired staging object may be removed.
   return to_jsonb(m)||jsonb_build_object('stagingOnly',true);
  end if;
  update public.tenant_security_deposit_media set status='DELETING',lease_token=gen_random_uuid(),lease_until=now()+interval '90 seconds' where id=m.id returning * into m;
 elsif p_action='CLEANUP_COMPLETE' then
  if m.status<>'DELETING' or m.lease_token is distinct from (p_input->>'token')::uuid or m.lease_until<now() then raise exception 'Cleanup lease expired'; end if;
  if exists(select 1 from public.tenant_security_deposit_transactions where media_id=m.id) then raise exception 'Committed proof cannot be deleted'; end if;
  update public.tenant_security_deposit_media set status='DELETED',lease_token=null,lease_until=null where id=m.id returning * into m;
  delete from public.tenant_security_deposit_media where id=m.id and status='DELETED';
 else raise exception 'Invalid media action'; end if;
 return to_jsonb(m);
end $$;
create function public.service_security_deposit_cleanup_list_v1(p_actor uuid,p_limit integer default 20) returns jsonb
 language sql stable security definer set search_path=pg_catalog,public as $$
 select coalesce(jsonb_agg(id),'[]'::jsonb) from (select m.id from public.tenant_security_deposit_media m
 where m.status<> 'DELETED'
 and (m.lease_until is null or m.lease_until<now())
 and (
   m.status='DELETING'
   or (m.status in ('PENDING','FINALIZING') and m.expires_at<now()-interval '1 minute')
   or (
     m.status='VERIFIED'
     and m.expires_at<now()-interval '1 day'
     and not exists(select 1 from public.tenant_security_deposit_transactions t where t.media_id=m.id)
   )
 )
 and (p_actor is null or m.created_by=p_actor)
 and (p_actor is null or public._security_deposit_access_v1(m.stay_id,p_actor,true))
 order by m.expires_at limit greatest(1,least(coalesce(p_limit,20),100))) x
$$;

create function public.service_security_deposit_cleanup_scheduled_v1(p_limit integer default 20) returns jsonb
 language sql stable security definer set search_path=pg_catalog,public as $$
 select public.service_security_deposit_cleanup_list_v1(null,p_limit)
$$;

-- Explicitly deny default PUBLIC execution, including all internal and trigger helpers.
do $$ declare f record; begin
 for f in select p.oid::regprocedure signature,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and (p.proname like '%security_deposit%v1' or p.proname='owner_checkout_with_deposit_v1') loop
 execute format('revoke all on function %s from public,anon,authenticated,service_role',f.signature);
 if f.proname like 'service_security_deposit%' then execute format('grant execute on function %s to service_role',f.signature);
 elsif f.proname like 'owner_security_deposit%' or f.proname in ('security_deposit_detail_v1','security_deposit_history_v1','owner_checkout_with_deposit_v1') then
 execute format('grant execute on function %s to authenticated',f.signature);
 end if;
 end loop;
end $$;
notify pgrst,'reload schema';
commit;
