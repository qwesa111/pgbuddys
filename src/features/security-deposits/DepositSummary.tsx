import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { depositKey, getDeposit, depositMoney, depositLabel } from './securityDepositApi';
import type { Deposit } from './securityDepositTypes';
import './securityDeposits.css';

export function useDeposit(stayId: string) {
 const { user } = useAuth();
 return useQuery({ queryKey: [...depositKey, user?.id, 'detail', stayId], queryFn: () => getDeposit(stayId), enabled: !!stayId && !!user, staleTime: 15000 });
}
export function DepositProgress({ deposit }: { deposit: Deposit }) {
 const progress = deposit.agreed == null ? 0 : Number(deposit.agreed) === 0 ? 100 : Math.min(100, Number(deposit.collected) / Number(deposit.agreed) * 100);
 return <><div className="sd-progress" role="progressbar" aria-label="Security deposit collection" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}><span style={{ width: `${progress}%` }} /></div><span className={`sd-status sd-${deposit.collection_status.toLowerCase()}`}>{depositLabel(deposit.collection_status)}</span></>;
}
export function DepositAmounts({ deposit }: { deposit: Deposit }) {
 return <><dl className="sd-amounts"><div><dt>Agreed deposit</dt><dd>{depositMoney(deposit.agreed)}</dd></div><div><dt>Collected</dt><dd>{depositMoney(deposit.collected)}</dd></div><div><dt>{deposit.stay_status === 'ENDED' ? 'Uncollected at checkout' : 'Outstanding'}</dt><dd>{depositMoney(deposit.outstanding)}</dd></div></dl><DepositProgress deposit={deposit} /></>;
}
export function SettlementSummary({ deposit }: { deposit: Deposit }) {
 return <section className="sd-card"><h2>Security Deposit Settlement</h2><span className={`sd-status sd-${deposit.refund_status.toLowerCase()}`}>{depositLabel(deposit.refund_status)}</span>
  {!deposit.approved_at ? <p>Collected funds remain awaiting owner settlement review. No deductions or refunds are assumed.</p> : <>
   <dl className="sd-amounts">{[['Actual collected', deposit.collected], ['Approved deductions', deposit.deduction], ['Refundable', deposit.refundable], ['Already refunded', deposit.refunded], ['Remaining refund', deposit.refund_pending]].map(([label, amount]) => <div key={String(label)}><dt>{label}</dt><dd>{depositMoney(amount)}</dd></div>)}</dl>
   {(deposit.deductions || []).map((d, index) => <p key={index}>{d.reason}: {depositMoney(d.amount)}</p>)}
   <p>Checkout: {deposit.checkout_date} · Refund deadline: {deposit.refund_deadline || 'Not configured'}</p><small>Settlement approved {new Date(deposit.approved_at).toLocaleDateString('en-IN')}. Refunds reflect only recorded returns of money.</small>
  </>}
 </section>;
}
export function TenantSecurityDepositCard({ stayId, owner = false, settlement = false }: { stayId: string; owner?: boolean; settlement?: boolean }) {
 const state = useDeposit(stayId);
 return <section className="sd-compact tenant-panel"><h2><ShieldCheck size={18} /> Security Deposit</h2>
  {state.isPending ? <div className="sd-skeleton" role="status">Loading deposit…</div> : state.error ? <p className="sd-error" role="alert">{state.error.message} <button onClick={() => void state.refetch()}>Retry</button></p>
   : state.data && <><DepositAmounts deposit={state.data} />{settlement && <SettlementSummary deposit={state.data} />}
    <Link className="sd-link" to={owner ? `/owner/security-deposits/${stayId}?propertyId=${state.data.property_id}` : `/tenant/security-deposit/${stayId}`}>{settlement ? 'View Settlement Statement' : 'View Deposit Details'}</Link></>}
 </section>;
}
