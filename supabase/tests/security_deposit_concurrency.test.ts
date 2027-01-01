import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { test } from 'node:test';

// Intentionally hard-coded to the disposable fixture database, never hosted.
const executable = 'C:/Program Files/PostgreSQL/18/bin/psql.exe';
function sql(query: string) {
 return new Promise<{ code: number | null; output: string }>(resolve => {
  const child = spawn(executable, ['-h', '127.0.0.1', '-p', '55439', '-U', 'deposit_test', '-d', 'deposit_validation_v2', '-v', 'ON_ERROR_STOP=1', '-Atq', '-c', query], { windowsHide: true });
  let output = ''; child.stdout.on('data', data => output += data); child.stderr.on('data', data => output += data);
  child.on('close', code => resolve({ code, output }));
 });
}
const owner = "select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);";
const propertyLock = "select id from properties where id='10000000-0000-0000-0000-000000000001' for no key update;select pg_sleep(0.15);";
test('concurrent collections serialize and same-key retries return one payment', async () => {
 const collect = (key: string) => `${owner}begin;${propertyLock}select owner_security_deposit_record_v1('20000000-0000-0000-0000-000000000004','COLLECTION',3000,'CASH',current_date,'${key}');commit;`;
 const results = await Promise.all([sql(collect('80000000-0000-0000-0000-000000000001')), sql(collect('80000000-0000-0000-0000-000000000002'))]);
 assert.equal(results.filter(r => r.code === 0).length, 1, JSON.stringify(results));
 assert.match(results.find(r => r.code !== 0)!.output, /exceeds/);
 const replay = `${owner}begin;${propertyLock}select owner_security_deposit_record_v1('20000000-0000-0000-0000-000000000005','COLLECTION',2000,'CASH',current_date,'80000000-0000-0000-0000-000000000003');commit;`;
 const replayResults = await Promise.all([sql(replay), sql(replay)]);
 assert.ok(replayResults.every(r => r.code === 0), JSON.stringify(replayResults));
 const count = await sql("select count(*) from tenant_security_deposit_transactions where stay_id='20000000-0000-0000-0000-000000000005'");
 assert.equal(count.output.trim(), '1');
});
test('concurrent refunds cannot exceed approved collected funds; admin closure preserves review', async () => {
 const prepared = await sql(`${owner}
 select owner_security_deposit_record_v1('20000000-0000-0000-0000-000000000001','COLLECTION',3000,'CASH',current_date,'80000000-0000-0000-0000-000000000004');
 select owner_security_deposit_reconcile_v1('20000000-0000-0000-0000-000000000001','Actual collection receipt verified and complete.');
 select owner_checkout_with_deposit_v1('40000000-0000-0000-0000-000000000001',current_date,null,'80000000-0000-0000-0000-000000000005','[{"amount":"500","reason":"Documented damage"}]');`);
 assert.equal(prepared.code, 0, prepared.output);
 const refund = (key: string) => `${owner}begin;${propertyLock}select owner_security_deposit_record_v1('20000000-0000-0000-0000-000000000001','REFUND',1500,'UPI',current_date,'${key}');commit;`;
 const results = await Promise.all([sql(refund('80000000-0000-0000-0000-000000000006')), sql(refund('80000000-0000-0000-0000-000000000007'))]);
 assert.equal(results.filter(r => r.code === 0).length, 1, JSON.stringify(results));
 assert.match(results.find(r => r.code !== 0)!.output, /exceeds/);
 const closed = await sql("update tenant_stays set status='ENDED',actual_checkout_date=current_date where id='20000000-0000-0000-0000-000000000004';select collected||':'||refund_status from _security_deposit_balances_v1 where stay_id='20000000-0000-0000-0000-000000000004';");
 assert.equal(closed.output.trim(), '3000:SETTLEMENT_REQUIRED');
});
