-- TEST FIXTURE ONLY. Run only in a new, disposable local PostgreSQL database.
-- Defines the established contracts needed by the deposit migration; this is
-- not a replacement for staging reconciliation or full migration integration.
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to authenticated,service_role;
grant execute on function auth.uid() to authenticated,service_role;
create table public.profiles(id uuid primary key,full_name text,account_status text default 'ACTIVE',registration_status text default 'COMPLETED');
create table public.user_roles(user_id uuid,role text);
create table public.properties(id uuid primary key,owner_id uuid,property_name text);
create table public.tenant_onboardings(id uuid primary key,full_name text,mobile text);
create table public.tenant_stays(id uuid primary key,property_id uuid,onboarding_id uuid,user_id uuid,status text default 'ACTIVE',security_deposit numeric(12,2),joining_date date default current_date-90,actual_checkout_date date,terms jsonb default '{}',unique(id,property_id));
create table public.tenant_bed_assignments(id uuid primary key default gen_random_uuid(),stay_id uuid,property_id uuid);
create table public.tenant_media(id uuid primary key,onboarding_id uuid,category text,status text,created_at timestamptz default now());
create table public.property_rules(property_id uuid primary key,deposit_refund_period_days integer);
create table public.tenant_checkout_requests(id uuid primary key,stay_id uuid,property_id uuid,status text default 'PENDING',approve_idempotency_key text,approval_payload jsonb);
create table public.app_notifications(id uuid primary key default gen_random_uuid(),user_id uuid,target_role text check(target_role in ('TENANT','PG_OWNER','SUPER_ADMIN','ALL')),title text,body text,route text,category text,reference_type text,reference_id uuid,unique(user_id,target_role,title,reference_type,reference_id));
create function public._tenant_actor(p_role text default null) returns boolean language sql stable security definer as $$
 select exists(select 1 from profiles p join user_roles r on r.user_id=p.id where p.id=auth.uid() and p.account_status='ACTIVE' and p.registration_status='COMPLETED' and (p_role is null or r.role=p_role)) $$;
-- Stub enforces the inspected locking, authorization and replay contract.
create function public.owner_checkout_request_approve_v1(p_request_id uuid,p_actual_checkout_date date default null,p_owner_remarks text default null,p_idempotency_key text default null)
returns jsonb language plpgsql security definer as $$ declare r tenant_checkout_requests; p properties; payload jsonb; begin
 select * into r from tenant_checkout_requests where id=p_request_id;
 select * into p from properties where id=r.property_id for no key update;
 if not _tenant_actor('OWNER') or p.owner_id<>auth.uid() then raise exception 'Checkout access denied'; end if;
 select * into r from tenant_checkout_requests where id=p_request_id for update;
 payload:=jsonb_build_object('date',p_actual_checkout_date,'remarks',p_owner_remarks);
 if r.status='APPROVED' then
 if r.approve_idempotency_key=p_idempotency_key and r.approval_payload<>payload then raise exception 'Checkout payload mismatch'; end if;
 else
 update tenant_stays set status='ENDED',actual_checkout_date=p_actual_checkout_date where id=r.stay_id;
 update tenant_checkout_requests set status='APPROVED',approve_idempotency_key=p_idempotency_key,approval_payload=payload where id=r.id;
 end if;
 return jsonb_build_object('requestId',r.id,'status','APPROVED','bedReleased',true); end $$;

insert into profiles(id,full_name) values
 ('00000000-0000-0000-0000-000000000001','Owner'),('00000000-0000-0000-0000-000000000002','Tenant'),
 ('00000000-0000-0000-0000-000000000003','Other Owner'),('00000000-0000-0000-0000-000000000004','Other Tenant');
insert into user_roles values ('00000000-0000-0000-0000-000000000001','OWNER'),('00000000-0000-0000-0000-000000000002','TENANT'),('00000000-0000-0000-0000-000000000003','OWNER'),('00000000-0000-0000-0000-000000000004','TENANT');
insert into properties values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','Test PG'),('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003','Other PG');
insert into tenant_onboardings values ('30000000-0000-0000-0000-000000000001','Tenant','9876543210');
insert into tenant_stays(id,property_id,onboarding_id,user_id,security_deposit) select
 ('20000000-0000-0000-0000-00000000000'||n)::uuid,'10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 case n when 2 then 0 when 3 then null else 5000 end from generate_series(1,5) n;
insert into property_rules values ('10000000-0000-0000-0000-000000000001',7);
insert into tenant_checkout_requests(id,stay_id,property_id) values ('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001');
