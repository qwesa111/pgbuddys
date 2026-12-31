import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '../node_modules/.m43-test-tools/node_modules/@electric-sql/pglite/dist/index.js';
// Isolated PostgreSQL fixture; hosted schema and services are never contacted.
const db = new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role; create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('aal',current_setting('test.aal',true))$$;
create function auth.role() returns text language sql stable as $$select current_setting('test.role',true)$$;
create table profiles(id uuid primary key,full_name text,account_status text default 'ACTIVE',registration_status text default 'COMPLETED');
create table user_roles(user_id uuid references profiles(id),role text);
create table owner_profiles(user_id uuid references profiles(id));
create table properties(id uuid primary key,owner_id uuid references profiles(id),property_name text,property_code text,property_category text,
 deleted_at timestamptz,listing_status text,publication_status text,approval_status text,approved_revision_id uuid,pending_revision_id uuid,draft_revision_id uuid,
 qr_status text,qr_token text,qr_object_key text,qr_claim_expires_at timestamptz,updated_at timestamptz);
create table property_locations(property_id uuid references properties(id),verification_status text,complete_address text,city text,locality text);
create table property_floors(id uuid primary key,property_id uuid references properties(id),name text,floor_number integer,active boolean default true,archived_at timestamptz);
create table property_sharing_types(id uuid primary key,property_id uuid references properties(id),name text,capacity integer,active boolean default true,archived_at timestamptz);
create table property_rooms(id uuid primary key,property_id uuid references properties(id),floor_id uuid,sharing_type_id uuid,room_number text,name text,status text default 'ACTIVE',archived_at timestamptz);
create table property_beds(id uuid primary key,property_id uuid references properties(id),room_id uuid,floor_id uuid,sharing_type_id uuid,code text,label text,status text,archived_at timestamptz,effective_daily_rent numeric,effective_monthly_rent numeric);
create view _property_bed_pricing as select * from property_beds;
create table tenant_onboardings(id uuid primary key,property_id uuid references properties(id),user_id uuid references profiles(id),status text,full_name text,rejection_reason text,reviewed_by uuid,reviewed_at timestamptz,updated_at timestamptz);
create table tenant_stays(id uuid primary key,onboarding_id uuid references tenant_onboardings(id),property_id uuid references properties(id),user_id uuid references profiles(id),status text,joining_date date,stay_type text,planned_checkout date,days integer,stay_type_effective_date date,security_deposit numeric,ended_at timestamptz,actual_checkout_date date,agreed_rent numeric);
create unique index one_active_stay on tenant_stays(user_id) where status='ACTIVE';
create table tenant_bed_assignments(id uuid primary key,property_id uuid references properties(id),stay_id uuid references tenant_stays(id),bed_id uuid references property_beds(id),started_at timestamptz default now(),ended_at timestamptz);
create table bed_reservations(id uuid primary key,property_id uuid references properties(id),bed_id uuid references property_beds(id),onboarding_id uuid references tenant_onboardings(id),joining_date date,checkout_date date,status text,updated_at timestamptz,cancelled_at timestamptz,activated_at timestamptz);
create table tenant_billing_agreements(id uuid primary key,property_id uuid references properties(id),stay_id uuid references tenant_stays(id),status text,updated_by uuid,updated_at timestamptz);
create table tenant_rent_invoices(id uuid primary key,property_id uuid references properties(id),stay_id uuid references tenant_stays(id),invoice_amount numeric,lifecycle_status text);
create table tenant_rent_payments(id uuid primary key,property_id uuid references properties(id),stay_id uuid references tenant_stays(id),amount numeric,receipt_number text,media_id uuid,reversed_at timestamptz);
create table tenant_payment_allocations(id uuid primary key,payment_id uuid references tenant_rent_payments(id),invoice_id uuid references tenant_rent_invoices(id),amount numeric);
create table tenant_payment_media(id uuid primary key,property_id uuid references properties(id),object_key text);
create table tenant_billing_events(id bigint generated always as identity primary key,property_id uuid references properties(id),stay_id uuid references tenant_stays(id),actor_id uuid,event text,detail jsonb);
create table tenant_onboarding_events(id bigint generated always as identity primary key,onboarding_id uuid references tenant_onboardings(id),actor_id uuid,event text,detail jsonb);
create table tenant_transfer_requests(id uuid primary key,property_id uuid references properties(id),status text,execution_result jsonb default '{}',updated_at timestamptz);
create table tenant_stay_conversion_requests(id uuid primary key,property_id uuid references properties(id),status text,execution_details jsonb default '{}',updated_at timestamptz);
create table tenant_checkout_requests(id uuid primary key,property_id uuid references properties(id),stay_id uuid references tenant_stays(id),tenant_user_id uuid,status text,cancelled_at timestamptz,updated_at timestamptz,requested_checkout_date date,rejection_reason text,submitted_at timestamptz);
create table tenant_checkout_audit_events(id bigint generated always as identity primary key,checkout_request_id uuid references tenant_checkout_requests(id),property_id uuid,stay_id uuid,tenant_user_id uuid,actor_id uuid,event text,previous_status text,new_status text,detail jsonb);
create table property_status_history(id bigint generated always as identity primary key,property_id uuid references properties(id),actor_user_id uuid,action_type text,previous_status text,new_status text,reason text);
create table app_notifications(property_id uuid references properties(id),event_type text,priority text,id uuid primary key default gen_random_uuid(),user_id uuid references profiles(id),target_role text,title text,body text,route text,category text,reference_type text,reference_id uuid);
create unique index app_notifications_retry_unique on app_notifications(user_id,target_role,title,reference_type,reference_id) where reference_type is not null and reference_id is not null;
create table property_photos(id uuid primary key,property_id uuid references properties(id),upload_status text,upload_expires_at timestamptz,finalization_claim_token uuid,finalization_claimed_at timestamptz,cleanup_claim_token uuid,cleanup_claimed_at timestamptz);
create table property_revision_publications(id uuid primary key,property_id uuid references properties(id),status text);
create table property_revisions(id uuid primary key,property_id uuid references properties(id));
create function _tenant_actor(p_role text default null) returns boolean language sql stable as $$select exists(select 1 from profiles p join user_roles r on r.user_id=p.id where p.id=auth.uid() and p.account_status='ACTIVE' and p.registration_status='COMPLETED' and (p_role is null or r.role=p_role))$$;
create function _property_delete_media_manifest(uuid) returns jsonb language sql as $$select '[]'::jsonb$$;
create function admin_prepare_property_permanent_delete_v1(uuid,text) returns void language sql as $$select$$;
create function service_complete_property_permanent_delete_v1(uuid,uuid,text) returns void language sql as $$select$$;
create function _bed_reservation_overlaps_v1(uuid,date,date,uuid) returns boolean language sql as $$select false$$;
create function _bed_reservation_conflict_v1(uuid,date,date,uuid) returns boolean language sql as $$select false$$;
create function _bed_transfer_overlaps_v1(uuid,date,date) returns boolean language sql as $$select false$$;
create function _bed_next_available_date_v1(uuid,date) returns date language sql as $$select $2$$;
`);

const original = readFileSync('supabase/migrations/20261215000000_property_archive_and_admin_delete.sql','utf8');
await db.exec(original.slice(original.indexOf('create table'),original.indexOf('create or replace function')));
await db.exec(readFileSync('supabase/migrations/20270201000000_admin_property_archive_and_safe_permanent_deletion.sql','utf8'));
await db.exec(`
create table property_rules(property_id uuid primary key references properties(id),visitor_policy text,overnight_guest_policy text,custom_rules jsonb default '[]');
create table property_service_timings(property_id uuid references properties(id),service_code text,timing_mode text,start_time time,end_time time,schedule jsonb default '{}',primary key(property_id,service_code));
create function notification_deep_link_resolve_v1(uuid) returns jsonb language sql as $$select '{"route":"/tenant/notifications"}'::jsonb$$;
create schema extensions;
-- PGlite fixture substitutes for unavailable pgcrypto extension. This tests protocol
-- binding and authorization only; production uses pgcrypto HMAC and CSPRNG.
create function extensions.gen_random_bytes(integer) returns bytea language sql volatile as $$select decode(replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-',''),'hex')$$;
create function extensions.hmac(bytea,bytea,text) returns bytea language sql immutable as $$select sha256($1||$2)$$;
`);
await db.exec(readFileSync('supabase/migrations/20270206000000_parcels_and_visitor_passes.sql','utf8'));
await db.exec(readFileSync('supabase/migrations/20270207000000_parcel_visitor_mfa_overnight_media_cleanup.sql','utf8'));
const one=async(sql,args=[]) => (await db.query(sql,args)).rows[0];
const call=async(name,args=[]) => (await one(`select ${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) v`,args)).v;
const owner=crypto.randomUUID(),tenant=crypto.randomUUID(),stranger=crypto.randomUUID(),admin=crypto.randomUUID(),property=crypto.randomUUID(),stay=crypto.randomUUID();
await db.query("insert into profiles(id,full_name) values($1,'Owner'),($2,'Tenant'),($3,'Stranger'),($4,'Admin')",[owner,tenant,stranger,admin]);
await db.query("insert into user_roles values($1,'OWNER'),($2,'TENANT'),($3,'OWNER'),($4,'SUPER_ADMIN')",[owner,tenant,stranger,admin]);
await db.query('insert into owner_profiles values($1)',[owner]);
await db.query("insert into properties(id,owner_id,property_name,property_code,approval_status) values($1,$2,'Visitor Test PG','PV-TEST','APPROVED')",[property,owner]);
await db.query("insert into tenant_stays(id,property_id,user_id,status,joining_date) values($1,$2,$3,'ACTIVE',current_date-30)",[stay,property,tenant]);
const actor=async(id,role='authenticated')=>db.query("select set_config('test.uid',$1,false),set_config('test.role',$2,false),set_config('test.aal','aal2',false)",[id,role]);
await actor(tenant);
const today=(await one("select timezone('Asia/Kolkata',now())::date::text d")).d;
const requestKey=crypto.randomUUID();
const parcelData={platform:'Amazon',description:'Mobile charger',expected_date:today};
const parcel=await call('parcel_create_v1',[parcelData,requestKey,null]);
assert.equal(parcel.status,'EXPECTED'); assert.equal(parcel.tenant_user_id,tenant);
assert.equal((await call('parcel_create_v1',[parcelData,requestKey,null])).id,parcel.id);
await assert.rejects(call('parcel_create_v1',[{...parcelData,description:'Different'},requestKey,null]),/key reused/);
await assert.rejects(call('parcel_transition_v1',[parcel.id,'RECEIVE',crypto.randomUUID(),null,null]),/owner required/);
await actor(stranger); await assert.rejects(call('parcel_detail_v1',[parcel.id]),/unavailable/);
await actor(owner);
await assert.rejects(call('parcel_transition_v1',[parcel.id,'COLLECT',crypto.randomUUID(),null,null]),/transition/);
const receiveKey=crypto.randomUUID();
assert.equal((await call('parcel_transition_v1',[parcel.id,'RECEIVE',receiveKey,'At reception',null])).status,'RECEIVED');
assert.equal((await call('parcel_transition_v1',[parcel.id,'RECEIVE',receiveKey,'At reception',null])).status,'RECEIVED');
await assert.rejects(call('parcel_transition_v1',[parcel.id,'RECEIVE',crypto.randomUUID(),null,null]),/transition/);
assert.equal((await call('parcel_transition_v1',[parcel.id,'COLLECT',crypto.randomUUID(),'Handed over',null])).status,'COLLECTED');
const independentlyReceived=await call('parcel_create_v1',[{platform:'Courier',description:'Owner received parcel'},crypto.randomUUID(),stay]);
assert.equal(independentlyReceived.source,'OWNER');assert.equal(independentlyReceived.events[0].event,'RECEIVED');
assert.equal(independentlyReceived.events.some(e=>e.event==='REQUEST_SENT'),false);
await actor(tenant);
const times=await one("select (now()-interval '1 minute')::text arrival,(now()+interval '1 hour')::text departure");
const visitorData={visitor_name:'Rahul Kumar',visitor_mobile:'+919876543210',relationship:'Friend',purpose:'Personal visit',arrival_at:times.arrival,departure_at:times.departure};
const visitor=await call('visitor_create_v1',[visitorData,crypto.randomUUID()]);
assert.equal(visitor.status,'PENDING');
await assert.rejects(call('visitor_pass_v1',[visitor.id]),/No active approved/);
await assert.rejects(call('visitor_transition_v1',[visitor.id,'APPROVE',crypto.randomUUID(),null,null]),/owner required/);
await actor(owner);
const approved=await call('visitor_transition_v1',[visitor.id,'APPROVE',crypto.randomUUID(),null,null]);assert.equal(approved.status,'APPROVED');
const pass=await call('visitor_pass_v1',[visitor.id]);assert.match(pass.credential,/^pgbuddy-visitor:v1:/);
assert.equal(pass.credential.includes('9876543210'),false);
assert.equal((await call('owner_verify_visitor_qr_v1',[property,pass.credential])).status,'APPROVED');
assert.equal((await call('visitor_detail_v1',[visitor.id])).checked_in_at,null);
const checkedIn=await call('visitor_transition_v1',[visitor.id,'CHECK_IN',crypto.randomUUID(),null,pass.credential]);assert.equal(checkedIn.status,'CHECKED_IN');
await assert.rejects(call('owner_verify_visitor_qr_v1',[property,pass.credential]),/already used/);
await assert.rejects(call('visitor_transition_v1',[visitor.id,'CHECK_IN',crypto.randomUUID(),null,pass.credential]),/not allowed/);
assert.equal((await call('visitor_transition_v1',[visitor.id,'CHECK_OUT',crypto.randomUUID(),null,null])).status,'CHECKED_OUT');
await actor(tenant);
const rejected=await call('visitor_create_v1',[visitorData,crypto.randomUUID()]);
await actor(owner);
await assert.rejects(call('visitor_transition_v1',[rejected.id,'REJECT',crypto.randomUUID(),'',null]),/reason/);
assert.equal((await call('visitor_transition_v1',[rejected.id,'REJECT',crypto.randomUUID(),'Visitor timing not permitted',null])).rejection_reason,'Visitor timing not permitted');
assert.equal((await one('select count(*)::int n from tenant_visitor_credentials where visitor_id=$1',[rejected.id])).n,0);
const notification=await one("select id from app_notifications where user_id=$1 and reference_id=$2 and event_type='REQUEST_REJECTED'",[tenant,rejected.id]);
await actor(tenant);
assert.equal((await call('notification_deep_link_resolve_v1',[notification.id])).route,`/tenant/visitors/${rejected.id}`);
assert.equal((await call('pv_list_v1',['PARCEL',null,'ALL','',null,0,20])).summary.COLLECTED,1);
await db.query("insert into property_rules(property_id,visitor_policy,overnight_guest_policy) values($1,'NOT_ALLOWED','NOT_ALLOWED')",[property]);
await assert.rejects(call('visitor_create_v1',[visitorData,crypto.randomUUID()]),/does not permit/);
await db.query("update property_rules set visitor_policy='ALLOWED' where property_id=$1",[property]);
await db.query("update property_rules set overnight_guest_policy='ALLOWED' where property_id=$1",[property]);
await db.query(
  "insert into property_service_timings(property_id,service_code,timing_mode,schedule) values($1,'VISITOR','CUSTOM',$2)",
  [property, {
    mon: { available: true, start: '22:00', end: '06:00' },
    tue: { available: false, start: '', end: '' },
    wed: { available: false, start: '', end: '' },
    thu: { available: false, start: '', end: '' },
    fri: { available: false, start: '', end: '' },
    sat: { available: false, start: '', end: '' },
    sun: { available: false, start: '', end: '' },
  }],
);
const overnightWindow = await one(`
  select
    ((date_trunc('week',timezone('Asia/Kolkata',now())) + interval '7 days' + time '22:00')
      at time zone 'Asia/Kolkata') arrival,
    ((date_trunc('week',timezone('Asia/Kolkata',now())) + interval '8 days' + time '01:00')
      at time zone 'Asia/Kolkata') departure
`);
assert.equal(
  (await call('_visitor_rules_v1',[property,overnightWindow.arrival,overnightWindow.departure])).approvalRequired,
  true,
  'Tuesday early morning visit should match Monday overnight timing',
);
await db.query("delete from property_service_timings where property_id=$1 and service_code='VISITOR'",[property]);
await actor(admin);
await db.query("select set_config('test.role','service_role',false)");
await assert.rejects(
  call('service_visitor_media_v1',[admin,'CLEANUP_CLAIM',{aal:null,orphanHours:24}]),
  /MFA administrator required/,
  'null MFA assurance must not authorize cleanup',
);
assert.deepEqual(
  await call('service_visitor_media_v1',[null,'CLEANUP_CLAIM',{scheduler:true,orphanHours:24}]),
  [],
  'secret-authenticated scheduler path should claim no rows in an empty fixture',
);
const attachedMediaId=crypto.randomUUID(),orphanMediaId=crypto.randomUUID();
await db.query(`
  insert into visitor_media(
    id,actor_id,property_id,stay_id,request_key,bucket,upload_key,object_key,mime,bytes,sha256,filename,status,
    upload_expires_at,created_at,verified_at
  ) values
    ($1,$3,$4,$5,$6,'private-visitor',$7,$8,'image/jpeg',1,repeat('a',64),'attached.jpg','VERIFIED',now()-interval '2 minutes',now()-interval '2 hours',now()),
    ($2,$3,$4,$5,$9,'private-visitor',$10,$11,'image/jpeg',1,repeat('b',64),'orphan.jpg','PENDING',now()-interval '2 minutes',now()-interval '2 hours',null)
`,[
  attachedMediaId,orphanMediaId,tenant,property,stay,crypto.randomUUID(),
  `visitor-media/${tenant}/${attachedMediaId}/uploads/${attachedMediaId}.jpg`,
  `visitor-media/${tenant}/${attachedMediaId}/photos/${attachedMediaId}.jpg`,
  crypto.randomUUID(),
  `visitor-media/${tenant}/${orphanMediaId}/uploads/${orphanMediaId}.jpg`,
  `visitor-media/${tenant}/${orphanMediaId}/photos/${orphanMediaId}.jpg`,
]);
await db.query('update tenant_visitor_requests set photo_id=$1 where id=$2',[attachedMediaId,visitor.id]);
const claimedMedia=await call('service_visitor_media_v1',[null,'CLEANUP_CLAIM',{scheduler:true,orphanHours:1}]);
assert.deepEqual(
  claimedMedia.map((item)=>[item.id,item.cleanup_scope]).sort((a,b)=>a[0].localeCompare(b[0])),
  [[attachedMediaId,'STAGING'],[orphanMediaId,'OBJECTS']].sort((a,b)=>a[0].localeCompare(b[0])),
  'attached verified history must only claim staging media while abandoned uploads claim both objects',
);
for(const media of claimedMedia) {
  await call('service_visitor_media_v1',[null,'CLEANUP_COMPLETE',{
    scheduler:true,mediaId:media.id,token:media.claim_token,cleanupScope:media.cleanup_scope,
  }]);
}
assert.equal((await one('select status from visitor_media where id=$1',[attachedMediaId])).status,'VERIFIED');
assert.equal((await one('select staging_deleted_at is not null deleted from visitor_media where id=$1',[attachedMediaId])).deleted,true);
assert.equal((await one('select status from visitor_media where id=$1',[orphanMediaId])).status,'DELETED');
await actor(tenant);
const unused=await call('visitor_create_v1',[visitorData,crypto.randomUUID()]);
await actor(owner);await call('visitor_transition_v1',[unused.id,'APPROVE',crypto.randomUUID(),null,null]);
const unusedPass=await call('visitor_pass_v1',[unused.id]);
await db.query("update tenant_stays set status='ENDED' where id=$1",[stay]);
assert.equal((await call('visitor_detail_v1',[unused.id])).status,'REVOKED');
await assert.rejects(call('owner_verify_visitor_qr_v1',[property,unusedPass.credential]),/revoked/);
// Received parcels remain resolvable after checkout.
assert.equal((await call('parcel_transition_v1',[independentlyReceived.id,'COLLECT',crypto.randomUUID(),null,null])).status,'COLLECTED');
await actor(tenant);await assert.rejects(call('visitor_create_v1',[visitorData,crypto.randomUUID()]),/active PG stay/);
assert.equal((await one("select has_table_privilege('authenticated','tenant_visitor_credentials','SELECT') allowed")).allowed,false);
assert.equal((await one("select has_function_privilege('authenticated','_visitor_credential_v1(uuid)','EXECUTE') allowed")).allowed,false);
assert.equal((await one("select has_function_privilege('anon','parcel_detail_v1(uuid)','EXECUTE') allowed")).allowed,false);
await db.close();
console.log('Parcel and visitor PostgreSQL transition/authorization tests passed.');
