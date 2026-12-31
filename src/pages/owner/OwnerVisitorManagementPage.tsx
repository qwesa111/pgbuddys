import { OwnerVisitorsPage } from '../../features/parcels-visitors/ParcelsVisitorsPage';
import React, { useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { useSearchParams } from 'react-router-dom';
import { LogOut, ScanLine, Settings, Utensils } from 'lucide-react';
import { usePGFinder } from '../../context/PGFinderContext';
import { ModalSheet, StatusText } from '../../components/ui/Primitives';
import { VisitorRequest } from '../../types/pgfinder';
import { publicAppUrl } from '../../lib/appUrl';

export const OwnerVisitorManagementPage: React.FC = () => {
  const [params] = useSearchParams();
  return params.get('tab') === 'meals' ? <LegacyGuestMealsPage /> : <OwnerVisitorsPage />;
};
const LegacyGuestMealsPage: React.FC = () => {
  const {
    currentUser, properties, visitorRequests, visitorPolicies, guestMealRequests,
    reviewVisitorRequest, checkInVisitor, checkOutVisitor, updateVisitorPolicy,
    submitGuestMealRequest, reviewGuestMealRequest, redeemGuestMeal,
  } = usePGFinder();
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(searchParams.get('tab') === 'meals' ? 'meals' : 'requests');
  const [selected, setSelected] = useState<VisitorRequest | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectExplanation, setRejectExplanation] = useState('');
  const [policyOpen, setPolicyOpen] = useState(false);
  const [banner, setBanner] = useState('');
  const [checkCount, setCheckCount] = useState('1');
  const [qrData, setQrData] = useState('');

  const ownerProps = properties.filter((item) => item.ownerId === (currentUser?.id || 'usr-owner-1') && !item.archived);
  const ownerPropertyIds = ownerProps.map((item) => item.id);
  const requests = visitorRequests.filter((item) => ownerPropertyIds.includes(item.propertyId));
  const pending = requests.filter((item) => item.status === 'Pending');
  const meals = guestMealRequests.filter((item) => ownerPropertyIds.includes(item.propertyId));

  const propertyPolicy = visitorPolicies.find((item) => ownerPropertyIds.includes(item.propertyId));
  const [policyForm, setPolicyForm] = useState({
    allowedFromTime: propertyPolicy?.allowedFromTime || '08:00',
    allowedToTime: propertyPolicy?.allowedToTime || '21:00',
    maxVisitorsPerRequest: String(propertyPolicy?.maxVisitorsPerRequest || 4),
    overnightAllowed: propertyPolicy?.overnightAllowed ?? true,
  });

  const openDetails = async (request: VisitorRequest) => {
    setSelected(request);
    setCheckCount(String(request.visitorCount));
    const link = publicAppUrl(`/visitor-request/${request.id}`);
    setQrData(await QRCode.toDataURL(`${request.qrToken}|${link}`, { width: 240, margin: 2 }));
  };

  const ownerPropertyName = (propertyId: string) => properties.find((item) => item.id === propertyId)?.name || 'PG';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-xl font-bold">Visitor Management</h1><p className="mt-1 text-xs text-[#64748B]">Review visitor requests and manage guest entry.</p></div>
        <button type="button" onClick={() => setPolicyOpen(true)} className="inline-flex h-9 items-center gap-2 rounded-xl border px-3 text-xs font-semibold dark:border-[#374151]"><Settings className="h-4 w-4" />Visitor Policy</button>
      </div>
      {banner && <div className="rounded-xl border border-[#047857]/30 bg-[#047857]/10 p-3 text-xs font-semibold text-[#047857]">{banner}</div>}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ['Pending', pending.length],
          ['Approved', requests.filter((item) => item.status === 'Approved').length],
          ['Active', requests.filter((item) => item.status === 'Active').length],
          ['Completed', requests.filter((item) => item.status === 'Completed').length],
        ].map(([label, value]) => <div key={String(label)} className="rounded-xl border border-[#E2E8F0] p-3 dark:border-[#374151]"><div className="text-xs text-[#64748B]">{label}</div><div className="mt-1 text-xl font-bold">{value}</div></div>)}
      </div>

      <div className="flex gap-2">
        {([['requests', 'Visitor Requests'], ['meals', 'Guest Meals']] as const).map(([id, label]) => (
          <button key={id} type="button" onClick={() => setTab(id)} className={`h-9 rounded-lg border px-3 text-xs font-semibold ${tab === id ? 'border-[#047857] bg-[#047857] text-white' : 'border-[#E2E8F0] dark:border-[#374151]'}`}>{label}</button>
        ))}
      </div>

      {tab === 'requests' ? (
        <div className="space-y-2">
          {requests.length === 0 ? <div className="rounded-2xl border border-dashed p-8 text-center text-xs text-[#64748B] dark:border-[#374151]">No visitor requests.</div> : requests.map((request) => (
            <button key={request.id} type="button" onClick={() => void openDetails(request)} className="flex w-full items-start justify-between gap-3 rounded-xl border border-[#E2E8F0] p-3 text-left text-xs dark:border-[#374151]">
              <div><div className="text-sm font-semibold">{request.visitorName}</div><div className="mt-1 text-[#64748B]">{ownerPropertyName(request.propertyId)} · {request.tenantName} · {request.visitorCount} guest(s)</div><div className="mt-1 text-[#64748B]">{request.fromDate} {request.fromTime}–{request.toTime}</div></div>
              <StatusText status={request.status} />
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-2">
          {meals.length === 0 ? <div className="rounded-2xl border border-dashed p-8 text-center text-xs text-[#64748B] dark:border-[#374151]">No guest meal requests.</div> : meals.map((meal) => (
            <div key={meal.id} className="rounded-xl border border-[#E2E8F0] p-3 text-xs dark:border-[#374151]">
              <div className="flex items-start justify-between gap-2"><div><div className="text-sm font-semibold">{meal.tenantName} · {meal.mealType}</div><div className="mt-1 text-[#64748B]">{meal.mealDate} · {meal.quantity} × ₹{meal.unitPrice} = ₹{meal.totalAmount}</div></div><StatusText status={meal.status} /></div>
              {meal.status === 'Pending' && <div className="mt-3 flex gap-2"><button type="button" onClick={() => setBanner(reviewGuestMealRequest(meal.id, 'Approved').message)} className="rounded-lg bg-[#047857] px-3 py-1.5 font-semibold text-white">Approve</button><button type="button" onClick={() => setBanner(reviewGuestMealRequest(meal.id, 'Rejected').message)} className="rounded-lg border px-3 py-1.5 font-semibold">Reject</button></div>}
              {meal.status === 'Approved' && <button type="button" onClick={() => setBanner(redeemGuestMeal(meal.id).message)} className="mt-3 inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 font-semibold"><Utensils className="h-3.5 w-3.5" />Redeem once</button>}
            </div>
          ))}
        </div>
      )}

      <ModalSheet open={selected !== null} onClose={() => setSelected(null)} title="Visitor Request" subtitle={selected?.id}>
        {selected && <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2 rounded-xl border p-3 dark:border-[#374151]"><div><span className="text-[#64748B]">Visitor</span><div className="font-semibold">{selected.visitorName}</div></div><div><span className="text-[#64748B]">Mobile</span><div className="font-semibold">{selected.visitorMobile}</div></div><div><span className="text-[#64748B]">Tenant</span><div className="font-semibold">{selected.tenantName}</div></div><div><span className="text-[#64748B]">Relation</span><div className="font-semibold">{selected.relation}</div></div><div className="col-span-2"><span className="text-[#64748B]">Purpose</span><div className="font-semibold">{selected.purpose}</div></div></div>
          {selected.status === 'Approved' || selected.status === 'Active' ? <div className="text-center">{qrData && <img src={qrData} alt="Visitor QR" className="mx-auto h-48 w-48 rounded-lg border p-2 dark:border-[#374151]" />}<div className="mt-1 text-[#64748B]">Valid {selected.fromDate} {selected.fromTime}–{selected.toTime}</div></div> : null}
          {selected.status === 'Pending' && <div className="grid grid-cols-2 gap-2"><button type="button" onClick={() => { const result = reviewVisitorRequest(selected.id, 'Approved'); setBanner(result.message); if (result.ok) setSelected({ ...selected, status: 'Approved' }); }} className="h-10 rounded-xl bg-[#047857] font-semibold text-white">Approve</button><button type="button" onClick={() => setRejectOpen(true)} className="h-10 rounded-xl border font-semibold text-[#DC2626] dark:border-[#374151]">Reject</button></div>}
          {(selected.status === 'Approved' || selected.status === 'Active') && <div className="grid grid-cols-2 gap-2"><label>Checked-in count<input type="number" min="1" max={selected.visitorCount} value={checkCount} onChange={(event) => setCheckCount(event.target.value)} className="mt-1 h-10 w-full rounded-lg border px-3 dark:border-[#374151] dark:bg-[#111827]" /></label><button type="button" onClick={() => setBanner(checkInVisitor(selected.id, Number(checkCount)).message)} className="mt-5 h-10 rounded-xl border font-semibold"><ScanLine className="mr-1 inline h-4 w-4" />Check In</button></div>}
          {selected.status === 'Active' && <button type="button" onClick={() => setBanner(checkOutVisitor(selected.id).message)} className="h-10 w-full rounded-xl border font-semibold"><LogOut className="mr-1 inline h-4 w-4" />Complete Checkout</button>}
        </div>}
      </ModalSheet>

      <ModalSheet open={rejectOpen} onClose={() => setRejectOpen(false)} title="Reject Visitor Request" subtitle={selected?.visitorName}>
        <form onSubmit={(event) => {
          event.preventDefault();
          if (!selected) return;
          const result = reviewVisitorRequest(selected.id, 'Rejected', rejectReason, rejectExplanation);
          setBanner(result.message);
          if (result.ok) { setRejectOpen(false); setSelected(null); }
        }} className="space-y-3 text-xs">
          <label>Rejection reason<select value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} className="mt-1 h-10 w-full rounded-lg border px-3 dark:border-[#374151] dark:bg-[#111827]"><option value="">Select reason</option><option>Visitor policy conflict</option><option>Outside visiting hours</option><option>Overnight stay not allowed</option><option>Information incomplete</option><option>Other</option></select></label>
          {rejectReason === 'Other' && <label>Explanation<textarea required value={rejectExplanation} onChange={(event) => setRejectExplanation(event.target.value)} className="mt-1 min-h-20 w-full rounded-lg border p-3 dark:border-[#374151] dark:bg-[#111827]" /></label>}
          <button type="submit" className="h-10 w-full rounded-xl bg-[#DC2626] font-semibold text-white">Reject Request</button>
        </form>
      </ModalSheet>

      <ModalSheet open={policyOpen} onClose={() => setPolicyOpen(false)} title="Visitor Policy" subtitle={ownerPropertyName(ownerPropertyIds[0] || '')}>
        <form onSubmit={(event) => {
          event.preventDefault();
          if (!ownerPropertyIds[0]) return;
          updateVisitorPolicy(ownerPropertyIds[0], { allowedFromTime: policyForm.allowedFromTime, allowedToTime: policyForm.allowedToTime, maxVisitorsPerRequest: Number(policyForm.maxVisitorsPerRequest), overnightAllowed: policyForm.overnightAllowed });
          setPolicyOpen(false);
          setBanner('Visitor policy updated.');
        }} className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
          <label>Allowed from<input type="time" value={policyForm.allowedFromTime} onChange={(event) => setPolicyForm((current) => ({ ...current, allowedFromTime: event.target.value }))} className="mt-1 h-10 w-full rounded-lg border px-3 dark:border-[#374151] dark:bg-[#111827]" /></label>
          <label>Allowed until<input type="time" value={policyForm.allowedToTime} onChange={(event) => setPolicyForm((current) => ({ ...current, allowedToTime: event.target.value }))} className="mt-1 h-10 w-full rounded-lg border px-3 dark:border-[#374151] dark:bg-[#111827]" /></label>
          <label>Maximum visitors<input type="number" min="1" value={policyForm.maxVisitorsPerRequest} onChange={(event) => setPolicyForm((current) => ({ ...current, maxVisitorsPerRequest: event.target.value }))} className="mt-1 h-10 w-full rounded-lg border px-3 dark:border-[#374151] dark:bg-[#111827]" /></label>
          <label className="flex items-center gap-2 sm:mt-6"><input type="checkbox" checked={policyForm.overnightAllowed} onChange={(event) => setPolicyForm((current) => ({ ...current, overnightAllowed: event.target.checked }))} />Allow overnight stays</label>
          <button type="submit" className="h-10 rounded-xl bg-[#047857] font-semibold text-white sm:col-span-2">Save Policy</button>
        </form>
      </ModalSheet>
    </div>
  );
};
