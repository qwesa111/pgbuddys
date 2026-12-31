import assert from 'node:assert/strict';
import {dateAt, seedDemo} from '../src/demo/data/seed';
import {actionsFor, allocate, balance, collect, createJoiningRequest, editPayment, recordLocalEnquiry, summary, transition, validateState} from '../src/demo/services/demoService';
import {readDemo, saveDemo, storageKey} from '../src/demo/demoStorage';

for (const role of ['tenant', 'owner'] as const) {
  const s=seedDemo(role,new Date('2026-12-30T08:00:00Z'));
  assert.deepEqual(validateState(s),[]);
  assert.equal(s.properties.length,10);assert.equal(s.rooms.reduce((a,r)=>a+r.beds,0),120);
  assert.equal(s.tenants.filter(t=>t.status==='Active').length,96);
  assert(s.payments.length>=60);assert(s.expenses.length>=(role==='owner'?30:20));assert.equal(s.records.events.length,8);assert.equal(s.records.local.length,12);
  const totals=summary(s);assert.equal(totals.active,96);assert.equal(totals.vacant,24);assert.equal(totals.occupancy,80);assert.equal(totals.expected,totals.collected+totals.outstanding);
  const outstanding=balance(s,'demo-invoice-0');collect(s,'demo-invoice-0',500,'Cash');assert.equal(balance(s,'demo-invoice-0'),outstanding-500);
  assert.throws(()=>collect(s,'demo-invoice-0',100000,'Cash'));assert.throws(()=>collect(s,'demo-invoice-0',NaN,'Cash'));
  assert.deepEqual(validateState(s),[]);
  if(role==='owner') {
    const p=s.payments[0];editPayment(s,p.id,250);assert.equal(balance(s,p.invoiceId),outstanding-250);s.payments.shift();assert.equal(balance(s,p.invoiceId),outstanding);
    assert.throws(()=>allocate(s,'demo-t96','demo-room-2-0',1));
    allocate(s,'demo-t96','demo-room-2-16',1);assert.equal(summary(s).active,97);assert.equal(summary(s).vacant,23);
    assert.throws(()=>allocate(s,'demo-t97','demo-room-2-16',1));assert.equal(summary(s).active,97);assert.deepEqual(validateState(s),[]);
    transition(s,'parcels','demo-parcels-0','Received','Reception');transition(s,'parcels','demo-parcels-0','Collected','Handed over');assert.throws(()=>transition(s,'parcels','demo-parcels-0','Received',''));
    assert.throws(()=>transition(s,'visitors','demo-visitors-0','Rejected',''));
  } else {
    assert.throws(()=>allocate(s,'demo-t0','demo-room-0-16',1));assert.throws(()=>collect(s,'demo-invoice-1',50,'Cash'));
    assert.throws(()=>transition(s,'parcels','demo-parcels-0','Received',''));assert.deepEqual(actionsFor('parcels',s.records.parcels[0],role),['Cancelled']);
    transition(s,'parcels','demo-parcels-0','Cancelled','No longer expected');
  }
}
const joining=seedDemo('tenant');
createJoiningRequest(joining,'demo-p1',2,dateAt(7),'Near the metro');
recordLocalEnquiry(joining,'demo-local-0');
assert.equal(joining.records.enquiries[0].status,'Submitted');
const applicant=joining.tenants.find(t=>t.status==='Pending'&&t.propertyId==='demo-p1')!;
const application=joining.records.requests.find(r=>r.tenantId===applicant.id)!;
assert.equal(application.status,'Pending');
assert.equal(applicant.rent,joining.properties.find(p=>p.id==='demo-p1')!.rent);
assert.throws(()=>createJoiningRequest(joining,'demo-p1',2,dateAt(7),'Duplicate'));
joining.role='owner';
allocate(joining,applicant.id,'demo-room-1-16',1);
assert.equal(applicant.status,'Active');
assert.equal(application.status,'Approved');
assert.equal(summary(joining).active,97);
assert(joining.invoices.some(i=>i.tenantId===applicant.id&&i.propertyId==='demo-p1'));
assert.deepEqual(validateState(joining),[]);
const memory=new Map<string,string>([['production.session','preserve-me']]);
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(k:string)=>memory.get(k)??null,setItem:(k:string,v:string)=>memory.set(k,v)}});
const tenant=seedDemo('tenant');tenant.profile.name='Local edit';assert(saveDemo(tenant));assert.equal(readDemo('tenant').profile.name,'Local edit');assert.equal(readDemo('owner').profile.name,'Ravi Kumar');assert.equal(memory.get('production.session'),'preserve-me');
memory.set(storageKey('tenant'),'{bad json');assert.equal(readDemo('tenant').profile.name,'Arjun Kumar');
Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>{throw Error('Blocked');},setItem:()=>{throw Error('Quota');}}});assert.equal(saveDemo(tenant),false);assert.equal(readDemo('tenant').role,'tenant');
console.log('Demo data, accounting, allocation, role transitions and storage checks passed.');
