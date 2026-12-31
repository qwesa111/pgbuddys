begin;
-- Forward correction: existing historical settlement notifications remain usable.
do $$ declare d text; begin
 d:=pg_get_functiondef('public._property_lifecycle_write_guard_v1()'::regprocedure);
 if position('''tenant_billing_events'',''app_notifications''' in d)=0 then
   if position('''tenant_billing_events'')' in d)=0 then raise exception 'Reconcile lifecycle write guard before migration'; end if;
   execute replace(d,'''tenant_billing_events'')','''tenant_billing_events'',''app_notifications'')');
 end if;
end $$;
-- Requires the reconciled notification, active-stay and property-lifecycle migrations.
-- No hosted execution. Existing financial, onboarding and notification contracts stay intact.
create sequence public.parcel_reference_seq;
create sequence public.visitor_reference_seq;
create table public.tenant_parcels (
 id uuid primary key default gen_random_uuid(),
 reference text not null unique default ('PRC-'||lpad(nextval('public.parcel_reference_seq')::text,6,'0')),
 property_id uuid not null references public.properties(id), stay_id uuid not null references public.tenant_stays(id),
 tenant_user_id uuid not null references public.profiles(id), source text not null check(source in ('TENANT','OWNER')),
 platform text not null check(platform in ('Amazon','Flipkart','Meesho','Myntra','Ajio','Courier','Other')),
 custom_platform text check(length(custom_platform) between 1 and 80), description text not null check(length(description) between 2 and 500),
 expected_date date, tracking_id text check(length(tracking_id)<=150), instructions text check(length(instructions)<=2000),
 owner_note text check(length(owner_note)<=2000), handover_note text check(length(handover_note)<=2000),
 status text not null check(status in ('EXPECTED','RECEIVED','COLLECTED','CANCELLED')),
 received_at timestamptz,received_by uuid references public.profiles(id),collected_at timestamptz,collected_by uuid references public.profiles(id),
 cancelled_at timestamptz,cancelled_by uuid references public.profiles(id),
 created_by uuid not null references public.profiles(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 request_key uuid not null,request_payload jsonb not null,
 unique(created_by,request_key),
 check(platform<>'Other' or nullif(btrim(custom_platform),'') is not null),
 check(source<>'TENANT' or expected_date is not null),
 check((status in ('RECEIVED','COLLECTED'))=(received_at is not null and received_by is not null)),
 check((status='COLLECTED')=(collected_at is not null and collected_by is not null)),
 check((status='CANCELLED')=(cancelled_at is not null and cancelled_by is not null))
);
create index tenant_parcels_tenant_page on public.tenant_parcels(tenant_user_id,created_at desc,id);
create index tenant_parcels_owner_page on public.tenant_parcels(property_id,status,created_at desc,id);
create table public.tenant_parcel_events (
 id bigint generated always as identity primary key,parcel_id uuid not null references public.tenant_parcels(id),
 actor_id uuid references public.profiles(id),event text not null,occurred_at timestamptz not null default now(),
 detail jsonb not null default '{}',request_key uuid,unique(parcel_id,request_key)
);
create table public.tenant_visitor_requests (
 id uuid primary key default gen_random_uuid(),
 reference text not null unique default ('VP-'||to_char(timezone('Asia/Kolkata',now()),'YYYY')||'-'||lpad(nextval('public.visitor_reference_seq')::text,6,'0')),
 property_id uuid not null references public.properties(id),stay_id uuid not null references public.tenant_stays(id),
 tenant_user_id uuid not null references public.profiles(id),
 visitor_name text not null check(length(btrim(visitor_name)) between 2 and 120),
 visitor_mobile text not null check(visitor_mobile ~ '^\+91[6-9][0-9]{9}$'),
 relationship text not null check(relationship in ('Friend','Father','Mother','Brother','Sister','Relative','Colleague','Other')),
 arrival_at timestamptz not null,departure_at timestamptz not null,purpose text not null check(length(btrim(purpose)) between 2 and 2000),
 photo_id uuid,status text not null default 'PENDING' check(status in ('PENDING','APPROVED','REJECTED','CHECKED_IN','CHECKED_OUT','EXPIRED','CANCELLED','REVOKED')),
 approved_at timestamptz,approved_by uuid references public.profiles(id),rejected_at timestamptz,rejected_by uuid references public.profiles(id),rejection_reason text,
 checked_in_at timestamptz,checked_in_by uuid references public.profiles(id),checked_out_at timestamptz,checked_out_by uuid references public.profiles(id),
 cancelled_at timestamptz,cancelled_by uuid references public.profiles(id),revoked_at timestamptz,revoked_by uuid references public.profiles(id),revocation_reason text,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),request_key uuid not null,request_payload jsonb not null,
 unique(tenant_user_id,request_key),check(departure_at>arrival_at),check(departure_at<=arrival_at+interval '24 hours'),
 check(status<>'REJECTED' or (length(btrim(rejection_reason)) between 3 and 2000 and rejected_at is not null)),
 check(status not in ('APPROVED','CHECKED_IN','CHECKED_OUT') or (approved_at is not null and approved_by is not null)),
 check(status not in ('CHECKED_IN','CHECKED_OUT') or (checked_in_at is not null and checked_in_by is not null)),
 check(status<>'CHECKED_OUT' or (checked_out_at is not null and checked_out_by is not null))
);
create index visitor_tenant_page on public.tenant_visitor_requests(tenant_user_id,arrival_at desc,id);
create index visitor_owner_page on public.tenant_visitor_requests(property_id,status,arrival_at desc,id);
-- Per-pass signing secret is never returned by a list, detail, or media RPC.
-- HMAC credentials are generated with pgcrypto and remain server-validated.
create table public.tenant_visitor_credentials (
 visitor_id uuid primary key references public.tenant_visitor_requests(id),
 signing_key bytea not null check(octet_length(signing_key)=32),created_at timestamptz not null default now()
);
create table public.tenant_visitor_events (
 id bigint generated always as identity primary key,visitor_id uuid not null references public.tenant_visitor_requests(id),
 actor_id uuid references public.profiles(id),event text not null,occurred_at timestamptz not null default now(),
 detail jsonb not null default '{}',request_key uuid,unique(visitor_id,request_key)
);
create table public.visitor_media (
 id uuid primary key default gen_random_uuid(),actor_id uuid not null references public.profiles(id),
 property_id uuid not null references public.properties(id),stay_id uuid not null references public.tenant_stays(id),request_key uuid not null,
 bucket text not null,upload_key text not null unique,object_key text not null unique,
 mime text not null check(mime in ('image/jpeg','image/png','image/webp')),bytes integer not null check(bytes between 1 and 5242880),
 sha256 text not null check(sha256 ~ '^[0-9a-f]{64}$'),filename text not null check(length(filename) between 1 and 120),
 status text not null default 'PENDING' check(status in ('PENDING','FINALIZING','VERIFIED','REMOVED','DELETING','DELETED')),
 upload_expires_at timestamptz not null default now()+interval '5 minutes',claim_token uuid,claim_until timestamptz,
 created_at timestamptz not null default now(),verified_at timestamptz,removed_at timestamptz,unique(actor_id,request_key)
);
alter table public.tenant_visitor_requests add foreign key(photo_id) references public.visitor_media(id);
create index visitor_media_cleanup on public.visitor_media(status,upload_expires_at);

do $$ declare t text; begin
 foreach t in array array['tenant_parcels','tenant_parcel_events','tenant_visitor_requests','tenant_visitor_credentials','tenant_visitor_events','visitor_media'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
 end loop;
end $$;

create function public._pv_owner_v1(p_property uuid) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
 select auth.uid() is not null and public._tenant_actor('OWNER') is true and exists(select 1 from public.properties p where p.id=p_property and p.owner_id=auth.uid())
$$;
create function public._pv_stay_v1(p_stay uuid default null) returns public.tenant_stays
language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.tenant_stays; pid uuid;
begin
 if auth.uid() is null or public._tenant_actor() is distinct from true then raise exception 'Active account required' using errcode='42501'; end if;
 select property_id into pid from public.tenant_stays where (p_stay is null and user_id=auth.uid() and status='ACTIVE') or id=p_stay limit 1;
 perform 1 from public.properties where id=pid and deleted_at is null for update;
 if not found then raise exception 'An eligible active PG stay is required' using errcode='55000'; end if;
 select * into s from public.tenant_stays where property_id=pid and status='ACTIVE'
   and ((p_stay is null and user_id=auth.uid()) or id=p_stay) for update;
 if s.id is null or s.user_id is null or not ((s.user_id=auth.uid() and public._tenant_actor('TENANT') is true) or public._pv_owner_v1(s.property_id)) then
   raise exception 'Active stay unavailable' using errcode='42501'; end if;
 return s;
end $$;
create function public._pv_notify_v1(p_property uuid,p_recipient uuid,p_role text,p_kind text,p_id uuid,p_event text,p_title text,p_body text) returns void
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 insert into public.app_notifications(user_id,target_role,title,body,route,category,priority,property_id,event_type,reference_type,reference_id)
 values(p_recipient,p_role,p_title,p_body,
   case when p_role='TENANT' then '/tenant/' else '/owner/' end||case when p_kind='PARCEL' then 'parcels/' else 'visitors/' end||p_id::text,
   p_kind,'NORMAL',p_property,p_event,p_kind||'_'||p_event,p_id)
 on conflict(user_id,target_role,title,reference_type,reference_id) where reference_type is not null and reference_id is not null do nothing;
 -- Existing insert trigger enqueues per-device push using existing preferences/channels.
end $$;

create function public.parcel_detail_v1(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare r public.tenant_parcels;
begin
 select * into r from public.tenant_parcels where id=p_id;
 if auth.uid() is null or public._tenant_actor() is distinct from true or r.id is null
   or not(r.tenant_user_id=auth.uid() or public._pv_owner_v1(r.property_id)) then raise exception 'Parcel unavailable' using errcode='42501'; end if;
 return (to_jsonb(r)-'request_payload')||jsonb_build_object('property_name',(select property_name from public.properties where id=r.property_id),
 'tenant_name',(select full_name from public.profiles where id=r.tenant_user_id),'room_number',(select room.room_number from public.tenant_bed_assignments a join public.property_beds b on b.id=a.bed_id
 join public.property_rooms room on room.id=b.room_id where a.stay_id=r.stay_id order by a.started_at desc,a.id desc limit 1),
 'received_by_name',(select full_name from public.profiles where id=r.received_by),
 'events',coalesce((select jsonb_agg(to_jsonb(e)-'request_key' order by e.id) from public.tenant_parcel_events e where parcel_id=r.id),'[]'));
end $$;
create function public.parcel_create_v1(p_data jsonb,p_request_key uuid,p_stay_id uuid default null) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.tenant_stays; r public.tenant_parcels; owner_add boolean:=p_stay_id is not null; received timestamptz;
begin
 if auth.uid() is null or public._tenant_actor() is distinct from true then raise exception 'Active account required' using errcode='42501'; end if;
 if p_request_key is null then raise exception 'Request key required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||p_request_key::text,0));
 select * into r from public.tenant_parcels where created_by=auth.uid() and request_key=p_request_key;
 if found then
   if r.request_payload is distinct from jsonb_build_object('data',p_data,'stay',p_stay_id) then raise exception 'Request key reused with different data'; end if;
   return public.parcel_detail_v1(r.id);
 end if;
 s:=public._pv_stay_v1(p_stay_id);
 if owner_add and not public._pv_owner_v1(s.property_id) or not owner_add and public._tenant_actor('TENANT') is distinct from true then raise exception 'Role not authorized' using errcode='42501'; end if;
 if not owner_add and (nullif(p_data->>'expected_date','')::date is null or (p_data->>'expected_date')::date<timezone('Asia/Kolkata',now())::date) then raise exception 'Expected delivery date must be today or later'; end if;
 if owner_add then
   received:=coalesce(nullif(p_data->>'received_at','')::timestamptz,clock_timestamp());
   if received>clock_timestamp()+interval '1 minute' or received<s.joining_date::timestamp at time zone 'Asia/Kolkata' then raise exception 'Invalid receipt time'; end if;
 end if;
 insert into public.tenant_parcels(property_id,stay_id,tenant_user_id,source,platform,custom_platform,description,expected_date,tracking_id,instructions,owner_note,status,received_at,received_by,created_by,request_key,request_payload)
 values(s.property_id,s.id,s.user_id,case when owner_add then 'OWNER' else 'TENANT' end,p_data->>'platform',nullif(btrim(p_data->>'custom_platform'),''),btrim(p_data->>'description'),
 nullif(p_data->>'expected_date','')::date,nullif(btrim(p_data->>'tracking_id'),''),case when not owner_add then nullif(btrim(p_data->>'instructions'),'') end,
 case when owner_add then nullif(btrim(p_data->>'owner_note'),'') end,case when owner_add then 'RECEIVED' else 'EXPECTED' end,received,case when owner_add then auth.uid() end,
 auth.uid(),p_request_key,jsonb_build_object('data',p_data,'stay',p_stay_id)) returning * into r;
 insert into public.tenant_parcel_events(parcel_id,actor_id,event,occurred_at,request_key) values(r.id,auth.uid(),case when owner_add then 'RECEIVED' else 'REQUEST_SENT' end,coalesce(received,clock_timestamp()),p_request_key);
 if owner_add then perform public._pv_notify_v1(r.property_id,r.tenant_user_id,'TENANT','PARCEL',r.id,'RECEIVED','Your Parcel Has Arrived','Your parcel has been received by your PG owner. Tap to view details.');
 else perform public._pv_notify_v1(r.property_id,(select owner_id from public.properties where id=r.property_id),'PG_OWNER','PARCEL',r.id,'REQUEST_CREATED','New Parcel Request','A tenant has requested you to receive a parcel. Tap to view the request.'); end if;
 return public.parcel_detail_v1(r.id);
end $$;
create function public.parcel_transition_v1(p_id uuid,p_action text,p_request_key uuid,p_note text default null,p_received_at timestamptz default null) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.tenant_parcels; event_row public.tenant_parcel_events; stamp timestamptz:=clock_timestamp();
begin
 perform public.parcel_detail_v1(p_id);
 perform 1 from public.properties where id=(select property_id from public.tenant_parcels where id=p_id) for update;
 select * into r from public.tenant_parcels where id=p_id for update;
 if p_request_key is null or length(coalesce(p_note,''))>2000 then raise exception 'Invalid action details'; end if;
 if p_action='CANCEL' then
   if r.tenant_user_id<>auth.uid() or public._tenant_actor('TENANT') is distinct from true then raise exception 'Only the requesting tenant can cancel' using errcode='42501'; end if;
 else if not public._pv_owner_v1(r.property_id) then raise exception 'Property owner required' using errcode='42501'; end if; end if;
 select * into event_row from public.tenant_parcel_events where parcel_id=r.id and request_key=p_request_key;
 if found then
   if event_row.actor_id is distinct from auth.uid() or event_row.detail is distinct from jsonb_build_object('action',p_action,'note',p_note,'receivedAt',p_received_at) then raise exception 'Action key reused'; end if;
   return public.parcel_detail_v1(r.id);
 end if;
 if p_action='RECEIVE' and r.status='EXPECTED' then
   if exists(select 1 from public.properties where id=r.property_id and deleted_at is not null) then raise exception 'Property removed'; end if;
   stamp:=coalesce(p_received_at,stamp);
   if stamp>clock_timestamp()+interval '1 minute' or stamp<r.created_at then raise exception 'Invalid receipt time'; end if;
   update public.tenant_parcels set status='RECEIVED',received_at=stamp,received_by=auth.uid(),owner_note=nullif(btrim(p_note),''),updated_at=clock_timestamp() where id=r.id;
   perform public._pv_notify_v1(r.property_id,r.tenant_user_id,'TENANT','PARCEL',r.id,'RECEIVED','Your Parcel Has Arrived','Your parcel has been received by your PG owner. Tap to view details.');
 elsif p_action='COLLECT' and r.status='RECEIVED' then
   update public.tenant_parcels set status='COLLECTED',collected_at=stamp,collected_by=auth.uid(),handover_note=nullif(btrim(p_note),''),updated_at=stamp where id=r.id;
   perform public._pv_notify_v1(r.property_id,r.tenant_user_id,'TENANT','PARCEL',r.id,'COLLECTED','Parcel Collected','Your parcel has been marked as collected.');
 elsif p_action='CANCEL' and r.status='EXPECTED' and r.source='TENANT' then
   update public.tenant_parcels set status='CANCELLED',cancelled_at=stamp,cancelled_by=auth.uid(),updated_at=stamp where id=r.id;
   perform public._pv_notify_v1(r.property_id,(select owner_id from public.properties where id=r.property_id),'PG_OWNER','PARCEL',r.id,'REQUEST_CANCELLED','Parcel Request Cancelled','A tenant has cancelled their expected parcel request.');
 else raise exception 'Parcel status has changed or this transition is not allowed' using errcode='55000'; end if;
 insert into public.tenant_parcel_events(parcel_id,actor_id,event,occurred_at,detail,request_key)
 values(r.id,auth.uid(),p_action,stamp,jsonb_build_object('action',p_action,'note',p_note,'receivedAt',p_received_at),p_request_key);
 return public.parcel_detail_v1(r.id);
end $$;

create function public._visitor_rules_v1(p_property uuid,p_arrival timestamptz,p_departure timestamptz) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare rules public.property_rules; timing public.property_service_timings; day_config jsonb; starts time; ends time;
 a timestamp:=timezone('Asia/Kolkata',p_arrival); d timestamp:=timezone('Asia/Kolkata',p_departure); window_start timestamp; window_end timestamp;
begin
 if p_arrival is null or p_departure is null or p_departure<=p_arrival or p_departure<=clock_timestamp() or p_departure>p_arrival+interval '24 hours' then raise exception 'Visit time is invalid or expired'; end if;
 select * into rules from public.property_rules where property_id=p_property;
 select * into timing from public.property_service_timings where property_id=p_property and service_code='VISITOR';
 if rules.visitor_policy='NOT_ALLOWED' then raise exception 'This property does not permit visitors'; end if;
 if a::date<>d::date and rules.overnight_guest_policy='NOT_ALLOWED' then raise exception 'Overnight visits are not permitted'; end if;
 if timing.timing_mode='FIXED_HOURS' then starts:=timing.start_time; ends:=timing.end_time;
 elsif timing.timing_mode='CUSTOM' then
   day_config:=timing.schedule->(array['mon','tue','wed','thu','fri','sat','sun'])[extract(isodow from a)::integer];
   if (day_config->>'available')::boolean is distinct from true then raise exception 'Visitors are not permitted on this day'; end if;
   starts:=nullif(day_config->>'start','')::time; ends:=nullif(day_config->>'end','')::time;
   if starts is null or ends is null then raise exception 'Visitor timing configuration is incomplete; ask the owner to update it'; end if;
 end if;
 if starts is not null and ends is not null then
   window_start:=a::date+starts; window_end:=a::date+ends;
   if ends<=starts then
     if a::time<ends then window_start:=window_start-interval '1 day'; else window_end:=window_end+interval '1 day'; end if;
   end if;
   if a<window_start or d>window_end then raise exception 'Requested visit is outside the configured visitor timings'; end if;
 end if;
 return jsonb_build_object('visitorPolicy',rules.visitor_policy,'overnightPolicy',rules.overnight_guest_policy,'timing',to_jsonb(timing),
 'customRules',rules.custom_rules,'approvalRequired',true,'timingUnconfigured',timing.property_id is null or timing.timing_mode='NOT_APPLICABLE');
end $$;
create function public._visitor_effective_status_v1(r public.tenant_visitor_requests) returns text
language sql stable security definer set search_path=pg_catalog,public as $$
 select case when r.status in ('PENDING','APPROVED') and not exists(select 1 from public.tenant_stays s join public.properties p on p.id=s.property_id
   where s.id=r.stay_id and s.user_id=r.tenant_user_id and s.status='ACTIVE' and p.deleted_at is null) then 'REVOKED'
 when r.status in ('PENDING','APPROVED') and r.departure_at<=now() then 'EXPIRED' else r.status end
$$;
create function public.visitor_detail_v1(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare r public.tenant_visitor_requests; rule_data jsonb;
begin
 select * into r from public.tenant_visitor_requests where id=p_id;
 if auth.uid() is null or public._tenant_actor() is distinct from true or r.id is null
   or not(r.tenant_user_id=auth.uid() or public._pv_owner_v1(r.property_id)) then raise exception 'Visitor request unavailable' using errcode='42501'; end if;
 select jsonb_build_object('visitorPolicy',visitor_policy,'overnightPolicy',overnight_guest_policy,'customRules',custom_rules) into rule_data from public.property_rules where property_id=r.property_id;
 return (to_jsonb(r)-'request_payload')||jsonb_build_object('effective_status',public._visitor_effective_status_v1(r),
 'overstay',r.status='CHECKED_IN' and r.departure_at<now(),'property_name',(select property_name from public.properties where id=r.property_id),
 'tenant_name',(select full_name from public.profiles where id=r.tenant_user_id),'room_number',(select room.room_number from public.tenant_bed_assignments a join public.property_beds b on b.id=a.bed_id
 join public.property_rooms room on room.id=b.room_id where a.stay_id=r.stay_id order by a.started_at desc,a.id desc limit 1),
 'rules',coalesce(rule_data,'{}')||jsonb_build_object('timing',(select to_jsonb(t) from public.property_service_timings t where property_id=r.property_id and service_code='VISITOR')),
 'events',coalesce((select jsonb_agg(to_jsonb(e)-'request_key' order by e.id) from public.tenant_visitor_events e where visitor_id=r.id),'[]'));
end $$;
create function public.visitor_create_v1(p_data jsonb,p_request_key uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.tenant_stays; r public.tenant_visitor_requests; photo uuid:=nullif(p_data->>'photo_id','')::uuid;
 arrival timestamptz:=nullif(p_data->>'arrival_at','')::timestamptz; departure timestamptz:=nullif(p_data->>'departure_at','')::timestamptz;
begin
 if auth.uid() is null or public._tenant_actor('TENANT') is distinct from true then raise exception 'Tenant account required' using errcode='42501'; end if;
 if p_request_key is null then raise exception 'Request key required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||p_request_key::text,0));
 select * into r from public.tenant_visitor_requests where tenant_user_id=auth.uid() and request_key=p_request_key;
 if found then
   if r.request_payload is distinct from p_data then raise exception 'Request key reused with different data'; end if;
   return public.visitor_detail_v1(r.id);
 end if;
 s:=public._pv_stay_v1();
 perform public._visitor_rules_v1(s.property_id,arrival,departure);
 if photo is not null then
   perform 1 from public.visitor_media where id=photo and actor_id=auth.uid() and stay_id=s.id and property_id=s.property_id and status='VERIFIED' for update;
   if not found or exists(select 1 from public.tenant_visitor_requests where photo_id=photo) then raise exception 'Visitor photo is unavailable'; end if;
 end if;
 insert into public.tenant_visitor_requests(property_id,stay_id,tenant_user_id,visitor_name,visitor_mobile,relationship,arrival_at,departure_at,purpose,photo_id,request_key,request_payload)
 values(s.property_id,s.id,s.user_id,btrim(p_data->>'visitor_name'),p_data->>'visitor_mobile',p_data->>'relationship',arrival,departure,btrim(p_data->>'purpose'),photo,p_request_key,p_data) returning * into r;
 insert into public.tenant_visitor_events(visitor_id,actor_id,event,request_key) values(r.id,auth.uid(),'REQUEST_CREATED',p_request_key);
 perform public._pv_notify_v1(r.property_id,(select owner_id from public.properties where id=r.property_id),'PG_OWNER','VISITOR',r.id,'REQUEST_CREATED','New Visitor Pass Request','A tenant has requested a visitor pass. Tap to review the visitor details and timing.');
 return public.visitor_detail_v1(r.id);
end $$;
create function public._visitor_credential_v1(p_id uuid) returns text
language sql stable security definer set search_path=pg_catalog,public,extensions as $$
 select 'pgbuddy-visitor:v1:'||r.id::text||':'||encode(extensions.hmac(convert_to(r.id::text||':'||r.property_id::text||':'||extract(epoch from r.departure_at)::text,'UTF8'),c.signing_key,'sha256'),'hex')
 from public.tenant_visitor_requests r join public.tenant_visitor_credentials c on c.visitor_id=r.id where r.id=p_id
$$;
create function public.visitor_pass_v1(p_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare detail jsonb;
begin
 detail:=public.visitor_detail_v1(p_id);
 if detail->>'effective_status'<>'APPROVED' then raise exception 'No active approved QR pass is available' using errcode='55000'; end if;
 return jsonb_build_object('record',detail,'credential',public._visitor_credential_v1(p_id),'server_time',clock_timestamp());
end $$;
create function public.owner_verify_visitor_qr_v1(p_property_id uuid,p_credential text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.tenant_visitor_requests; target uuid;
begin
 if not public._pv_owner_v1(p_property_id) then raise exception 'Property owner required' using errcode='42501'; end if;
 if p_credential is null or p_credential !~ '^pgbuddy-visitor:v1:[0-9a-f-]{36}:[0-9a-f]{64}$' then raise exception 'Invalid visitor QR'; end if;
 target:=split_part(p_credential,':',3)::uuid;
 perform 1 from public.properties where id=p_property_id for update;
 select * into r from public.tenant_visitor_requests where id=target for update;
 if r.id is null or p_credential is distinct from public._visitor_credential_v1(target) then raise exception 'Invalid visitor QR'; end if;
 if r.property_id<>p_property_id then raise exception 'This pass belongs to another property'; end if;
 if public._visitor_effective_status_v1(r)<>'APPROVED' then raise exception 'Pass is expired, revoked, cancelled or already used'; end if;
 if clock_timestamp()<r.arrival_at or clock_timestamp()>=r.departure_at then raise exception 'Pass is outside its approved visit window'; end if;
 perform public._pv_stay_v1(r.stay_id);
 return public.visitor_detail_v1(r.id); -- Read only. Owner must separately confirm check-in.
end $$;
create function public.visitor_transition_v1(p_id uuid,p_action text,p_request_key uuid,p_reason text default null,p_credential text default null) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public,extensions as $$
declare r public.tenant_visitor_requests; prior public.tenant_visitor_events; event_name text; title text; body text; recipient uuid; role_name text:='TENANT';
begin
 perform public.visitor_detail_v1(p_id);
 perform 1 from public.properties where id=(select property_id from public.tenant_visitor_requests where id=p_id) for update;
 select * into r from public.tenant_visitor_requests where id=p_id for update;
 if p_request_key is null or length(coalesce(p_reason,''))>2000 then raise exception 'Invalid action details'; end if;
 if p_action='CANCEL' then
   if r.tenant_user_id<>auth.uid() or public._tenant_actor('TENANT') is distinct from true then raise exception 'Host tenant required' using errcode='42501'; end if;
 else if not public._pv_owner_v1(r.property_id) then raise exception 'Property owner required' using errcode='42501'; end if; end if;
 select * into prior from public.tenant_visitor_events where visitor_id=r.id and request_key=p_request_key;
 if found then
   if prior.actor_id is distinct from auth.uid() or prior.detail is distinct from jsonb_build_object('action',p_action,'reason',p_reason) then raise exception 'Action key reused'; end if;
   return public.visitor_detail_v1(r.id);
 end if;
 recipient:=r.tenant_user_id;
 if p_action='APPROVE' and public._visitor_effective_status_v1(r)='PENDING' then
   perform public._pv_stay_v1(r.stay_id);
   perform public._visitor_rules_v1(r.property_id,r.arrival_at,r.departure_at);
   insert into public.tenant_visitor_credentials(visitor_id,signing_key) values(r.id,extensions.gen_random_bytes(32));
   update public.tenant_visitor_requests set status='APPROVED',approved_at=clock_timestamp(),approved_by=auth.uid(),updated_at=clock_timestamp() where id=r.id;
   event_name:='REQUEST_APPROVED'; title:='Visitor Pass Approved'; body:='Your visitor pass has been approved. Tap to view your QR pass.';
 elsif p_action='REJECT' and r.status='PENDING' then
   if length(btrim(coalesce(p_reason,'')))<3 then raise exception 'Rejection reason is required'; end if;
   update public.tenant_visitor_requests set status='REJECTED',rejected_at=clock_timestamp(),rejected_by=auth.uid(),rejection_reason=btrim(p_reason),updated_at=clock_timestamp() where id=r.id;
   event_name:='REQUEST_REJECTED'; title:='Visitor Request Rejected'; body:='Your visitor request was rejected. Tap to view the reason.';
 elsif p_action='CHECK_IN' and r.status='APPROVED' then
   if split_part(coalesce(p_credential,''),':',3)<>r.id::text then raise exception 'QR does not match this visitor'; end if;
   perform public.owner_verify_visitor_qr_v1(r.property_id,p_credential);
   update public.tenant_visitor_requests set status='CHECKED_IN',checked_in_at=clock_timestamp(),checked_in_by=auth.uid(),updated_at=clock_timestamp() where id=r.id;
   event_name:='CHECKED_IN'; title:='Your Visitor Has Arrived'; body:='Your visitor has checked in at the PG.';
 elsif p_action='CHECK_OUT' and r.status='CHECKED_IN' then
   update public.tenant_visitor_requests set status='CHECKED_OUT',checked_out_at=clock_timestamp(),checked_out_by=auth.uid(),updated_at=clock_timestamp() where id=r.id;
   event_name:='CHECKED_OUT'; title:='Visitor Checked Out'; body:='Your visitor has checked out of the PG.';
 elsif p_action='CANCEL' and r.status='PENDING' then
   update public.tenant_visitor_requests set status='CANCELLED',cancelled_at=clock_timestamp(),cancelled_by=auth.uid(),updated_at=clock_timestamp() where id=r.id;
   recipient:=(select owner_id from public.properties where id=r.property_id); role_name:='PG_OWNER';
   event_name:='REQUEST_CANCELLED'; title:='Visitor Request Cancelled'; body:='A tenant has cancelled their visitor request.';
 elsif p_action='REVOKE' and r.status='APPROVED' then
   if length(btrim(coalesce(p_reason,'')))<3 then raise exception 'Revocation reason is required'; end if;
   update public.tenant_visitor_requests set status='REVOKED',revoked_at=clock_timestamp(),revoked_by=auth.uid(),revocation_reason=btrim(p_reason),updated_at=clock_timestamp() where id=r.id;
   event_name:='PASS_REVOKED'; title:='Visitor Pass Revoked'; body:='Your unused visitor pass has been revoked. Tap to view details.';
 else raise exception 'Visitor status has changed or this action is not allowed' using errcode='55000'; end if;
 insert into public.tenant_visitor_events(visitor_id,actor_id,event,detail,request_key) values(r.id,auth.uid(),event_name,jsonb_build_object('action',p_action,'reason',p_reason),p_request_key);
 perform public._pv_notify_v1(r.property_id,recipient,role_name,'VISITOR',r.id,event_name,title,body);
 return public.visitor_detail_v1(r.id);
end $$;

create function public.pv_list_v1(p_kind text,p_property_id uuid default null,p_status text default 'ALL',p_search text default '',p_date date default null,p_offset integer default 0,p_limit integer default 20) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare owner_mode boolean:=p_property_id is not null; result jsonb;
begin
 if auth.uid() is null or public._tenant_actor() is distinct from true or (owner_mode and not public._pv_owner_v1(p_property_id))
   or (not owner_mode and public._tenant_actor('TENANT') is distinct from true) then raise exception 'Access denied' using errcode='42501'; end if;
 if p_limit is null or p_offset is null or p_limit not between 1 and 50 or p_offset<0 or length(coalesce(p_search,''))>120 then raise exception 'Invalid pagination or search'; end if;
 if p_kind='PARCEL' then
   with scope as (select r.*,u.full_name tenant_name,p.property_name from public.tenant_parcels r join public.profiles u on u.id=r.tenant_user_id join public.properties p on p.id=r.property_id
     where (owner_mode and r.property_id=p_property_id or not owner_mode and r.tenant_user_id=auth.uid())
     and (coalesce(p_search,'')='' or concat_ws(' ',r.reference,r.platform,r.custom_platform,r.description,r.tracking_id,u.full_name) ilike '%'||p_search||'%')),
   filtered as (select * from scope where p_status='ALL' or status=p_status or p_status='HISTORY' and status in ('COLLECTED','CANCELLED')),
   page as (select * from filtered order by created_at desc,id desc limit p_limit offset p_offset)
   select jsonb_build_object('totalCount',(select count(*) from filtered),
     'summary',jsonb_build_object('EXPECTED',(select count(*) from scope where status='EXPECTED'),'RECEIVED',(select count(*) from scope where status='RECEIVED'),'COLLECTED',(select count(*) from scope where status='COLLECTED')),
     'items',coalesce((select jsonb_agg(public.parcel_detail_v1(id) order by created_at desc,id desc) from page),'[]')) into result;
 elsif p_kind='VISITOR' then
   with scope as (select r.*,public._visitor_effective_status_v1(r) effective_status,u.full_name tenant_name from public.tenant_visitor_requests r join public.profiles u on u.id=r.tenant_user_id
     where (owner_mode and r.property_id=p_property_id or not owner_mode and r.tenant_user_id=auth.uid())
     and (p_date is null or timezone('Asia/Kolkata',r.arrival_at)::date=p_date)
     and (coalesce(p_search,'')='' or concat_ws(' ',r.reference,r.visitor_name,u.full_name) ilike '%'||p_search||'%')),
   filtered as (select * from scope where p_status='ALL' or effective_status=p_status or p_status='HISTORY' and effective_status in ('REJECTED','CHECKED_OUT','EXPIRED','CANCELLED','REVOKED')),
   page as (select * from filtered order by arrival_at desc,id desc limit p_limit offset p_offset)
   select jsonb_build_object('totalCount',(select count(*) from filtered),
     'summary',jsonb_build_object('PENDING',(select count(*) from scope where effective_status='PENDING'),'APPROVED',(select count(*) from scope where effective_status='APPROVED'),'REJECTED',(select count(*) from scope where effective_status='REJECTED'),
     'CHECKED_IN',(select count(*) from scope where effective_status='CHECKED_IN'),'CHECKED_OUT',(select count(*) from scope where effective_status='CHECKED_OUT')),
     'items',coalesce((select jsonb_agg(public.visitor_detail_v1(id) order by arrival_at desc,id desc) from page),'[]')) into result;
 else raise exception 'Invalid module'; end if;
 return result||jsonb_build_object('server_time',clock_timestamp());
end $$;
create function public.pv_owner_tenants_v1(p_property_id uuid,p_search text default '',p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
 if not public._pv_owner_v1(p_property_id) then raise exception 'Property owner required' using errcode='42501'; end if;
 if p_offset<0 or length(coalesce(p_search,''))>120 then raise exception 'Invalid search'; end if;
 return (with scope as (select s.id,s.user_id,u.full_name,
   (select r.room_number from public.tenant_bed_assignments a join public.property_beds b on b.id=a.bed_id join public.property_rooms r on r.id=b.room_id where a.stay_id=s.id and a.ended_at is null limit 1) room_number
   from public.tenant_stays s join public.profiles u on u.id=s.user_id where s.property_id=p_property_id and s.status='ACTIVE' and (coalesce(p_search,'')='' or u.full_name ilike '%'||p_search||'%'))
   select jsonb_build_object('totalCount',(select count(*) from scope),'items',coalesce((select jsonb_agg(to_jsonb(x)) from(select * from scope order by full_name,id limit 20 offset p_offset)x),'[]')));
end $$;


create function public.service_visitor_media_v1(p_actor uuid,p_action text,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare m public.visitor_media; s public.tenant_stays; pid uuid; ext text; token uuid; result jsonb;
begin
 if auth.role() is distinct from 'service_role' or p_actor is null or not exists(select 1 from public.profiles where id=p_actor and account_status='ACTIVE' and registration_status='COMPLETED') then raise exception 'Service and active actor required' using errcode='42501'; end if;
 if p_action='RESERVE' then
   if not exists(select 1 from public.user_roles where user_id=p_actor and role='TENANT') then raise exception 'Tenant required' using errcode='42501'; end if;
   select property_id into pid from public.tenant_stays where user_id=p_actor and status='ACTIVE';
   perform 1 from public.properties where id=pid and deleted_at is null for update;
   if not found then raise exception 'Eligible active stay required'; end if;
   select * into s from public.tenant_stays where user_id=p_actor and property_id=pid and status='ACTIVE' for update;
   if s.id is null then raise exception 'Active stay required'; end if;
   perform pg_advisory_xact_lock(hashtextextended(p_actor::text||(p_data->>'requestKey'),0));
   select * into m from public.visitor_media where actor_id=p_actor and request_key=(p_data->>'requestKey')::uuid;
   if found then
     if (m.sha256,m.mime,m.bytes,m.stay_id) is distinct from (p_data->>'sha256',p_data->>'mime',(p_data->>'bytes')::integer,s.id) then raise exception 'Upload key reused'; end if;
     return to_jsonb(m);
   end if;
   ext:=case p_data->>'mime' when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' end;
   if ext is null then raise exception 'Unsupported image type'; end if;
   m.id:=gen_random_uuid();
   insert into public.visitor_media(id,actor_id,property_id,stay_id,request_key,bucket,upload_key,object_key,mime,bytes,sha256,filename)
   values(m.id,p_actor,s.property_id,s.id,(p_data->>'requestKey')::uuid,p_data->>'bucket',
     'visitor-media/'||p_actor||'/'||m.id||'/uploads/'||m.id||'.'||ext,
     'visitor-media/'||p_actor||'/'||m.id||'/photos/'||m.id||'.'||ext,
     p_data->>'mime',(p_data->>'bytes')::integer,p_data->>'sha256',p_data->>'filename') returning * into m;
   return to_jsonb(m);
 elsif p_action='CLEANUP_CLAIM' then
   if not exists(select 1 from public.user_roles where user_id=p_actor and role='SUPER_ADMIN') or p_data->>'aal'<>'aal2' then raise exception 'MFA administrator required' using errcode='42501'; end if;
   if coalesce((p_data->>'orphanHours')::integer,0) not between 1 and 8760 then raise exception 'Configure visitor orphan retention hours'; end if;
   token:=gen_random_uuid();
   update public.visitor_media set status='DELETING',claim_token=token,claim_until=clock_timestamp()+interval '5 minutes'
   where id in(select v.id from public.visitor_media v where v.status<>'DELETED' and v.upload_expires_at<clock_timestamp()-interval '1 minute'
     and (v.claim_until is null or v.claim_until<clock_timestamp())
     and not exists(select 1 from public.tenant_visitor_requests r where r.photo_id=v.id)
     and (v.status in ('REMOVED','DELETING') or v.created_at<clock_timestamp()-make_interval(hours=>(p_data->>'orphanHours')::integer))
     order by v.created_at limit 30 for update skip locked);
   return coalesce((select jsonb_agg(to_jsonb(v)) from public.visitor_media v where claim_token=token),'[]');
 end if;
 -- Lock the parent first, matching request creation/attachment and lifecycle ordering.
 select property_id into pid from public.visitor_media where id=(p_data->>'mediaId')::uuid;
 perform 1 from public.properties where id=pid for update;
 select * into m from public.visitor_media where id=(p_data->>'mediaId')::uuid for update;
 if m.id is null then raise exception 'Photo unavailable'; end if;
 if p_action='READ' then
   if m.status<>'VERIFIED' or not(m.actor_id=p_actor or exists(select 1 from public.tenant_visitor_requests r join public.properties p on p.id=r.property_id
      join public.user_roles ur on ur.user_id=p.owner_id and ur.role='OWNER' where r.photo_id=m.id and p.owner_id=p_actor)) then raise exception 'Photo access denied' using errcode='42501'; end if;
   return to_jsonb(m);
 elsif p_action='CLEANUP_COMPLETE' then
   if not exists(select 1 from public.user_roles where user_id=p_actor and role='SUPER_ADMIN') or p_data->>'aal'<>'aal2' then raise exception 'MFA administrator required' using errcode='42501'; end if;
   if m.status='DELETING' and m.claim_token=(p_data->>'token')::uuid and not exists(select 1 from public.tenant_visitor_requests where photo_id=m.id) then
     update public.visitor_media set status='DELETED',claim_token=null,claim_until=null where id=m.id;
   else raise exception 'Cleanup lease changed'; end if;
   return jsonb_build_object('deleted',true);
 end if;
 if m.actor_id<>p_actor then raise exception 'Photo access denied' using errcode='42501'; end if;
 if p_action='REMOVE' then
   if exists(select 1 from public.tenant_visitor_requests where photo_id=m.id) then raise exception 'Attached visitor photo must be retained with its history'; end if;
   if m.status in ('DELETED','REMOVED','DELETING') then return to_jsonb(m); end if;
   if m.status='FINALIZING' and m.claim_until>clock_timestamp() then raise exception 'Photo confirmation is still processing'; end if;
   update public.visitor_media set status='REMOVED',removed_at=clock_timestamp(),claim_token=null,claim_until=null where id=m.id returning * into m;
 elsif p_action='BEGIN' then
   if m.status='VERIFIED' then return to_jsonb(m); end if;
   if m.status not in ('PENDING','FINALIZING') or (m.status='FINALIZING' and m.claim_until>clock_timestamp()) then raise exception 'Photo is unavailable or being confirmed'; end if;
   if not exists(select 1 from public.tenant_stays st join public.properties p on p.id=st.property_id where st.id=m.stay_id and st.user_id=p_actor and st.status='ACTIVE' and p.deleted_at is null) then raise exception 'Stay no longer eligible'; end if;
   update public.visitor_media set status='FINALIZING',claim_token=gen_random_uuid(),claim_until=clock_timestamp()+interval '5 minutes' where id=m.id returning * into m;
 elsif p_action='COMPLETE' then
   if m.status='VERIFIED' then return to_jsonb(m); end if;
   if m.status<>'FINALIZING' or m.claim_token is distinct from (p_data->>'token')::uuid or m.claim_until<=clock_timestamp() then raise exception 'Photo confirmation lease expired'; end if;
   update public.visitor_media set status='VERIFIED',verified_at=clock_timestamp(),claim_token=null,claim_until=null where id=m.id returning * into m;
 elsif p_action='FAIL' then
   update public.visitor_media set status='PENDING',claim_token=null,claim_until=null where id=m.id and claim_token=(p_data->>'token')::uuid and status='FINALIZING' returning * into m;
 else raise exception 'Invalid media action'; end if;
 return to_jsonb(m);
end $$;

-- Preserve pending-operation history and invalidate unused passes at real checkout.
-- Checked-in visitors and received parcels remain resolvable by the original owner.
create function public._pv_stay_closed_v1() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.tenant_visitor_requests;
begin
 if old.status='ACTIVE' and new.status<>'ACTIVE' then
   for r in select * from public.tenant_visitor_requests where stay_id=new.id and status in ('PENDING','APPROVED') for update loop
     update public.tenant_visitor_requests set status=case when r.status='PENDING' then 'CANCELLED' else 'REVOKED' end,
       cancelled_at=case when r.status='PENDING' then clock_timestamp() end,cancelled_by=case when r.status='PENDING' then auth.uid() end,
       revoked_at=case when r.status='APPROVED' then clock_timestamp() end,revoked_by=case when r.status='APPROVED' then auth.uid() end,
       revocation_reason='HOST_STAY_ENDED',updated_at=clock_timestamp() where id=r.id;
     insert into public.tenant_visitor_events(visitor_id,actor_id,event,detail) values(r.id,auth.uid(),'HOST_STAY_ENDED',jsonb_build_object('previousStatus',r.status));
     perform public._pv_notify_v1(r.property_id,r.tenant_user_id,'TENANT','VISITOR',r.id,'PASS_REVOKED','Visitor Pass Unavailable','Your unused visitor request is no longer valid because the host stay has ended.');
   end loop;
 end if;
 return new;
end $$;
create trigger pv_stay_closed after update of status on public.tenant_stays for each row execute function public._pv_stay_closed_v1();
create function public._pv_property_removed_v1() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.tenant_parcels;
begin
 if old.permanently_deleted_at is null and new.permanently_deleted_at is not null then
   for r in select * from public.tenant_parcels where property_id=new.id and status='EXPECTED' for update loop
     update public.tenant_parcels set status='CANCELLED',cancelled_at=clock_timestamp(),cancelled_by=auth.uid(),updated_at=clock_timestamp() where id=r.id;
     insert into public.tenant_parcel_events(parcel_id,actor_id,event,detail) values(r.id,auth.uid(),'PROPERTY_REMOVED',jsonb_build_object('reason','ADMIN_PROPERTY_DELETION'));
     perform public._pv_notify_v1(r.property_id,r.tenant_user_id,'TENANT','PARCEL',r.id,'REQUEST_CANCELLED','Parcel Request Cancelled','Your expected parcel request was cancelled because the property was removed.');
   end loop;
 end if;
 return new;
end $$;
create trigger pv_property_removed before update of permanently_deleted_at on public.properties for each row execute function public._pv_property_removed_v1();
-- No deletions of business history or signing credentials through client APIs.
create function public._pv_history_immutable_v1() returns trigger language plpgsql set search_path=pg_catalog as $$begin raise exception 'Operational history is immutable'; end $$;
create trigger parcel_events_immutable before update or delete on public.tenant_parcel_events for each row execute function public._pv_history_immutable_v1();
create trigger visitor_events_immutable before update or delete on public.tenant_visitor_events for each row execute function public._pv_history_immutable_v1();

alter function public.notification_deep_link_resolve_v1(uuid) rename to _notification_deep_link_before_pv_v1;
revoke all on function public._notification_deep_link_before_pv_v1(uuid) from public,anon,authenticated;
create function public.notification_deep_link_resolve_v1(p_notification_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare n public.app_notifications; detail jsonb; route text;
begin
 if auth.uid() is null or public._tenant_actor() is distinct from true then raise exception 'Active account required' using errcode='42501'; end if;
 select * into n from public.app_notifications where id=p_notification_id and user_id=auth.uid();
 if n.id is null then raise exception 'Notification unavailable' using errcode='42501'; end if;
 if n.category='PARCEL' then
   detail:=public.parcel_detail_v1(n.reference_id);
   route:=case when n.target_role='TENANT' then '/tenant/parcels/' else '/owner/parcels/' end||n.reference_id::text;
 elsif n.category='VISITOR' then
   detail:=public.visitor_detail_v1(n.reference_id);
   route:=case when n.target_role='TENANT' then '/tenant/visitors/' else '/owner/visitors/' end||n.reference_id::text;
   if n.target_role='TENANT' and n.event_type='REQUEST_APPROVED' and detail->>'effective_status'='APPROVED' then route:=route||'/pass'; end if;
 else return public._notification_deep_link_before_pv_v1(p_notification_id); end if;
 return jsonb_build_object('route',route);
end $$;

do $$ declare f record; begin
 for f in select p.oid::regprocedure signature,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
 and (p.proname like '\_pv\_%' escape '\' or p.proname in ('_visitor_rules_v1','_visitor_effective_status_v1','_visitor_credential_v1','parcel_detail_v1','parcel_create_v1','parcel_transition_v1','visitor_detail_v1','visitor_create_v1','visitor_pass_v1','owner_verify_visitor_qr_v1','visitor_transition_v1','pv_list_v1','pv_owner_tenants_v1','service_visitor_media_v1','notification_deep_link_resolve_v1')) loop
 execute format('revoke all on function %s from public,anon,authenticated,service_role',f.signature);
 if f.proname='service_visitor_media_v1' then execute format('grant execute on function %s to service_role',f.signature);
 elsif left(f.proname,1)<>'_' then execute format('grant execute on function %s to authenticated',f.signature); end if;
 end loop;
end $$;
notify pgrst,'reload schema';
commit;
