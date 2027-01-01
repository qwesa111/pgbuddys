import { useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { TenantAvatar } from '../rent/TenantAvatar';
import { DepositAmounts, SettlementSummary, useDeposit } from './DepositSummary';
import { DepositHistory } from './DepositHistory';
import { DepositPaymentModal } from './DepositPaymentModal';
import { DepositSettlementSection } from './DepositSettlementSection';
import { depositError, depositRpc, refreshDeposits, settleDeposit } from './securityDepositApi';
import type { Deduction } from './securityDepositTypes';
import './securityDeposits.css';

export function SecurityDepositDetailsPage({ tenant = false }: { tenant?: boolean }) {
 const { stayId = '' } = useParams(); const [params, setParams] = useSearchParams();
 const state = useDeposit(stayId);
 const [payment, setPayment] = useState<'collect' | 'refund' | null>(params.get('refund') === '1' && !tenant ? 'refund' : null);
 const [deductions, setDeductions] = useState<Deduction[]>([]), [note, setNote] = useState('');
 const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
 const key = useRef(crypto.randomUUID()), settlementAttempt = useRef<Deduction[] | null>(null);
 const deposit = state.data;
 const action = async (run: () => Promise<unknown>, message: string) => {
  if (busy) return; setBusy(true); setError('');
  try { await run(); await refreshDeposits(); setNotice(message); } catch (reason) { setError(depositError(reason)); } finally { setBusy(false); }
 };
 return <div className="sd-page"><Link to={tenant ? '/tenant/my-pg' : `/owner/security-deposits${deposit ? `?propertyId=${deposit.property_id}` : ''}`}>← Back</Link><header><h1>Security Deposit Details</h1><p>Recorded collections, approved deductions and actual refunds.</p></header>
  {state.isPending ? <div className="sd-skeleton" role="status">Loading deposit…</div> : state.error ? <p className="sd-error" role="alert">{state.error.message} <button onClick={() => void state.refetch()}>Retry</button></p> : !deposit ? <p>Deposit account unavailable.</p> : <>
   <section className="sd-card"><div className="sd-heading"><TenantAvatar mediaId={deposit.photo_media_id} name={deposit.tenant_name} /><div><h2>{deposit.tenant_name}</h2><p>{deposit.tenant_mobile}</p></div></div><p>{deposit.property_name} · {deposit.floor_name} · Room {deposit.room_number} · Bed {deposit.bed_code}</p><p>Joined {deposit.joining_date}</p><DepositAmounts deposit={deposit} />
    {!tenant && Number(deposit.outstanding) > 0 && !deposit.approved_at && (deposit.stay_status === 'ACTIVE' || deposit.reconciliation_required) && <button className="sd-primary" onClick={() => setPayment('collect')}>{deposit.stay_status === 'ENDED' ? 'Record Historical Collection' : 'Collect Deposit'}</button>}
   </section>
   {notice && <p role="status" className="sd-success">{notice}</p>}{error && <p className="sd-error" role="alert">{error}</p>}
   {deposit.reconciliation_required && <section className="sd-card sd-form"><h2>Reconciliation Required</h2><p>Historical collections have not been established. Record actual payments with their original dates, then confirm that all collection evidence has been reviewed. Agreement amounts are not proof of payment.</p>
    {!tenant && <><label>Evidence checked<textarea minLength={10} maxLength={2000} value={note} onChange={e => setNote(e.target.value)} /></label><button disabled={busy || note.trim().length < 10 || deposit.agreed == null} onClick={() => void action(() => depositRpc('owner_security_deposit_reconcile_v1', { p_stay_id: stayId, p_note: note }), 'Historical collection review saved.')}>Confirm Collection Records Are Complete</button></>}
   </section>}
   {deposit.stay_status === 'ENDED' && <><SettlementSummary deposit={deposit} />
    {!tenant && !deposit.approved_at && !deposit.reconciliation_required && deposit.agreed != null && <section className="sd-card"><DepositSettlementSection stayId={stayId} deductions={deductions} onChange={setDeductions} disabled={busy || !!settlementAttempt.current} /><button className="sd-primary" disabled={busy} onClick={() => { settlementAttempt.current ??= deductions; void action(() => settleDeposit(stayId, settlementAttempt.current!, key.current), 'Settlement approved. The refund remains pending until money is returned.'); }}>Approve Settlement · Refund Later</button></section>}
    {!tenant && Number(deposit.refund_pending) > 0 && <button className="sd-primary" onClick={() => setPayment('refund')}>Record Refund</button>}
   </>}
   <DepositHistory stayId={stayId} owner={!tenant} />
   {!tenant && payment && (payment === 'collect' || Number(deposit.refund_pending) > 0) && <DepositPaymentModal deposit={deposit} refund={payment === 'refund'} onClose={() => { setPayment(null); params.delete('refund'); setParams(params, { replace: true }); }} onSaved={() => { setNotice(payment === 'refund' ? 'Refund recorded.' : 'Collection recorded.'); setPayment(null); params.delete('refund'); setParams(params, { replace: true }); }} />}
  </>}
 </div>;
}
