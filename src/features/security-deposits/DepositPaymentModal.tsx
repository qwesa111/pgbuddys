import { useRef, useState } from 'react';
import { ModalSheet } from '../../components/ui/Primitives';
import { indianDate } from '../onboarding/onboardingApi';
import { depositError, depositMoney, depositRpc, refreshDeposits, uploadDepositProof } from './securityDepositApi';
import { depositPaise, validateDepositPayment } from './depositMoney';
import type { Deposit } from './securityDepositTypes';
import { DepositPaymentProofUploader, DepositProofView } from './DepositPaymentProofUploader';

export function DepositPaymentModal({ deposit, refund = false, onClose, onSaved }: { deposit: Deposit; refund?: boolean; onClose: () => void; onSaved: () => void }) {
 const balance = refund ? deposit.refund_pending : deposit.outstanding;
 const [amount, setAmount] = useState(String(balance ?? '')), [method, setMethod] = useState('CASH'), [date, setDate] = useState(indianDate);
 const [reference, setReference] = useState(''), [notes, setNotes] = useState(''), [file, setFile] = useState<File | null>(null);
 const [busy, setBusy] = useState(false), [error, setError] = useState(''), [mediaId, setMediaId] = useState<string | null>(null);
 const key = useRef(crypto.randomUUID()), uploadKey = useRef(crypto.randomUUID()), submitting = useRef(false);
 const [attempted, setAttempted] = useState(false);
 const remaining = Math.max(0, (depositPaise(balance ?? 0) ?? 0) - (depositPaise(amount) ?? 0)) / 100;
 const submit = async (event: React.FormEvent) => {
  event.preventDefault(); if (submitting.current) return;
  const invalid = validateDepositPayment(amount, balance); if (invalid) { setError(invalid); return; }
  submitting.current = true; setBusy(true); setError(''); setAttempted(true);
  try {
   const proof = mediaId || (file ? await uploadDepositProof(file, deposit.stay_id, uploadKey.current) : null);
   setMediaId(proof);
   const result = await depositRpc<{ id: string }>('owner_security_deposit_record_v1', { p_stay_id: deposit.stay_id, p_kind: refund ? 'REFUND' : 'COLLECTION', p_amount: amount,
    p_method: method, p_date: date, p_request_key: key.current, p_reference: reference || null, p_notes: notes || null, p_media_id: proof });
   if (!result?.id) throw new Error('The server did not confirm the transaction. Retry using the same details.');
   await refreshDeposits(); onSaved();
  } catch (reason) { setError(depositError(reason)); } finally { submitting.current = false; setBusy(false); }
 };
 return <ModalSheet open title={refund ? 'Record Refund' : 'Collect Deposit'} onClose={() => { if (!busy) onClose(); }}>
  <form className="sd-form" onSubmit={submit}><h3>{deposit.tenant_name}</h3><p>{deposit.property_name} · {deposit.floor_name} · Room {deposit.room_number} · Bed {deposit.bed_code}</p>
   <p>Agreed: {depositMoney(deposit.agreed)} · Collected: {depositMoney(deposit.collected)}</p><strong>{refund ? 'Remaining refundable' : 'Outstanding'}: {depositMoney(balance)}</strong>
   {deposit.stay_status === 'ENDED' && !refund && <p className="sd-warning">Record only an actual historical payment received before checkout.</p>}
   <fieldset disabled={busy || attempted}><label>{refund ? 'Amount returned' : 'Amount collected'}<input autoFocus required inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></label>
    <div className="sd-actions"><button type="button" onClick={() => setAmount(String(balance ?? ''))}>Full {refund ? 'refund' : 'payment'}</button><button type="button" onClick={() => setAmount('')}>Partial payment</button></div>
    <label>Payment method<select value={method} onChange={e => setMethod(e.target.value)}>{['CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'OTHER'].map(m => <option key={m} value={m}>{m.replaceAll('_', ' ')}</option>)}</select></label>
    <label>Actual payment date<input type="date" required max={indianDate()} value={date} onChange={e => setDate(e.target.value)} /></label>
    <label>Transaction reference (optional)<input maxLength={200} value={reference} onChange={e => setReference(e.target.value)} /></label>
    <label>Notes (optional)<textarea maxLength={2000} value={notes} onChange={e => setNotes(e.target.value)} /></label>
    <DepositPaymentProofUploader file={file} disabled={busy || attempted} onChange={f => { setFile(f); setMediaId(null); uploadKey.current = crypto.randomUUID(); }} />
   </fieldset><p>Remaining balance: {depositMoney(remaining)}</p>{mediaId && <DepositProofView mediaId={mediaId} />}
   {error && <p className="sd-error" role="alert">{error}</p>}{attempted && error && <p className="sd-warning">Retry keeps the same transaction key and payment details to avoid duplicate records. Check history before starting a new payment.</p>}
   <div className="sd-actions"><button type="button" disabled={busy} onClick={onClose}>Cancel</button><button className="sd-primary" disabled={busy}>{busy ? 'Saving…' : attempted && error ? 'Retry same payment' : refund ? 'Confirm Refund' : 'Confirm Collection'}</button></div>
  </form>
 </ModalSheet>;
}
