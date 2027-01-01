import { Link } from 'react-router-dom';
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getStayHistory, listTenantCheckoutRequests, StayHistoryItem } from './checkoutApi';
import { TenantReviewEntryCard, useTenantReviewData } from '../reviews/TenantReviewEntryCard';

export const TenantStayHistoryPage: React.FC = () => {
  const navigate = useNavigate();
  const reviewData = useTenantReviewData();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [stays, setStays] = useState<StayHistoryItem[]>([]);
  const [checkouts, setCheckouts] = useState<Record<string, unknown>[]>([]);
  const [retry, setRetry] = useState(0);
  const [page,setPage]=useState(0);
  const [total,setTotal]=useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void Promise.all([getStayHistory(page*20,20), listTenantCheckoutRequests(page*20,20)])
      .then(([stayResult, checkoutResult]) => {
        if (!active) return;
        setStays(stayResult.items);
        setTotal(Math.max(stayResult.totalCount,checkoutResult.totalCount));
        setCheckouts(checkoutResult.items);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Stay history could not be loaded.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [retry,page]);

  return (
    <div className="tenant-stack pb-20">
      <header className="tenant-section-heading">
        <div><p className="text-xs font-semibold uppercase tracking-wide text-[#047857]">Accommodation history</p><h2>Stay &amp; Checkout History</h2></div>
      </header>
      {loading && <div className="tenant-panel animate-pulse h-32" role="status">Loading stay history…</div>}
      {error && <div role="alert" className="rounded-xl border border-red-200 p-4 text-sm text-red-700">{error} <button type="button" className="ml-2 underline" onClick={() => setRetry((value) => value + 1)}>Retry</button></div>}
      {!loading && !error && stays.length === 0 && (
        <div className="tenant-empty tenant-panel"><h2>No previous or current stays</h2><p>Approved PG stays will appear here.</p><button type="button" onClick={() => navigate('/tenant/explore')} className="tenant-primary">Explore PGs</button><button type="button" onClick={() => navigate('/tenant/reviews')} className="tenant-secondary">My Reviews</button></div>
      )}
      <div className="space-y-3">
        {stays.map((stay) => (
          <article key={stay.id} className="tenant-panel space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div><h3 className="text-base font-semibold">{stay.property_name}</h3><p className="text-xs text-[#64748B]">{stay.complete_address || [stay.locality, stay.city].filter(Boolean).join(', ')}</p></div>
              <span className={`rounded-full px-2 py-1 text-[11px] font-semibold ${stay.status === 'ACTIVE' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-700'}`}>{stay.status === 'ACTIVE' ? 'Current Stay' : 'Previous Stay'}</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <p><span className="text-[#64748B]">Joined:</span> {stay.joining_date}</p>
              <p><span className="text-[#64748B]">Actual checkout:</span> {stay.actual_checkout_date || '—'}</p>
              <p><span className="text-[#64748B]">Checked out:</span> {stay.ended_at ? new Date(stay.ended_at).toLocaleDateString() : '—'}</p>
              <p><span className="text-[#64748B]">Room &amp; bed:</span> {stay.room_number || '—'} / {stay.bed_code || '—'}</p>
              <p><span className="text-[#64748B]">Agreed rent:</span> ₹{stay.agreed_rent}</p>
            </div>
            {stay.property_removed_at && <p className="text-xs font-semibold text-amber-700">Property Removed</p>}
            {stay.administrative_checkout_reason && <p className="text-xs">Stay closed by the administrator because the property was removed. Stay type: {stay.stay_type}</p>}
            {stay.checkout_status && <p className="text-xs"><span className="text-[#64748B]">Checkout status:</span> {stay.checkout_status}</p>}
            <Link className="tenant-secondary" to={`/tenant/security-deposit/${stay.id}`}>View Security Deposit &amp; Settlement Statement</Link>
            <TenantReviewEntryCard
              propertyId={stay.property_id}
              propertyName={stay.property_name}
              rateLabel={stay.status === 'ACTIVE' ? 'Rate My PG' : 'Rate This PG'}
              eligibility={reviewData.eligibility.find((item) => item.propertyId === stay.property_id) ?? null}
              review={reviewData.reviews.find((item) => item.propertyId === stay.property_id) ?? null}
              loading={reviewData.loading}
              error={reviewData.error}
              onRetry={reviewData.refresh}
              onDeleted={reviewData.refresh}
            />
          </article>
        ))}
      </div>
      <div className="on-pager"><button disabled={!page||loading} onClick={()=>setPage(p=>p-1)}>Previous</button><span>History page {page+1}</span><button disabled={loading||(page+1)*20>=total} onClick={()=>setPage(p=>p+1)}>Next</button></div>
      {checkouts.length > 0 && (
        <section className="tenant-panel">
          <h2 className="text-sm font-semibold">Checkout Requests</h2>
          <div className="mt-3 space-y-2">
            {checkouts.map((request) => (
              <div key={String(request.id)} className="rounded-xl border p-3 text-xs">
                <div className="flex justify-between gap-2"><strong>Request {String(request.id).slice(0, 8)}</strong><span>{String(request.status)}</span></div>
                <p className="mt-1 text-[#64748B]">Requested: {String(request.requested_checkout_date)}</p>
                {Boolean(request.rejection_reason) && <p className="mt-1 text-red-700">Reason: {String(request.rejection_reason)}</p>}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
