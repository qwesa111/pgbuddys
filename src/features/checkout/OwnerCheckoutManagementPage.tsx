import { useNavigate } from 'react-router-dom';
import { DepositSettlementSection } from '../security-deposits/DepositSettlementSection';
import { depositRpc, refreshDeposits } from '../security-deposits/securityDepositApi';
import type { Deduction } from '../security-deposits/securityDepositTypes';
import React, { useEffect, useState } from 'react';
import { listOwnerPropertySummaries } from '../properties/propertyApi';
import type { PropertyRecord } from '../properties/propertyApi';
import { indianDate } from '../onboarding/onboardingApi';
import {
  CheckoutRequestRow,
  CheckoutStatus,
  getOwnerCheckoutDetails,
  OwnerCheckoutDetails,
  listOwnerCheckoutRequests,
  refreshCheckoutData,
} from './checkoutApi';
import { rejectCheckoutRequest } from './checkoutApi';

function checkoutError(failure: unknown) {
  return failure instanceof Error ? failure.message : 'Checkout information could not be loaded.';
}

const PAGE_SIZE = 20;
const STATUSES: Array<{ value: CheckoutStatus | ''; label: string }> = [
  { value: '', label: 'All statuses' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'DISPUTED', label: 'Disputed' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

const money = (value: number | null | undefined) =>
  value == null || !Number.isFinite(value) ? 'Not available' : `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export function OwnerCheckoutManagementPage() {
  const navigate=useNavigate();
  const [deductions,setDeductions]=useState<Deduction[]>([]);
  const [unresolvedDeposit,setUnresolvedDeposit]=useState(false);
  const [settleLater,setSettleLater]=useState(false);
  const [refundAfterCheckout,setRefundAfterCheckout]=useState(false);
  const [properties, setProperties] = useState<PropertyRecord[]>([]);
  const [propertyError, setPropertyError] = useState('');
  const [propertyRetry, setPropertyRetry] = useState(0);
  const [propertyPage, setPropertyPage] = useState(0);
  const [propertyTotal, setPropertyTotal] = useState(0);
  const [propertyId, setPropertyId] = useState('');
  const [selectedPropertyName, setSelectedPropertyName] = useState('');
  const [status, setStatus] = useState<CheckoutStatus | ''>('');
  const [tenantSearch, setTenantSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<Awaited<ReturnType<typeof listOwnerCheckoutRequests>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<OwnerCheckoutDetails | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [detailRequestId, setDetailRequestId] = useState('');
  const [dialog, setDialog] = useState<'approve' | 'reject' | null>(null);
  const [reason, setReason] = useState('');
  const [remarks, setRemarks] = useState('');
  const [actualCheckoutDate, setActualCheckoutDate] = useState(indianDate);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionIdempotencyKey, setActionIdempotencyKey] = useState('');
  const [pageNotice, setPageNotice] = useState('');

  useEffect(() => {
    let active = true;
    setPropertyError('');
    void listOwnerPropertySummaries({ limit: 50, offset: propertyPage * 50 }).then((response) => {
      if (active) { setProperties(response.items); setPropertyTotal(response.totalCount); }
    }).catch((failure: unknown) => {
      if (active) setPropertyError(checkoutError(failure));
    });
    return () => { active = false; };
  }, [propertyRetry, propertyPage]);

  useEffect(() => setPage(0), [propertyId, status, tenantSearch, fromDate, toDate]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void listOwnerCheckoutRequests(
      { propertyId, status, tenantSearch, fromDate, toDate },
      page * PAGE_SIZE,
      PAGE_SIZE,
    ).then((value) => {
      if (active) setResult(value);
    }).catch((failure: unknown) => {
      if (active) setError(checkoutError(failure));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [propertyId, status, tenantSearch, fromDate, toDate, page, refresh]);

  const openDetails = async (request: CheckoutRequestRow) => {
    setDetailRequestId(request.id);
    setSelected(null);
    setDetailError('');
    setDetailLoading(true);
    try {
      setSelected(await getOwnerCheckoutDetails(request.id));
    } catch (failure) {
      setDetailError(checkoutError(failure));
    } finally {
      setDetailLoading(false);
    }
  };

  const runAction = async () => {
    if (!selected) return;
    setActionBusy(true);
    setActionError('');
    setPageNotice('');
    try {
      if (dialog === 'approve') {
        const approval = await depositRpc<{status:string;bedReleased:boolean}>('owner_checkout_with_deposit_v1',{p_request_id:selected.request.id,p_actual_checkout_date:actualCheckoutDate,p_owner_remarks:remarks||null,p_idempotency_key:actionIdempotencyKey,p_deductions:deductions,p_settle_later:settleLater});
        if (approval.status !== 'APPROVED' || approval.bedReleased !== true) {
          throw new Error('The server did not confirm checkout approval and bed release.');
        }
        await refreshDeposits();
      } else if (dialog === 'reject') {
        const rejection = await rejectCheckoutRequest(selected.request.id, reason, remarks, actionIdempotencyKey);
        if (rejection.status !== 'REJECTED') throw new Error('The server did not confirm checkout rejection.');
      }
      if(dialog==='approve'&&refundAfterCheckout)navigate(`/owner/security-deposits/${selected.request.stay_id}?refund=1`);
      setDialog(null);
      setActionIdempotencyKey('');
      setSelected(null);
      setReason('');
      setRemarks('');
      setPage(0);
      setRefresh((value) => value + 1);
      try {
        await refreshCheckoutData();
      } catch (failure) {
        setPageNotice(`Checkout decision saved, but related data could not be refreshed: ${checkoutError(failure)}`);
      }
    } catch (failure) {
      setActionError(checkoutError(failure));
    } finally {
      setActionBusy(false);
    }
  };

  const counts = result?.counts;
  return (
    <div className="on-page">
      <header className="on-section-heading"><h1>Checkout Requests</h1></header>
      {pageNotice && <p className="on-notice" role="status">{pageNotice}</p>}
      {propertyError && <p className="on-error" role="alert">{propertyError} <button type="button" onClick={() => setPropertyRetry((value) => value + 1)}>Retry properties</button></p>}
      <section className="on-tabs" aria-label="Checkout request summary">
        {STATUSES.slice(1).map((item) => (
          <button key={item.value} type="button" aria-pressed={status === item.value} onClick={() => setStatus(status === item.value ? '' : item.value)}>
            {item.label}{counts ? ` (${counts[item.value as CheckoutStatus]})` : ''}
          </button>
        ))}
      </section>
      <div className="on-filter-grid">
        <label>Property<select value={propertyId} onChange={(event) => {const id=event.target.value;setPropertyId(id);setSelectedPropertyName(properties.find((property)=>property.id===id)?.propertyName||'');}}><option value="">All properties</option>{propertyId&&!properties.some((property)=>property.id===propertyId)&&<option value={propertyId}>{selectedPropertyName||propertyId}</option>}{properties.map((property) => <option key={property.id} value={property.id}>{property.propertyName}</option>)}</select>{propertyTotal>50&&<span className="on-pager"><button type="button" disabled={!propertyPage} onClick={()=>setPropertyPage(value=>value-1)}>Previous properties</button><button type="button" disabled={(propertyPage+1)*50>=propertyTotal} onClick={()=>setPropertyPage(value=>value+1)}>More properties</button></span>}</label>
        <label>Request status<select value={status} onChange={(event) => setStatus(event.target.value as CheckoutStatus | '')}>{STATUSES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
        <label>Tenant name or mobile<input type="search" maxLength={100} value={tenantSearch} onChange={(event) => setTenantSearch(event.target.value)} /></label>
        <label>Requested checkout from<input type="date" value={fromDate} max={toDate || undefined} onChange={(event) => setFromDate(event.target.value)} /></label>
        <label>Requested checkout to<input type="date" value={toDate} min={fromDate || undefined} onChange={(event) => setToDate(event.target.value)} /></label>
      </div>
      {loading ? <div className="on-skeleton" role="status">Loading checkout requests...</div>
        : error ? <div className="on-error" role="alert">{error} <button type="button" onClick={() => setRefresh((value) => value + 1)}>Retry</button></div>
          : result?.items.length ? <>
            <p>{result.totalCount} matching requests</p>
            <div className="on-list">{result.items.map((request) => (
              <article className="on-panel" key={request.id}>
                <div className="on-person-heading">
                  <div><h2>{request.tenant_name || 'Tenant name unavailable'}</h2><p>{request.tenant_mobile || 'Mobile unavailable'}</p></div>
                  <span className={`on-status on-status-${request.status.toLowerCase()}`}>{request.status}</span>
                </div>
                <p>{request.property_name} · {request.floor_name || 'Floor unavailable'} · Room {request.room_number || '—'} · Bed {request.bed_code || '—'}</p>
                <p>Requested {request.requested_checkout_date} · Submitted {new Date(request.submitted_at).toLocaleDateString('en-IN')}</p>
                <p>Outstanding rent: {money(request.outstanding_rent)} · Security deposit: {money(request.security_deposit)}</p>
                <button className="on-primary" type="button" onClick={() => void openDetails(request)}>View request</button>
              </article>
            ))}</div>
            <div className="on-pager"><button type="button" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page + 1}</span><button type="button" disabled={(page + 1) * PAGE_SIZE >= result.totalCount} onClick={() => setPage(page + 1)}>Next</button></div>
          </> : <section className="on-panel"><p>No checkout requests match these filters.</p></section>}

      {(detailLoading || detailError || selected) && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation">
        <section className="on-panel max-h-[90vh] w-full max-w-2xl overflow-y-auto" role="dialog" aria-modal="true" aria-labelledby="checkout-detail-title">
          <button type="button" className="float-right" onClick={() => { setSelected(null); setDetailError(''); setDetailRequestId(''); }}>Close</button>
          {detailLoading ? <p role="status">Loading request details...</p>
            : detailError ? <p className="on-error" role="alert">{detailError} <button type="button" onClick={() => { const item = result?.items.find((row) => row.id === detailRequestId); if (item) void openDetails(item); }}>Retry</button></p>
              : selected && <>
                <h2 id="checkout-detail-title">Checkout request details</h2>
                <p><strong>{selected.tenant?.name || 'Tenant information unavailable'}</strong> · {selected.tenant?.mobile || 'Mobile unavailable'}</p>
                <p>{selected.property.name} · {selected.assignment?.floor_name || 'Floor unavailable'} · Room {selected.assignment?.room_number || '—'} · Bed {selected.assignment?.bed_code || '—'}</p>
                <p>Stay joined: {String(selected.stay?.joining_date || 'Unavailable')} · Agreed rent: {money(Number(selected.stay?.agreed_rent))}</p>
                <p>Outstanding rent: {money(selected.outstandingRent)} · Security deposit: {money(selected.stay?.security_deposit == null ? null : Number(selected.stay.security_deposit))}</p>
                <p>Requested date: {selected.request.requested_checkout_date} · Reason: {selected.request.checkout_reason}</p>
                {selected.request.additional_notes && <p>Tenant notes: {selected.request.additional_notes}</p>}
                {selected.request.rejection_reason && <p className="on-error">Rejection reason: {selected.request.rejection_reason}</p>}
                {selected.request.admin_resolution_reason && <p>Administrator resolution: {selected.request.admin_resolution_reason}</p>}
                {selected.request.status === 'DISPUTED' && <p className="on-notice">The tenant escalated this request for administrator review. {selected.request.tenant_dispute_reason || ''}</p>}
                {selected.request.status === 'PENDING' && <div className="on-actions">
                  <button type="button" className="on-primary" onClick={() => { setActionError(''); setActualCheckoutDate(indianDate()); setActionIdempotencyKey(crypto.randomUUID()); setDeductions([]);setRefundAfterCheckout(false);setSettleLater(false);setUnresolvedDeposit(false);setDialog('approve'); }}>Approve</button>
                  <button type="button" onClick={() => { setActionError(''); setActionIdempotencyKey(crypto.randomUUID()); setDialog('reject'); }}>Reject</button>
                </div>}
              </>}
        </section>
      </div>}

      {dialog && selected && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
        <section className="on-panel w-full max-w-lg max-h-[90vh] overflow-y-auto" role="dialog" aria-modal="true" aria-labelledby="checkout-action-title">
          <h2 id="checkout-action-title">{dialog === 'approve' ? 'Approve checkout?' : 'Reject checkout?'}</h2>
          <p>{dialog === 'approve' ? 'This ends the active stay, closes future billing, and releases the assigned bed. Previously issued invoices, payments, allocations and receipts are preserved; backdating does not recalculate them.' : 'The tenant will see the rejection reason.'}</p>
          {dialog === 'approve' && <label>Actual checkout date (India business date)<input type="date" min={String(selected.stay?.joining_date||'')} max={indianDate()} value={actualCheckoutDate} onChange={(event)=>setActualCheckoutDate(event.target.value)} /></label>}
          {dialog === 'approve' && <><DepositSettlementSection stayId={selected.request.stay_id} deductions={deductions} onChange={setDeductions} disabled={actionBusy} onUnresolvedChange={setUnresolvedDeposit}/>
            {unresolvedDeposit && <label className="on-notice"><input type="checkbox" checked={settleLater} disabled={actionBusy} onChange={e=>{setSettleLater(e.target.checked); if(e.target.checked)setDeductions([]);}}/> Defer settlement for unresolved historical or unknown deposit balance</label>}
            {!unresolvedDeposit && settleLater && <p role="alert" className="on-error">Settlement later is unavailable for a reconciled deposit.</p>}
            <label>Refund action<select value={refundAfterCheckout?'NOW':'LATER'} onChange={e=>setRefundAfterCheckout(e.target.value==='NOW')} disabled={actionBusy || settleLater}><option value="LATER">Refund Later</option><option value="NOW">Record Refund after approval</option></select></label></>}
          {dialog === 'reject' && <label>Required rejection reason<textarea required minLength={3} maxLength={2000} value={reason} onChange={(event) => setReason(event.target.value)} /></label>}
          <label>Owner remarks (optional)<textarea maxLength={2000} value={remarks} onChange={(event) => setRemarks(event.target.value)} /></label>
          {dialog === 'approve' && actualCheckoutDate < indianDate() && <p className="on-notice">Backdated checkout requires owner remarks explaining the date. Occupancy is released now; final-period rent proration is not calculated automatically. The deposit settlement below is approved with checkout.</p>}
          {actionError && <p className="on-error" role="alert">{actionError}</p>}
          <div className="on-actions"><button type="button" disabled={actionBusy || (dialog === 'reject' && reason.trim().length < 3) || (dialog === 'approve' && (!actualCheckoutDate || (actualCheckoutDate < indianDate() && remarks.trim().length < 3) || (unresolvedDeposit && !settleLater)))} onClick={() => void runAction()}>{actionBusy ? 'Saving...' : 'Confirm'}</button><button type="button" disabled={actionBusy} onClick={() => {setDialog(null);setActionIdempotencyKey('');}}>Cancel</button></div>
        </section>
      </div>}
    </div>
  );
}
