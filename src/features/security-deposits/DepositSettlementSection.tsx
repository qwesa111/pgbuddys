import type { Deduction } from './securityDepositTypes';
import { useEffect } from 'react';
import { DepositAmounts, useDeposit } from './DepositSummary';
import { depositMoney } from './securityDepositApi';
import { depositPaise } from './depositMoney';
import { Link } from 'react-router-dom';

export function DepositSettlementSection({ stayId, deductions, onChange, disabled = false, onUnresolvedChange }: { stayId: string; deductions: Deduction[]; onChange: (deductions: Deduction[]) => void; disabled?: boolean; onUnresolvedChange?: (unresolved: boolean) => void }) {
 const state = useDeposit(stayId);
 useEffect(() => {
  onUnresolvedChange?.(Boolean(state.data?.reconciliation_required || state.data?.agreed == null));
 }, [state.data?.agreed, state.data?.reconciliation_required, onUnresolvedChange]);
 if (state.isPending) return <div className="sd-skeleton" role="status">Loading deposit settlement…</div>;
 if (state.error || !state.data) return <p className="sd-error" role="alert">{state.error?.message || 'Deposit unavailable'} <button type="button" onClick={() => void state.refetch()}>Retry</button></p>;
 const deposit = state.data;
 const total = deductions.reduce((sum, deduction) => sum + (depositPaise(deduction.amount) ?? 0), 0);
 useEffect(() => { onUnresolvedChange?.(deposit.isPending ? false : Boolean(deposit.data?.reconciliation_required || deposit.data?.agreed == null)); }, [deposit.data?.agreed, deposit.data?.reconciliation_required, deposit.isPending, onUnresolvedChange]);
 return <section className="sd-form sd-card"><h3>Security Deposit Settlement</h3><DepositAmounts deposit={deposit} />
  {deposit.reconciliation_required || deposit.agreed == null ? <p className="sd-warning">Reconcile actual historical payments before approving settlement. <Link to={`/owner/security-deposits/${stayId}`}>Review deposit</Link></p> : null}
  <p>Refunds use actual collected funds. Uncollected deposit and rent arrears are not deductions.</p>
  <fieldset disabled={disabled || !!deposit.approved_at}>{deductions.map((deduction, index) => <div className="sd-deduction" key={index}>
   <label>Deduction amount<input required inputMode="decimal" value={deduction.amount} onChange={e => onChange(deductions.map((d, i) => i === index ? { ...d, amount: e.target.value } : d))} /></label>
   <label>Reason<input required minLength={3} maxLength={500} value={deduction.reason} onChange={e => onChange(deductions.map((d, i) => i === index ? { ...d, reason: e.target.value } : d))} /></label>
   <button type="button" onClick={() => onChange(deductions.filter((_, i) => i !== index))}>Remove deduction</button>
  </div>)}<button type="button" disabled={deductions.length >= 30} onClick={() => onChange([...deductions, { amount: '', reason: '' }])}>Add deduction</button></fieldset>
  <strong>Refundable: {depositMoney((Number(deposit.collected) * 100 - total) / 100)}</strong>
  {total > (depositPaise(deposit.collected) ?? 0) && <p className="sd-error" role="alert">Deductions exceed actual collected funds.</p>}
  <p>Refund Later preserves this amount after checkout. Record Refund opens a separate confirmation after checkout succeeds; only record money actually returned.</p>
 </section>;
}
