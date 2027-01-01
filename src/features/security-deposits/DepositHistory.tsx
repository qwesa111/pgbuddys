import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { ModalSheet } from '../../components/ui/Primitives';
import { depositHistory, depositKey, depositLabel, depositMoney } from './securityDepositApi';
import type { DepositTransaction } from './securityDepositTypes';
import { DepositProofView } from './DepositPaymentProofUploader';

export function DepositHistory({ stayId = '', propertyId = '', search = '', owner = false }: { stayId?: string; propertyId?: string; search?: string; owner?: boolean }) {
 const { user } = useAuth();
 const [page, setPage] = useState(0), [kind, setKind] = useState(''), [receipt, setReceipt] = useState<DepositTransaction | null>(null);
 const state = useQuery({ queryKey: [...depositKey, user?.id, 'history', stayId, propertyId, search, kind, page], queryFn: () => depositHistory(stayId, propertyId, search, kind, page), enabled: !!user });
 return <section className="sd-history" id="history"><div className="sd-heading"><h2>Transaction History</h2><label>Type<select value={kind} onChange={e => { setKind(e.target.value); setPage(0); }}><option value="">All types</option>{['COLLECTION', 'DEDUCTION', 'REFUND'].map(t => <option key={t}>{t}</option>)}</select></label></div>
  {state.isPending ? <div className="sd-skeleton" role="status">Loading transactions…</div> : state.error ? <p className="sd-error" role="alert">{state.error.message} <button onClick={() => void state.refetch()}>Retry</button></p> : <>
   {!state.data?.items.length && <p className="sd-card">No recorded transactions match these filters.</p>}
   <div className="sd-grid">{state.data?.items.map(t => <article className="sd-card" key={t.id}><div className="sd-heading"><strong>{depositLabel(t.kind === 'COLLECTION' ? 'DEPOSIT_COLLECTION' : t.kind === 'REFUND' ? 'DEPOSIT_REFUND' : 'DEPOSIT_DEDUCTION')}</strong><b>{depositMoney(t.amount)}</b></div><p>{t.tenant_name} · {t.property_name}</p><p>{t.payment_date} · {t.payment_method ? depositLabel(t.payment_method) : 'Approved settlement'}</p><small>{t.receipt_number}</small>
    <div className="sd-actions"><button onClick={() => setReceipt(t)}>View {t.kind === 'DEDUCTION' ? 'Statement' : 'Receipt'}</button>{!stayId && <Link to={`${owner ? '/owner/security-deposits' : '/tenant/security-deposit'}/${t.stay_id}`}>View Details</Link>}{t.media_id && <DepositProofView mediaId={t.media_id} />}</div>
   </article>)}</div>
   <div className="sd-pager"><button disabled={!page} onClick={() => setPage(page - 1)}>Previous</button><span>{state.data?.totalCount || 0} records · Page {page + 1}</span><button disabled={(page + 1) * 20 >= (state.data?.totalCount || 0)} onClick={() => setPage(page + 1)}>Next</button></div>
  </>}
  <ModalSheet open={!!receipt} onClose={() => setReceipt(null)} title={receipt?.kind === 'DEDUCTION' ? 'Settlement Statement' : 'Security Deposit Receipt'}>{receipt && <div className="sd-form"><strong>{receipt.receipt_number}</strong><h3>{receipt.tenant_name}</h3><p>{receipt.property_name}</p><p>{depositLabel(receipt.kind)}: {depositMoney(receipt.amount)}</p><p>{receipt.payment_date} · {receipt.payment_method && depositLabel(receipt.payment_method)}</p><p>Reference: {receipt.reference || '—'}</p><p>Notes: {receipt.notes || '—'}</p><p>Recorded by: {receipt.recorded_by_name || receipt.recorded_by}</p>{receipt.media_id && <DepositProofView mediaId={receipt.media_id} />}</div>}</ModalSheet>
 </section>;
}
