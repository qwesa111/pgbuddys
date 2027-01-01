-- Run after fixture + new migration, in the disposable local database only.
begin;
create function pg_temp.expect_failure(command text) returns void language plpgsql as $$
declare failed boolean:=false; begin begin execute command; exception when others then failed:=true; end;
 if not failed then raise exception 'Expected rejection: %',command; end if; end $$;
do $$ begin
 assert (select count(*) from tenant_security_deposit_transactions)=0,'Backfill must never invent payments';
 assert (select reconciliation_required from tenant_security_deposits where stay_id='20000000-0000-0000-0000-000000000001');
 assert not (select reconciliation_required from tenant_security_deposits where stay_id='20000000-0000-0000-0000-000000000002');
 assert (select agreed is null from tenant_security_deposits where stay_id='20000000-0000-0000-0000-000000000003');
 assert not has_table_privilege('authenticated','tenant_security_deposit_transactions','INSERT');
 assert not has_function_privilege('authenticated','service_security_deposit_media_v1(uuid,text,jsonb)','EXECUTE');
 assert not has_function_privilege('anon','security_deposit_detail_v1(uuid)','EXECUTE');
 assert not has_function_privilege('authenticated','_security_deposit_lock_v1(uuid)','EXECUTE');
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
select pg_temp.expect_failure($q$select owner_security_deposit_record_v1('20000000-0000-0000-0000-000000000001','COLLECTION',100,'CASH',current_date,gen_random_uuid())$q$);
select pg_temp.expect_failure($q$select security_deposit_detail_v1('20000000-0000-0000-0000-000000000001')$q$);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select pg_temp.expect_failure($q$select owner_security_deposit_record_v1('20000000-0000-0000-0000-000000000001','COLLECTION',0,'CASH',current_date,gen_random_uuid())$q$);
select pg_temp.expect_failure($q$select owner_security_deposit_record_v1('20000000-0000-0000-0000-000000000001','COLLECTION',1.001,'CASH',current_date,gen_random_uuid())$q$);
select pg_temp.expect_failure($q$select owner_security_deposit_record_v1('20000000-0000-0000-0000-000000000003','COLLECTION',1,'CASH',current_date,gen_random_uuid())$q$);
select owner_security_deposit_record_v1('20000000-0000-0000-0000-000000000001','COLLECTION',3000,'CASH',current_date,'50000000-0000-0000-0000-000000000001');
select owner_security_deposit_record_v1('20000000-0000-0000-0000-000000000001','COLLECTION',3000,'CASH',current_date,'50000000-0000-0000-0000-000000000001');
select pg_temp.expect_failure($q$select owner_security_deposit_record_v1('20000000-0000-0000-0000-000000000001','COLLECTION',3001,'CASH',current_date,'50000000-0000-0000-0000-000000000001')$q$);
select pg_temp.expect_failure($q$select owner_security_deposit_record_v1('20000000-0000-0000-0000-000000000001','COLLECTION',2001,'CASH',current_date,gen_random_uuid())$q$);
do $$ begin assert (select count(*) from tenant_security_deposit_transactions)=1,'Replay duplicated money'; end $$;
-- Checkout must roll back when settlement cannot be approved.
select pg_temp.expect_failure($q$select owner_checkout_with_deposit_v1('40000000-0000-0000-0000-000000000001',current_date,null,'60000000-0000-0000-0000-000000000001','[]')$q$);
do $$ begin assert (select status from tenant_stays where id='20000000-0000-0000-0000-000000000001')='ACTIVE','Checkout was not atomic'; end $$;
select owner_security_deposit_reconcile_v1('20000000-0000-0000-0000-000000000001','Verified actual cash receipt for 3000; no further collection.');
select pg_temp.expect_failure($q$select owner_checkout_with_deposit_v1('40000000-0000-0000-0000-000000000001',current_date,null,'60000000-0000-0000-0000-000000000001','[{"amount":"3001","reason":"Damage"}]')$q$);
select owner_checkout_with_deposit_v1('40000000-0000-0000-0000-000000000001',current_date,null,'60000000-0000-0000-0000-000000000001','[{"amount":"500","reason":"Documented damage"}]');
select owner_checkout_with_deposit_v1('40000000-0000-0000-0000-000000000001',current_date,null,'60000000-0000-0000-0000-000000000001','[{"amount":"500","reason":"Documented damage"}]');
select pg_temp.expect_failure($q$select owner_checkout_with_deposit_v1('40000000-0000-0000-0000-000000000001',current_date,null,'60000000-0000-0000-0000-000000000001','[]')$q$);
do $$ begin
 assert (select refundable from tenant_security_deposit_settlements where stay_id='20000000-0000-0000-0000-000000000001')=2500,'Refund must use actual collection';
 assert (select refund_deadline from tenant_security_deposit_settlements where stay_id='20000000-0000-0000-0000-000000000001')=current_date+7;
 assert (owner_security_deposit_list_v1(null,'{}',0,1)->'summary'->>'outstanding')::numeric=10000,'Ended balances must not count as collectible';
 assert jsonb_array_length(owner_security_deposit_list_v1(null,'{}',0,1)->'items')=1,'Pagination not bounded';
end $$;
select pg_temp.expect_failure($q$select owner_security_deposit_record_v1('20000000-0000-0000-0000-000000000001','COLLECTION',1,'CASH',current_date,gen_random_uuid())$q$);
select owner_security_deposit_record_v1('20000000-0000-0000-0000-000000000001','REFUND',1000,'UPI',current_date,'70000000-0000-0000-0000-000000000001');
select pg_temp.expect_failure($q$select owner_security_deposit_record_v1('20000000-0000-0000-0000-000000000001','REFUND',1501,'UPI',current_date,gen_random_uuid())$q$);
select owner_security_deposit_record_v1('20000000-0000-0000-0000-000000000001','REFUND',1500,'UPI',current_date,'70000000-0000-0000-0000-000000000002');
select pg_temp.expect_failure($q$delete from tenant_security_deposit_transactions$q$);
select pg_temp.expect_failure($q$update tenant_security_deposit_settlements set deduction=0$q$);
-- Tenant can still read ended stays even after a new stay, but cannot mutate.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$ begin assert security_deposit_detail_v1('20000000-0000-0000-0000-000000000001')->>'refund_status'='REFUNDED';
 assert (security_deposit_history_v1('20000000-0000-0000-0000-000000000001')->>'totalCount')::integer=4; end $$;
select pg_temp.expect_failure($q$select owner_security_deposit_record_v1('20000000-0000-0000-0000-000000000001','REFUND',1,'CASH',current_date,gen_random_uuid())$q$);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',true);
select pg_temp.expect_failure($q$select security_deposit_detail_v1('20000000-0000-0000-0000-000000000001')$q$);
-- New allocation creates exactly one account; transfers do not create another.
insert into tenant_stays(id,property_id,onboarding_id,user_id,security_deposit) values ('20000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',5000);
insert into tenant_bed_assignments(stay_id,property_id) values ('20000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000001'),('20000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000001');
do $$ begin assert (select count(*) from tenant_security_deposits where stay_id='20000000-0000-0000-0000-000000000006')=1;
 assert not (select reconciliation_required from tenant_security_deposits where stay_id='20000000-0000-0000-0000-000000000006'); end $$;
update tenant_stays set security_deposit=6000 where id='20000000-0000-0000-0000-000000000006';
do $$ begin assert (select agreed from tenant_security_deposits where stay_id='20000000-0000-0000-0000-000000000006')=6000; end $$;
-- Media reservations are scoped, leased, and immutable once attached.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$ declare m jsonb; mid uuid; begin
 m:=service_security_deposit_media_v1(auth.uid(),'RESERVE',jsonb_build_object('stayId','20000000-0000-0000-0000-000000000006','requestKey',gen_random_uuid(),'filename','proof.webp','mime','image/webp','bytes',100,'sha256',repeat('a',64)));
 mid:=(m->>'id')::uuid;
 perform pg_temp.expect_failure(format('select owner_security_deposit_record_v1(%L,''COLLECTION'',1,''CASH'',current_date,gen_random_uuid(),null,null,%L)','20000000-0000-0000-0000-000000000006',mid));
 m:=service_security_deposit_media_v1(auth.uid(),'BEGIN',jsonb_build_object('mediaId',mid));
 perform pg_temp.expect_failure(format('select service_security_deposit_media_v1(auth.uid(),''COMPLETE'',%L::jsonb)',jsonb_build_object('mediaId',mid,'token',gen_random_uuid())));
 perform service_security_deposit_media_v1(auth.uid(),'COMPLETE',jsonb_build_object('mediaId',mid,'token',m->>'lease_token'));
 perform pg_temp.expect_failure(format('select owner_security_deposit_record_v1(%L,''COLLECTION'',1,''CASH'',current_date,gen_random_uuid(),null,null,%L)','20000000-0000-0000-0000-000000000004',mid));
 perform owner_security_deposit_record_v1('20000000-0000-0000-0000-000000000006','COLLECTION',1,'CASH',current_date,gen_random_uuid(),null,null,mid);
 update tenant_security_deposit_media set expires_at=now()-interval '2 days' where id=mid;
 m:=service_security_deposit_media_v1(auth.uid(),'CLEANUP_BEGIN',jsonb_build_object('mediaId',mid));
 assert (m->>'stagingOnly')::boolean,'Committed proof must never be deleted';
 assert (select status from tenant_security_deposit_media where id=mid)='VERIFIED';
end $$;
rollback;
\echo 'Security deposit financial, authorization, settlement, allocation and media contracts passed.'
