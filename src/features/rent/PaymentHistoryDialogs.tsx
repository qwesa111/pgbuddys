import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, ChevronLeft, Download, FileImage, History, RefreshCw, Upload, X } from 'lucide-react';
import { SplitBlurText } from '../../components/ui/AnimationAndSkeleton';
import { formatINR } from '../../utils/formatters';
import {
  cleanupPaymentProof,
  correctPayment,
  PaymentCorrectionPreview,
  PaymentHistoryV2Row,
  PaymentMethod,
  PaymentReceiptV2,
  preparePaymentProof,
  previewPaymentCorrection,
  readPaymentProof,
  receiptDetailsV2,
  uploadPaymentProof,
} from './rentApi';
import { PaymentProofCamera } from './PaymentProofCamera';
import { useFinanceActionPage } from './useFinanceActionPage';

type ProofOperation = {
  file: File;
  requestKey: string;
  mediaId: string | null;
  status: 'uploading' | 'verifying' | 'failed' | 'verified';
  progress: number;
};

const methodOptions: Array<{ value: PaymentMethod; label: string }> = [
  { value: 'UPI', label: 'UPI' },
  { value: 'CASH', label: 'Cash' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'CARD', label: 'Card' },
  { value: 'OTHER', label: 'Other' },
];

const reasonOptions = [
  ['AMOUNT_ERROR', 'Incorrect amount'],
  ['PAYMENT_METHOD_ERROR', 'Incorrect payment method'],
  ['RECEIVED_DATE_ERROR', 'Incorrect received date'],
  ['REFERENCE_OR_NOTES_ERROR', 'Incorrect reference or notes'],
  ['PAYMENT_PROOF_REPLACEMENT', 'Payment proof replacement'],
  ['OTHER', 'Other correction'],
] as const;

const dateLabel = (value: string | null | undefined) => value ? new Date(value).toLocaleString('en-IN') : '—';

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function PaymentProofLink({ mediaId, label }: { mediaId: string | null; label: string }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    setError('');
    setUrl('');
    if (!mediaId) {
      return;
    }
    let active = true;
    void readPaymentProof(mediaId)
      .then((value) => { if (active) setUrl(value); })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : 'Payment proof could not be opened.'); });
    return () => { active = false; };
  }, [mediaId]);
  if (!mediaId) return null;
  if (error) return <span className="text-xs text-red-700">{error}</span>;
  return url ? <a href={url} target="_blank" rel="noreferrer" className="text-sm text-[#047857] underline">{label}</a> : <span className="text-xs text-[#64748B]">Loading proof…</span>;
}

export function downloadPaymentReceipt(receipt: PaymentReceiptV2) {
  const payment = receipt.payment;
  const allocations = receipt.allocations.map((allocation) => `
    <tr><td>${escapeHtml(allocation.invoice_number)}</td><td>${escapeHtml(allocation.period_start)} – ${escapeHtml(allocation.period_end)}</td><td>${escapeHtml(formatINR(Number(allocation.amount)))}</td></tr>
  `).join('');
  const statusText = payment.correction_status === 'SUPERSEDED'
    ? 'Superseded by a corrected receipt'
    : payment.correction_status === 'REVERSED'
      ? 'Reversed'
      : payment.correction_status === 'CORRECTED'
        ? 'Corrected payment'
        : 'Recorded payment';
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(payment.receipt_number)}</title>
    <style>body{font:15px Arial,sans-serif;color:#14251e;max-width:760px;margin:32px auto;padding:24px;border:1px solid #d5e5dd;border-radius:16px}
    h1{color:#047857;margin:0 0 6px}.muted{color:#64748b;font-size:13px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:24px 0}
    .item{border-bottom:1px solid #e2e8f0;padding:8px 0}table{width:100%;border-collapse:collapse;margin:24px 0}th,td{text-align:left;padding:10px;border-bottom:1px solid #e2e8f0}
    .amount{font-size:24px;font-weight:bold;color:#065f46}.notice{background:#ecfdf5;border-radius:8px;padding:12px;margin-top:16px}</style></head><body>
    <h1>PG Buddy · Rent Payment Receipt</h1><p class="muted">${escapeHtml(payment.property_name)} · ${escapeHtml(statusText)}</p>
    <div class="grid">
      <div class="item"><b>Receipt</b><br>${escapeHtml(payment.receipt_number)}</div>
      <div class="item"><b>Received date</b><br>${escapeHtml(payment.received_date)}</div>
      <div class="item"><b>Tenant</b><br>${escapeHtml(payment.tenant_name)} · ${escapeHtml(payment.mobile)}</div>
      <div class="item"><b>Room / bed</b><br>${escapeHtml(payment.floor_name || 'Floor not assigned')} · ${escapeHtml(payment.room_number || 'Room not assigned')} · ${escapeHtml(payment.bed_label || 'Bed not assigned')}</div>
      <div class="item"><b>Payment method</b><br>${escapeHtml(payment.method.replaceAll('_', ' '))}</div>
      <div class="item"><b>Recorded by</b><br>${escapeHtml(payment.recorded_by_name || payment.recorded_by)}</div>
      <div class="item"><b>Reference</b><br>${escapeHtml(payment.reference || '—')}</div>
      <div class="item"><b>Recorded at</b><br>${escapeHtml(dateLabel(payment.recorded_at))}</div>
    </div>
    <p class="amount">${escapeHtml(formatINR(Number(payment.amount)))}</p>
    <table><thead><tr><th>Invoice</th><th>Billing period</th><th>Allocated</th></tr></thead><tbody>${allocations || '<tr><td colspan="3">No invoice allocation details</td></tr>'}</tbody></table>
    <p><b>Notes:</b> ${escapeHtml(payment.notes || '—')}</p>
    ${payment.last_edited_at ? `<div class="notice">Last edited by ${escapeHtml(payment.last_edited_by_name || payment.last_edited_by || 'Owner')} on ${escapeHtml(dateLabel(payment.last_edited_at))}. Original receipt and payment history are retained.</div>` : ''}
    </body></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${payment.receipt_number}.html`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PaymentDetailsDialog({
  payment,
  paymentId,
  onClose,
  initialView = 'details',
  focusHistory = false,
}: {
  payment?: PaymentHistoryV2Row;
  paymentId?: string;
  onClose: () => void;
  initialView?: 'details' | 'receipt';
  focusHistory?: boolean;
}) {
  const resolvedPaymentId = payment?.id || paymentId;
  const [receipt, setReceipt] = useState<PaymentReceiptV2 | null>(null);
  const [proofUrl, setProofUrl] = useState('');
  const [view, setView] = useState<'details' | 'receipt'>(initialView);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [closing, setClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const correctionHistoryRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const closePage = () => {
    if (closeTimerRef.current !== null) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onCloseRef.current();
      return;
    }
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => onCloseRef.current(), 260);
  };

  useFinanceActionPage(pageRef, closePage);

  useEffect(() => () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
  }, []);

  useEffect(() => {
    if (!resolvedPaymentId) return;
    let active = true;
    setLoading(true);
    setError('');
    setReceipt(null);
    void receiptDetailsV2(resolvedPaymentId)
      .then((details) => {
        if (!active) return;
        setReceipt(details);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Payment details could not be loaded.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [resolvedPaymentId]);

  useEffect(() => {
    const mediaId = receipt?.payment.effective_media_id;
    setProofUrl('');
    setError('');
    if (!mediaId) {
      return;
    }
    let active = true;
    void readPaymentProof(mediaId)
      .then((url) => { if (active) setProofUrl(url); })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : 'Payment proof could not be opened.'); });
    return () => { active = false; };
  }, [receipt?.payment.effective_media_id]);

  useEffect(() => {
    if (receipt && focusHistory) correctionHistoryRef.current?.scrollIntoView({ block: 'start' });
  }, [receipt, focusHistory]);

  return (
    <div ref={pageRef} className={`rent-finance-action-backdrop ${closing ? 'is-closing' : ''}`} role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) closePage();
    }}>
      <section className={`rent-finance-action-sidebar ${closing ? 'is-closing' : ''}`} role="dialog" aria-modal="true" aria-label={view === 'receipt' ? 'Payment receipt' : focusHistory ? 'Payment edit history' : 'Payment details'}>
        <header className="rent-finance-action-header">
          <button type="button" aria-label="Back" onClick={closePage}><ChevronLeft size={20} /></button>
          <div>
            <SplitBlurText
              as="h2"
              text={view === 'receipt' ? 'Payment Receipt' : focusHistory ? 'Payment Edit History' : 'Payment Details'}
              className="rent-action-title"
            />
            <p>{receipt?.payment.tenant_name || payment?.tenant_name || 'Payment'} · {receipt?.payment.receipt_number || payment?.receipt_number || ''}</p>
          </div>
          <button type="button" aria-label="Close" onClick={closePage}><X size={20} /></button>
        </header>
        <div className="rent-finance-action-body rent-finance-action-dialog-body">
        <nav className="rent-finance-action-dialog-tabs">
          <button type="button" aria-pressed={view === 'details'} onClick={() => setView('details')} className={`rounded-xl px-4 py-2 text-sm ${view === 'details' ? 'bg-[#047857] text-white' : 'border'}`}>Details & corrections</button>
          <button type="button" aria-pressed={view === 'receipt'} onClick={() => setView('receipt')} className={`rounded-xl px-4 py-2 text-sm ${view === 'receipt' ? 'bg-[#047857] text-white' : 'border'}`}>Receipt</button>
        </nav>
        {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {loading && <p role="status" className="mt-4 text-sm text-[#64748B]">Loading payment history…</p>}
        {receipt && (
          view === 'receipt' ? (
            <div className="mt-4 rounded-2xl border p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><p className="font-semibold">{receipt.payment.property_name}</p><p className="text-sm text-[#64748B]">{receipt.payment.tenant_name} · {receipt.payment.floor_name || 'Floor not assigned'} · {receipt.payment.room_number || 'Room not assigned'} · {receipt.payment.bed_label || 'Bed not assigned'}</p></div>
                <button type="button" onClick={() => downloadPaymentReceipt(receipt)} className="inline-flex items-center gap-2 rounded-xl bg-[#047857] px-3 py-2 text-sm text-white"><Download size={16} /> Download receipt</button>
              </div>
              <div className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
                <p>Receipt number: <b>{receipt.payment.receipt_number}</b></p>
                <p>Status: <b>{receipt.payment.correction_status.replaceAll('_', ' ')}</b></p>
                <p>Received: <b>{receipt.payment.received_date}</b></p>
                <p>Method: <b>{receipt.payment.method.replaceAll('_', ' ')}</b></p>
                <p>Reference: <b>{receipt.payment.reference || '—'}</b></p>
                <p>Amount: <b className="text-lg">{formatINR(Number(receipt.payment.amount))}</b></p>
                <p>Recorded by: <b>{receipt.payment.recorded_by_name || receipt.payment.recorded_by}</b></p>
                <p>Recorded at: <b>{dateLabel(receipt.payment.recorded_at)}</b></p>
                {receipt.payment.last_edited_at && <p>Last edited by: <b>{receipt.payment.last_edited_by_name || receipt.payment.last_edited_by || 'Owner'}</b> on {dateLabel(receipt.payment.last_edited_at)}</p>}
                <p className="sm:col-span-2">Notes: {receipt.payment.notes || '—'}</p>
              </div>
              {receipt.payment.correction_status === 'SUPERSEDED' && <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">This original receipt is retained for audit history and was superseded by a correction. It is not included in current collected totals.</p>}
              <div className="mt-5">
                <h3 className="font-semibold">Invoice allocations</h3>
                {receipt.allocations.map((allocation) => (
                  <div key={allocation.invoice_id} className="mt-2 flex flex-wrap justify-between gap-2 rounded-xl bg-slate-50 p-3 text-sm">
                    <span>{allocation.invoice_number} · {allocation.period_start} – {allocation.period_end}</span><b>{formatINR(Number(allocation.amount))}</b>
                  </div>
                ))}
                {!receipt.allocations.length && <p className="mt-2 text-sm text-[#64748B]">No invoice allocation details are available.</p>}
              </div>
              {proofUrl && <a href={proofUrl} target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-2 text-sm text-[#047857]"><FileImage size={16} /> View payment proof</a>}
            </div>
          ) : (
            <div className="mt-4 grid gap-4">
              <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-900 dark:bg-emerald-950/30">
                <h3 className="font-semibold">Recorded payment</h3>
                <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                  <div><dt className="text-[#64748B]">Amount / method</dt><dd className="font-medium">{formatINR(Number(receipt.payment.amount))} · {receipt.payment.method.replaceAll('_', ' ')}</dd></div>
                  <div><dt className="text-[#64748B]">Received date</dt><dd className="font-medium">{receipt.payment.received_date}</dd></div>
                  <div><dt className="text-[#64748B]">Property / room</dt><dd className="font-medium">{receipt.payment.property_name} · {receipt.payment.floor_name || 'Floor not assigned'} · {receipt.payment.room_number || 'Room not assigned'} · {receipt.payment.bed_label || 'Bed not assigned'}</dd></div>
                  <div><dt className="text-[#64748B]">Recorded by</dt><dd className="font-medium">{receipt.payment.recorded_by_name || receipt.payment.recorded_by} · {dateLabel(receipt.payment.recorded_at)}</dd></div>
                  <div><dt className="text-[#64748B]">Receipt / status</dt><dd className="font-medium">{receipt.payment.receipt_number} · {receipt.payment.correction_status}</dd></div>
                  <div><dt className="text-[#64748B]">Reference</dt><dd className="font-medium">{receipt.payment.reference || '—'}</dd></div>
                  <div className="sm:col-span-2"><dt className="text-[#64748B]">Notes</dt><dd className="font-medium">{receipt.payment.notes || '—'}</dd></div>
                </dl>
                {receipt.payment.last_edited_at && <p className="mt-3 text-sm text-[#64748B]">Last edited by {receipt.payment.last_edited_by_name || receipt.payment.last_edited_by || 'Owner'} · {dateLabel(receipt.payment.last_edited_at)}</p>}
                {proofUrl && <a href={proofUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-2 text-sm text-[#047857]"><FileImage size={16} /> View retained payment proof</a>}
              </section>
              <section className="rounded-2xl border p-4">
                <h3 className="font-semibold">Invoice allocations</h3>
                {receipt.allocations.map((allocation) => (
                  <div key={allocation.invoice_id} className="mt-2 flex flex-wrap justify-between gap-2 rounded-xl bg-slate-50 p-3 text-sm">
                    <span>{allocation.invoice_number} · {allocation.period_start} – {allocation.period_end}</span><b>{formatINR(Number(allocation.amount))}</b>
                  </div>
                ))}
                {!receipt.allocations.length && <p className="mt-2 text-sm text-[#64748B]">No invoice allocation details are available.</p>}
              </section>
              <section ref={correctionHistoryRef} className="rounded-2xl border border-violet-200 bg-violet-50/70 p-4 dark:border-violet-900 dark:bg-violet-950/20">
                <div className="flex items-center gap-2"><History size={17} /><h3 className="font-semibold">Correction history</h3></div>
                {receipt.correctionHistory.items.map((entry) => (
                  <article key={entry.id} className="mt-3 rounded-xl border border-violet-200 bg-white p-3 text-sm dark:border-violet-900 dark:bg-[#111827]">
                    <div className="flex flex-wrap justify-between gap-2"><b>{entry.reason.replaceAll('_', ' ')}</b><span>{dateLabel(entry.edited_at)}</span></div>
                    <p className="mt-1 text-[#64748B]">Edited by {entry.edited_by_name || entry.edited_by} · {entry.previous_receipt_number} → {entry.replacement_receipt_number}</p>
                    <p className="mt-2">Amount: {formatINR(Number(entry.previous_values.amount))} → {formatINR(Number(entry.updated_values.amount))}</p>
                    <p>Method: {String(entry.previous_values.method || '—').replaceAll('_', ' ')} → {String(entry.updated_values.method || '—').replaceAll('_', ' ')}</p>
                    <p>Received date: {String(entry.previous_values.receivedDate || '—')} → {String(entry.updated_values.receivedDate || '—')}</p>
                    <p>Affected-invoice outstanding: {formatINR(Number(entry.previous_affected_invoice_outstanding))} → {formatINR(Number(entry.updated_affected_invoice_outstanding))}</p>
                    <p>Total tenant outstanding: {formatINR(Number(entry.previous_total_outstanding))} → {formatINR(Number(entry.updated_total_outstanding))}</p>
                    <p className="mt-1">Previous allocations: {entry.previous_allocations.map((allocation) => `${String(allocation.invoiceNumber || allocation.invoiceId)} ${formatINR(Number(allocation.amount))}`).join(', ') || '—'}</p>
                    <p>Updated allocations: {entry.updated_allocations.map((allocation) => `${String(allocation.invoiceNumber || allocation.invoiceId)} ${formatINR(Number(allocation.amount))}`).join(', ') || '—'}</p>
                    <div className="mt-2 flex flex-wrap gap-3">
                      <PaymentProofLink mediaId={entry.previous_media_id} label="View original proof" />
                      {entry.updated_media_id !== entry.previous_media_id && <PaymentProofLink mediaId={entry.updated_media_id} label="View replacement proof" />}
                    </div>
                    {entry.explanation && <p className="mt-2">Explanation: {entry.explanation}</p>}
                  </article>
                ))}
                {!receipt.correctionHistory.items.length && <p className="mt-2 text-sm text-[#64748B]">No corrections have been made to this payment.</p>}
              </section>
            </div>
          )
        )}
        </div>
      </section>
    </div>
  );
}

export function PaymentCorrectionDialog({
  payment,
  onClose,
  onSaved,
  onProofCleanupNotice,
}: {
  payment: PaymentHistoryV2Row;
  onClose: () => void;
  onSaved: (result: Awaited<ReturnType<typeof correctPayment>>) => void;
  onProofCleanupNotice?: (message: string) => void;
}) {
  const [amount, setAmount] = useState(String(payment.amount));
  const [method, setMethod] = useState<PaymentMethod>(payment.method);
  const [receivedDate, setReceivedDate] = useState(payment.received_date);
  const [reference, setReference] = useState(payment.reference || '');
  const [notes, setNotes] = useState(payment.notes || '');
  const [reason, setReason] = useState<string>('AMOUNT_ERROR');
  const [explanation, setExplanation] = useState('');
  const [proofOperation, setProofOperation] = useState<ProofOperation | null>(null);
  const [oldProofUrl, setOldProofUrl] = useState('');
  const [proofUrl, setProofUrl] = useState('');
  const [keepExistingProof, setKeepExistingProof] = useState(true);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [preview, setPreview] = useState<PaymentCorrectionPreview | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [replacementPaymentIdempotencyKey, setReplacementPaymentIdempotencyKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [proofBusy, setProofBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState('');
  const [proofError, setProofError] = useState('');
  const [proofNotice, setProofNotice] = useState('');
  const galleryInput = useRef<HTMLInputElement>(null);
  const proofWorkRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const nextMediaId = proofOperation?.status === 'verified' ? proofOperation.mediaId : null;
  const existingProofId = payment.effective_media_id || payment.media_id;

  const rotateIdempotencyKeys = () => {
    setIdempotencyKey(crypto.randomUUID());
    setReplacementPaymentIdempotencyKey(crypto.randomUUID());
  };

  const changePayload = <T,>(setter: React.Dispatch<React.SetStateAction<T>>) => (value: T) => {
    setter(value);
    rotateIdempotencyKeys();
  };

  useEffect(() => {
    if (!existingProofId) {
      setOldProofUrl('');
      return;
    }
    let active = true;
    void readPaymentProof(existingProofId)
      .then((url) => { if (active) setOldProofUrl(url); })
      .catch((reason) => { if (active) setProofError(reason instanceof Error ? reason.message : 'Existing payment proof could not be opened.'); });
    return () => { active = false; };
  }, [existingProofId]);

  useEffect(() => {
    const file = proofOperation?.file;
    if (!file) {
      setProofUrl('');
      return;
    }
    const url = URL.createObjectURL(file);
    setProofUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [proofOperation?.file]);

  useEffect(() => {
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setPreview(null);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      void previewPaymentCorrection(payment.id, parsedAmount)
        .then((result) => { if (active) { setPreview(result); setError(''); } })
        .catch((reason) => { if (active) { setPreview(null); setError(reason instanceof Error ? reason.message : 'Correction preview could not be calculated.'); } });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [payment.id, amount]);

  const cleanUnlinkedProof = async (operation: ProofOperation | null) => {
    if (!operation?.mediaId) return;
    try {
      await cleanupPaymentProof(operation.mediaId);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Existing cleanup policy did not remove the unlinked proof.';
      setProofNotice(`This unlinked upload remains subject to the existing media retention cleanup: ${message}`);
    }
  };

  const uploadReplacement = async (operation: ProofOperation) => {
    setProofOperation({ ...operation, status: 'uploading', progress: 0 });
    setProofError('');
    try {
      const mediaId = await uploadPaymentProof(
        payment.stay_id,
        operation.file,
        operation.requestKey,
        (reservedId) => setProofOperation((current) => current?.requestKey === operation.requestKey ? { ...current, mediaId: reservedId } : current),
        (progress) => setProofOperation((current) => current?.requestKey === operation.requestKey ? { ...current, progress } : current),
        () => setProofOperation((current) => current?.requestKey === operation.requestKey ? { ...current, status: 'verifying', progress: 100 } : current),
      );
      setProofOperation((current) => current?.requestKey === operation.requestKey
        ? { ...current, mediaId, status: 'verified', progress: 100 }
        : current);
      setKeepExistingProof(false);
    } catch (reason) {
      setProofError(reason instanceof Error ? reason.message : 'Payment proof upload failed.');
      setProofOperation((current) => current?.requestKey === operation.requestKey ? { ...current, status: 'failed' } : current);
    }
  };

  const selectImage = async (file: File | null) => {
    if (!file || proofWorkRef.current || busy) return;
    proofWorkRef.current = true;
    setProofBusy(true);
    setProofError('');
    setProofNotice('');
    try {
      const prepared = await preparePaymentProof(file);
      await cleanUnlinkedProof(proofOperation);
      const operation: ProofOperation = {
        file: prepared,
        requestKey: crypto.randomUUID(),
        mediaId: null,
        status: 'uploading',
        progress: 0,
      };
      rotateIdempotencyKeys();
      await uploadReplacement(operation);
    } catch (reason) {
      setProofError(reason instanceof Error ? reason.message : 'Payment proof could not be prepared.');
    } finally {
      proofWorkRef.current = false;
      setProofBusy(false);
    }
  };

  const retryUpload = async () => {
    if (!proofOperation || proofWorkRef.current || busy) return;
    proofWorkRef.current = true;
    setProofBusy(true);
    setProofError('');
    try {
      await uploadReplacement(proofOperation);
    } finally {
      proofWorkRef.current = false;
      setProofBusy(false);
    }
  };

  const save = async () => {
    if (!preview || busy || (!keepExistingProof && proofOperation?.status !== 'verified')) return;
    setBusy(true);
    setError('');
    try {
      const result = await correctPayment({
        payment,
        amount: Number(amount),
        method,
        receivedDate,
        reference,
        notes,
        replacementMediaId: keepExistingProof ? null : nextMediaId,
        reason,
        explanation,
        idempotencyKey,
        replacementPaymentIdempotencyKey,
        previewFingerprint: preview.previewFingerprint,
      });
      onSaved(result);
    } catch (reasonValue) {
      setError(reasonValue instanceof Error ? reasonValue.message : 'Payment correction could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    if (busy || proofBusy || closeTimerRef.current !== null) return;
    if (proofOperation?.mediaId) {
      void cleanupPaymentProof(proofOperation.mediaId).catch((reason) => {
        const detail = reason instanceof Error ? reason.message : 'The existing media retention policy kept the unlinked proof.';
        onProofCleanupNotice?.(`Unlinked proof was not immediately removed and remains subject to retention cleanup: ${detail}`);
      });
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onClose();
      return;
    }
    setClosing(true);
    closeTimerRef.current = window.setTimeout(onClose, 260);
  };

  useFinanceActionPage(pageRef, close);

  useEffect(() => () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
  }, []);

  return (
    <div ref={pageRef} className={`rent-finance-action-backdrop ${closing ? 'is-closing' : ''}`} role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) close();
    }}>
      <section className={`rent-finance-action-sidebar rent-correction-sidebar ${closing ? 'is-closing' : ''}`} role="dialog" aria-modal="true" aria-label="Edit payment">
        <header className="rent-finance-action-header">
          <button type="button" aria-label="Back" disabled={busy || proofBusy} onClick={close} className="disabled:opacity-50"><ChevronLeft size={20} /></button>
          <div><SplitBlurText as="h2" text="Edit Payment" className="rent-action-title" /><p>{payment.tenant_name} · {payment.receipt_number} · {formatINR(Number(payment.amount))}</p></div>
          <button type="button" aria-label="Close" disabled={busy || proofBusy} onClick={close} className="disabled:opacity-50"><X /></button>
        </header>
        <div className="rent-finance-action-body rent-correction-body">
        <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Corrections create a new receipt and preserve this original payment, its allocations and proof in the audit history. Payments cannot be deleted or cancelled here.</p>
        {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-sm">Corrected amount<input type="number" min="0.01" step="0.01" value={amount} onChange={(event) => changePayload(setAmount)(event.target.value)} className="mt-1 w-full rounded-xl border px-3 py-3" /></label>
          <label className="text-sm">Payment method<select value={method} onChange={(event) => changePayload(setMethod)(event.target.value as PaymentMethod)} className="mt-1 w-full rounded-xl border px-3 py-3">{methodOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
          <label className="text-sm">Payment received date<input type="date" value={receivedDate} onChange={(event) => changePayload(setReceivedDate)(event.target.value)} className="mt-1 w-full rounded-xl border px-3 py-3" /></label>
          <label className="text-sm">Transaction reference<input maxLength={120} value={reference} onChange={(event) => changePayload(setReference)(event.target.value)} className="mt-1 w-full rounded-xl border px-3 py-3" /></label>
          <label className="text-sm sm:col-span-2">Payment notes<textarea maxLength={500} value={notes} onChange={(event) => changePayload(setNotes)(event.target.value)} className="mt-1 w-full rounded-xl border px-3 py-3" rows={2} /></label>
          <label className="text-sm">Correction reason<select value={reason} onChange={(event) => changePayload(setReason)(event.target.value)} className="mt-1 w-full rounded-xl border px-3 py-3">{reasonOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="text-sm">Correction explanation<textarea required minLength={3} maxLength={500} value={explanation} onChange={(event) => changePayload(setExplanation)(event.target.value)} className="mt-1 w-full rounded-xl border px-3 py-3" rows={2} /></label>
        </div>

        <section className="mt-4 rounded-2xl border p-4">
          <h3 className="font-semibold">Payment proof</h3>
          {existingProofId && keepExistingProof && oldProofUrl && <img src={oldProofUrl} alt="Existing payment proof" className="mt-3 max-h-48 rounded-xl object-contain" />}
          {!existingProofId && keepExistingProof && <p className="mt-2 text-sm text-[#64748B]">No proof is currently attached. You can optionally add a replacement.</p>}
          {proofOperation && !keepExistingProof && proofUrl && <img src={proofUrl} alt="Replacement payment proof preview" className="mt-3 max-h-48 rounded-xl object-contain" />}
          {proofOperation && !keepExistingProof && <p className="mt-2 flex items-center gap-2 text-sm">
            {proofOperation.status === 'verified' ? <CheckCircle2 size={16} className="text-emerald-700" /> : <Upload size={16} />}
            {proofOperation.status === 'verified' ? 'Replacement proof verified' : proofOperation.status === 'failed' ? 'Upload failed' : proofOperation.status === 'verifying' ? 'Verifying image…' : `Uploading ${proofOperation.progress}%`}
          </p>}
          {proofBusy && <progress className="mt-2 w-full" max={100} value={proofOperation?.progress || 0} />}
          {proofError && <p role="alert" className="mt-2 text-sm text-red-700">{proofError}</p>}
          {proofNotice && <p role="status" className="mt-2 text-sm text-amber-800">{proofNotice}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {existingProofId && <button type="button" disabled={proofBusy || busy} onClick={() => {
              void cleanUnlinkedProof(proofOperation);
              setKeepExistingProof(true);
              setProofOperation(null);
              rotateIdempotencyKeys();
            }} className={`rounded-xl border px-3 py-2 text-sm disabled:opacity-50 ${keepExistingProof ? 'border-emerald-700 text-emerald-800' : ''}`}>Keep existing proof</button>}
            <button type="button" onClick={() => { setKeepExistingProof(false); rotateIdempotencyKeys(); }} className="rounded-xl border px-3 py-2 text-sm">Replace proof</button>
            {!keepExistingProof && <>
              <button type="button" disabled={proofBusy || busy} onClick={() => setCameraOpen(true)} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm disabled:opacity-50"><Camera size={16} /> Take Photo</button>
              <button type="button" disabled={proofBusy || busy} onClick={() => galleryInput.current?.click()} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm disabled:opacity-50"><Upload size={16} /> Upload Image</button>
              {proofOperation?.status === 'failed' && <button type="button" disabled={proofBusy || busy} onClick={() => void retryUpload()} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm disabled:opacity-50"><RefreshCw size={15} /> Retry</button>}
            </>}
          </div>
          <input ref={galleryInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => { void selectImage(event.target.files?.[0] || null); event.currentTarget.value = ''; }} />
          {proofOperation?.status !== 'verified' && !keepExistingProof && <p className="mt-2 text-xs text-[#64748B]">Save is disabled until a replacement image is verified. Uploads use the existing private proof bucket.</p>}
        </section>

        {preview && <section className="mt-4 rounded-2xl bg-emerald-50 p-4 text-sm">
          <h3 className="font-semibold text-emerald-950">Correction preview</h3>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <p>Original recorded payment: <b>{formatINR(preview.originalAmount)}</b></p>
            <p>Corrected actual payment: <b>{formatINR(preview.correctedAmount)}</b></p>
            <p>Difference: <b>{formatINR(preview.difference)}</b></p>
            <p>Previous affected-invoice outstanding: <b>{formatINR(preview.previousAffectedInvoiceOutstanding)}</b></p>
            <p>Updated affected-invoice outstanding: <b>{formatINR(preview.updatedAffectedInvoiceOutstanding)}</b></p>
            <p>Previous total tenant outstanding: <b>{formatINR(preview.previousTotalOutstanding)}</b></p>
            <p>Updated total tenant outstanding: <b>{formatINR(preview.updatedTotalOutstanding)}</b></p>
            <p>Invoice allocation capacity: <b>{formatINR(preview.availableAfterCorrection)}</b></p>
            <p>Replacement invoice allocations: <b>{formatINR(preview.replacementAllocationsTotal)}</b></p>
            <p>Previous authorized credit: <b>{formatINR(preview.previousAuthorizedCredit)}</b></p>
            <p>Updated authorized credit: <b>{formatINR(preview.updatedAuthorizedCredit)}</b></p>
            <p>Corrected amount left unallocated: <b>{formatINR(preview.correctedAmountUnallocated)}</b></p>
            <p>Separately verified prior balance: <b>{formatINR(preview.separatelyValidatedPreexistingUnallocated)}</b></p>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div><p className="font-medium">Previous allocations</p>{preview.previousAllocations.map((allocation) => <p key={allocation.invoiceId}>{allocation.invoiceNumber} · {allocation.periodStart}–{allocation.periodEnd}: {formatINR(allocation.amount)}</p>)}</div>
            <div><p className="font-medium">Corrected allocations</p>{preview.allocations.map((allocation) => <p key={allocation.invoiceId}>{allocation.invoiceNumber} · {allocation.periodStart}–{allocation.periodEnd}: {formatINR(allocation.amount)}</p>)}</div>
          </div>
          <div className="mt-3 rounded-xl border border-emerald-200 p-3">
            <p className="font-medium">Invoice-level changes</p>
            {preview.invoiceChanges.map((change) => (
              <p key={change.invoiceId} className="mt-1">
                {change.invoiceNumber} · allocation {formatINR(change.previousAllocation)} → {formatINR(change.updatedAllocation)}
                {' · '}outstanding {formatINR(change.previousOutstanding)} → {formatINR(change.updatedOutstanding)}
                {' · '}change {formatINR(change.outstandingChange)}
              </p>
            ))}
          </div>
        </section>}
        </div>
        <footer className="rent-finance-action-footer">
          <button type="button" disabled={busy || proofBusy} onClick={close} className="disabled:opacity-50">Cancel</button>
          <button type="button" disabled={busy || !preview || explanation.trim().length < 3 || proofBusy || (!keepExistingProof && proofOperation?.status !== 'verified')} onClick={() => void save()} className="disabled:opacity-50">{busy ? 'Saving correction…' : 'Save Correction'}</button>
        </footer>
      </section>
      {cameraOpen && <PaymentProofCamera onCapture={(file) => { setCameraOpen(false); void selectImage(file); }} onClose={() => setCameraOpen(false)} />}
    </div>
  );
}
