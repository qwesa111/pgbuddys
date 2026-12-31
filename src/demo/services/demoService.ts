import type { DemoState, LocalRecord, Payment, DemoRole } from '../demoTypes';
import { dateAt } from '../data/seed';
export const uid = () => `demo-${globalThis.crypto.randomUUID()}`;
export const money = (amount: number) => new Intl.NumberFormat('en-IN', {style: 'currency', currency: 'INR', maximumFractionDigits: 2}).format(amount);
export const displayDate = (date: string) => new Date(`${date.slice(0, 10)}T12:00:00+05:30`).toLocaleDateString('en-IN', {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata'});
export function balance(s: DemoState, invoiceId: string) {
  const invoice = s.invoices.find(i => i.id === invoiceId);
  if (!invoice) throw new Error('Invoice not found.');
  return invoice.amount - invoice.discount - s.payments.filter(p => p.invoiceId === invoiceId).reduce((sum, p) => sum + p.amount, 0);
}
export function invoiceStatus(s: DemoState, id: string) {
  const i = s.invoices.find(v => v.id === id)!;
  return balance(s, id) <= 0 ? 'Paid' : s.payments.some(p => p.invoiceId === id) ? 'Partial' : i.due < dateAt() ? 'Overdue' : 'Due soon';
}
export function summary(s: DemoState) {
  const owned = s.properties.filter(p => p.owned);
  const beds = s.rooms.reduce((a, r) => a + r.beds, 0);
  const active = s.tenants.filter(t => t.status === 'Active').length;
  return {properties: owned.length, beds, active, vacant: beds - active, occupancy: beds ? Math.round(active / beds * 100) : 0,
    expected: s.invoices.reduce((a, i) => a + i.amount - i.discount, 0), collected: s.payments.reduce((a, p) => a + p.amount, 0), outstanding: s.invoices.reduce((a, i) => a + balance(s, i.id), 0), expenses: s.expenses.filter(e => e.date.slice(0, 7) === dateAt().slice(0, 7)).reduce((a, e) => a + e.amount, 0)};
}
export function notify(s: DemoState, title: string, destination: string) {
  if (!s.preferences.notifications) return;
  s.records.notifications.unshift({id: uid(), title, description: 'Simulated update saved on this device.', category: destination, date: dateAt(), status: 'Unread', propertyId: 'demo-p0', tenantId: 'demo-t0', history: []});
  s.records.notifications = s.records.notifications.slice(0, 100);
}
export function collect(s: DemoState, invoiceId: string, amount: number, method: string, discount = 0, note = '') {
  const invoice = s.invoices.find(i => i.id === invoiceId);
  if (!invoice || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(discount) || discount < 0) throw new Error('Enter a valid positive payment and non-negative discount.');
  if (s.role === 'tenant' && (invoice.tenantId !== 'demo-t0' || discount)) throw new Error('This invoice cannot be changed by the demo tenant.');
  if (amount + discount > balance(s, invoiceId)) throw new Error('Payment and discount exceed the outstanding balance.');
  invoice.discount += Math.round(discount * 100) / 100;
  const payment: Payment = {id: uid(), invoiceId, amount: Math.round(amount * 100) / 100, method, date: dateAt(), note};
  s.payments.unshift(payment);
  notify(s, 'Demo payment recorded', s.role === 'owner' ? `payment-history/${payment.id}` : `rent?tab=payments&receipt=${payment.id}`);
}
export function editPayment(s: DemoState, id: string, amount: number) {
  if (s.role !== 'owner') throw new Error('Only the owner can edit payment records.');
  const p = s.payments.find(v => v.id === id);
  if (!p || !Number.isFinite(amount) || amount <= 0 || amount > balance(s, p.invoiceId) + p.amount) throw new Error('Payment exceeds invoice charges.');
  p.amount = Math.round(amount * 100) / 100;
}
export function allocate(s: DemoState, tenantId: string, roomId: string, bed: number) {
  if (s.role !== 'owner') throw new Error('Only the owner can allocate beds.');
  const t = s.tenants.find(v => v.id === tenantId), r = s.rooms.find(v => v.id === roomId);
  if (!t || !r || !Number.isInteger(bed) || bed < 1 || bed > r.beds) throw new Error('Choose an available room and bed.');
  if (t.propertyId !== r.propertyId) throw new Error('Stay allocation and transfers must use a bed at the same property.');
  if (s.tenants.some(v => v.id !== t.id && v.status === 'Active' && v.roomId === roomId && v.bed === bed)) throw new Error('This bed is already occupied.');
  if (!['Pending', 'Active'].includes(t.status)) throw new Error('This stay is no longer eligible for allocation.');
  Object.assign(t, {roomId, bed, propertyId: r.propertyId, status: 'Active', rent: t.daily ? t.rent : r.rent});
  if (!s.invoices.some(v => v.tenantId === t.id)) s.invoices.push({id: uid(), tenantId: t.id, propertyId: t.propertyId, amount: t.daily ? t.rent * 10 : t.rent, discount: 0, start: dateAt(), end: dateAt(29), due: dateAt(5), deadline: dateAt(10)});
  for (const request of s.records.requests || []) {
    if (request.tenantId === t.id && request.status === 'Pending') {
      request.status = 'Approved';
      request.response = `Allocated to ${r.number}, bed ${bed}.`;
      request.history.push(`${dateAt()} · Approved · ${request.response}`);
    }
  }
  notify(s, `${t.name}: bed allocation updated`, `tenants/${t.id}`);
}
export function createJoiningRequest(s: DemoState, propertyId: string, sharing: number, date: string, note: string) {
  if (s.role !== 'tenant') throw new Error('Only the demo tenant can submit a joining request.');
  const property = s.properties.find(p => p.id === propertyId && p.status === 'Approved');
  if (!property || !Number.isInteger(sharing) || sharing < 1 || sharing > 4 || date < dateAt()) throw new Error('Choose an available property, sharing option and future joining date.');
  const currentTenant = s.tenants.find(t => t.id === 'demo-t0');
  if (!currentTenant) throw new Error('The sample tenant is unavailable.');
  if ((s.records.requests || []).some(r => r.status === 'Pending' && r.propertyId === propertyId && s.tenants.some(t => t.id === r.tenantId && t.email === currentTenant.email))) {
    throw new Error('A joining request for this PG is already pending.');
  }
  const tenantId = uid();
  const requestId = uid();
  const rent = Math.max(0, property.rent + (2 - sharing) * 1000);
  s.tenants.unshift({id: tenantId, name: currentTenant.name, email: currentTenant.email, propertyId, roomId: '', bed: 0, status: 'Pending', joined: date, rent, deposit: property.deposit, daily: false});
  s.records.requests.unshift({
    id: requestId, title: `Joining request · ${property.name}`, description: `${sharing} sharing${note.trim() ? ` · ${note.trim()}` : ''}`,
    status: 'Pending', category: 'Joining', date, propertyId, tenantId, history: [`${dateAt()} · Requested`],
  });
  notify(s, 'Joining request submitted', `requests/${requestId}`);
}
export function recordLocalEnquiry(s: DemoState, serviceId: string) {
  const service = s.records.local?.find(record => record.id === serviceId);
  if (!service) throw new Error('Local service listing not found.');
  const enquiry: LocalRecord = {
    id: uid(), title: service.title, description: `Enquiry about ${service.category.toLowerCase()} service. No contact was made.`,
    status: 'Submitted', category: service.category, date: dateAt(), propertyId: 'demo-p0', tenantId: 'demo-t0', history: [`${dateAt()} · Saved locally`],
  };
  s.records.enquiries = [enquiry, ...(s.records.enquiries || [])];
  notify(s, `Enquiry saved for ${service.title}`, `enquiries/${enquiry.id}`);
}
export function actionsFor(kind: string, record: LocalRecord, role: DemoRole): string[] {
  const owner = role === 'owner', status = record.status;
  if (kind === 'parcels') return owner ? status === 'Expected' ? ['Received'] : status === 'Received' ? ['Collected'] : [] : status === 'Expected' ? ['Cancelled'] : [];
  if (kind === 'visitors') return owner ? ({Pending: ['Approved', 'Rejected'], Approved: ['Checked in', 'Revoked'], 'Checked in': ['Checked out']}[status] || []) : ['Pending', 'Approved'].includes(status) ? ['Cancelled'] : [];
  if (kind === 'complaints' || kind === 'maintenance') return owner ? ['Open', 'Assigned', 'In progress'].includes(status) ? ['In progress', 'Resolved'] : [] : ['Open', 'Assigned'].includes(status) ? ['Cancelled'] : [];
  if (kind === 'scheduled') return owner && status === 'Scheduled' ? ['Completed'] : [];
  if (kind === 'splits') return status !== 'Settled' ? ['Settled'] : [];
  if (kind === 'staff' && owner) return status === 'Active' ? ['Inactive'] : ['Active'];
  if (kind === 'requests') return status === 'Pending' ? owner ? ['Rejected'] : ['Cancelled'] : [];
  if (['transfers', 'stay-conversion', 'checkout', 'location-requests'].includes(kind)) return status === 'Pending' ? owner ? ['Approved', 'Rejected'] : ['Cancelled'] : [];
  return [];
}
export function transition(s: DemoState, kind: string, id: string, status: string, response: string) {
  const r = s.records[kind]?.find(v => v.id === id);
  if (!r || !actionsFor(kind, r, s.role).includes(status)) throw new Error('This action is not allowed for this role or state.');
  if (status === 'Rejected' && !response.trim()) throw new Error('Enter a rejection reason.');
  r.status = status; r.response = response; r.history.push(`${dateAt()} · ${status}${response ? ` · ${response}` : ''}`);
  if (kind === 'requests' && ['Rejected', 'Cancelled'].includes(status)) {
    const applicant = s.tenants.find(t => t.id === r.tenantId && t.status === 'Pending');
    if (applicant) { applicant.status = 'Rejected'; applicant.reason = response || 'Joining request cancelled.'; }
  }
  if (kind === 'checkout' && status === 'Approved') { const t = s.tenants.find(v => v.id === r.tenantId); if (t) { t.status = 'Checked out'; t.roomId = ''; t.bed = 0; } }
  if (kind === 'stay-conversion' && status === 'Approved') { const t = s.tenants.find(v => v.id === r.tenantId); if (t) {t.daily = !t.daily;t.rent=t.daily?350:s.rooms.find(room=>room.id===t.roomId)?.rent||7500;} }
  notify(s, `${r.title}: ${status}`, `${kind}/${r.id}`);
}
export function validateState(s: DemoState) {
  const errors: string[] = [], occupied = new Set<string>();
  if (![s.properties,s.rooms,s.tenants,s.invoices,s.payments,s.expenses,s.saved,s.registrations].every(Array.isArray) || !s.profile || !s.preferences || !s.records) return ['Malformed demo state'];
  for (const rows of [s.properties,s.rooms,s.tenants,s.invoices,s.payments,s.expenses]) {
    const ids = rows.map(row=>row.id);
    if (ids.some(id=>typeof id!=='string'||!id.startsWith('demo-')) || new Set(ids).size!==ids.length) errors.push('Invalid or duplicate demo ID');
  }
  s.rooms.forEach(r=>{if(!s.properties.some(p=>p.id===r.propertyId)||!Number.isInteger(r.beds)||r.beds<1||!Number.isFinite(r.rent)||r.rent<0)errors.push('Invalid room');});
  s.expenses.forEach(e=>{if(!Number.isFinite(e.amount)||e.amount<=0||!s.properties.some(p=>p.id===e.propertyId))errors.push('Invalid expense');});
  s.invoices.forEach(i=>{if(!Number.isFinite(i.amount)||!Number.isFinite(i.discount)||i.amount<0||i.discount<0||i.discount>i.amount)errors.push('Invalid invoice amount');});
  s.tenants.forEach(t => {
    if (!s.properties.some(p => p.id === t.propertyId)) errors.push('Missing tenant property');
    if (t.status === 'Active') { const r = s.rooms.find(r => r.id === t.roomId); const key = `${t.roomId}:${t.bed}`;
      if (!r || r.propertyId !== t.propertyId || t.bed < 1 || t.bed > r.beds) errors.push('Invalid bed');
      if (occupied.has(key)) errors.push('Duplicate bed'); occupied.add(key);
    }
  });
  s.invoices.forEach(i => { if (!s.tenants.some(t => t.id === i.tenantId) || !s.properties.some(p => p.id === i.propertyId) || balance(s, i.id) < -0.001) errors.push('Invalid invoice'); });
  s.payments.forEach(p => { if (!s.invoices.some(i => i.id === p.invoiceId) || !Number.isFinite(p.amount) || p.amount <= 0) errors.push('Invalid payment'); });
  return errors;
}
