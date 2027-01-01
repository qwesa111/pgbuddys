import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Wallet } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { usePGFinder } from '../../context/PGFinderContext';
import { useOwnerDashboard } from '../../pages/owner/useOwnerDashboard';
import { TenantAvatar } from '../rent/TenantAvatar';
import { depositKey, listDeposits, depositMoney, depositLabel, depositMedia } from './securityDepositApi';
import { DepositAmounts, useDeposit } from './DepositSummary';
import { DepositPaymentModal } from './DepositPaymentModal';
import { DepositHistory } from './DepositHistory';
import type { Deposit } from './securityDepositTypes';
import './securityDeposits.css';

export function SecurityDepositsPage() {
 const { user } = useAuth(); const properties = useOwnerDashboard(false, true); const context = usePGFinder();
 const [params, setParams] = useSearchParams();
 const propertyId = params.has('propertyId') ? params.get('propertyId') || '' : context.ownerSelectedPropertyId === 'ALL' ? '' : context.ownerSelectedPropertyId;
 const [tab, setTab] = useState('COLLECTIONS'), [search, setSearch] = useState(''), [debounced, setDebounced] = useState('');
 const [status, setStatus] = useState(''), [floor, setFloor] = useState(''), [room, setRoom] = useState(''), [page, setPage] = useState(0);
 const [table, setTable] = useState(false), [payment, setPayment] = useState<{ deposit: Deposit; refund: boolean } | null>(null), [notice, setNotice] = useState('');
 const stayId = params.get('stayId') || '';
 useEffect(() => { const incoming = params.get('propertyId'); if (incoming) context.setOwnerSelectedPropertyId(incoming); }, [params, context.setOwnerSelectedPropertyId]);
 const selected = useDeposit(stayId);
 useEffect(() => { const timer = setTimeout(() => { setDebounced(search); setPage(0); }, 300); return () => clearTimeout(timer); }, [search]);
 useEffect(() => { if (selected.data && params.get('collect') === '1') { if (Number(selected.data.outstanding) > 0 && !selected.data.approved_at) setPayment({ deposit: selected.data, refund: false }); params.delete('collect'); setParams(params, { replace: true }); } }, [selected.data, params, setParams]);
 useEffect(() => { if (user) void depositMedia({ action: 'cleanupAbandoned' }).catch(() => undefined); }, [user?.id]);
 const state = useQuery({ queryKey: [...depositKey, user?.id, 'list', propertyId, tab, debounced, status, floor, room, stayId, page],
  queryFn: () => listDeposits(propertyId, { search: debounced, status, floor, room, tab, stayId }, page), enabled: !!user });
 const summary = state.data?.summary;
 const changeProperty = (id: string) => { context.setOwnerSelectedPropertyId(id || 'ALL'); params.set('propertyId', id); params.delete('stayId'); params.delete('collect'); setParams(params); setPage(0); };
 const actions = (d: Deposit) => <div className="sd-actions"><Link to={`/owner/security-deposits/${d.stay_id}?propertyId=${d.property_id}`}>{tab === 'REFUNDS' ? 'View Settlement' : 'View Details'}</Link>
  <Link to={`/owner/security-deposits/${d.stay_id}?propertyId=${d.property_id}#history`}>{tab === 'REFUNDS' ? 'Refund History' : 'Payment History'}</Link>
  {tab !== 'REFUNDS' && Number(d.outstanding) > 0 && !d.approved_at && (d.stay_status === 'ACTIVE' || d.reconciliation_required) && <button onClick={() => setPayment({ deposit: d, refund: false })}>{d.stay_status === 'ENDED' ? 'Historical Collection' : 'Collect Deposit'}</button>}
  {tab === 'REFUNDS' && Number(d.refund_pending) > 0 && <button onClick={() => setPayment({ deposit: d, refund: true })}>Record Refund</button>}</div>;
 return <div className="sd-page"><header className="sd-heading"><div><h1><Wallet size={24} /> Security Deposits</h1><p>Collect deposits, review settlements and record money returned.</p></div></header>
  <div className="sd-filters"><label>Property<select value={propertyId} onChange={e => changeProperty(e.target.value)}><option value="">All properties</option>{properties.records.map(p => <option value={p.id} key={p.id}>{p.name}</option>)}</select></label><label>Tenant name or mobile<input type="search" maxLength={100} value={search} onChange={e => setSearch(e.target.value)} /></label>
   {tab !== 'HISTORY' && <><label>Status<select value={status} onChange={e => { setStatus(e.target.value); setPage(0); }}><option value="">All statuses</option>{(tab === 'REFUNDS' ? ['SETTLEMENT_REQUIRED', 'REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED', 'SETTLED'] : ['UNPAID', 'PARTIALLY_PAID', 'FULLY_PAID', 'NOT_REQUIRED', 'RECONCILIATION_REQUIRED']).map(s => <option key={s} value={s}>{depositLabel(s)}</option>)}</select></label><label>Floor<input maxLength={100} value={floor} onChange={e => { setFloor(e.target.value); setPage(0); }} /></label><label>Room<input maxLength={100} value={room} onChange={e => { setRoom(e.target.value); setPage(0); }} /></label></>}
  </div>
  {properties.error && <p role="alert" className="sd-error">{properties.error} <button onClick={properties.retry}>Retry properties</button></p>}
  {properties.total > 20 && <div className="sd-pager"><button disabled={!properties.page} onClick={() => properties.setPage(properties.page - 1)}>Previous properties</button><button disabled={(properties.page + 1) * 20 >= properties.total} onClick={() => properties.setPage(properties.page + 1)}>More properties</button></div>}
  {stayId && <button onClick={() => { params.delete('stayId'); setParams(params); setPage(0); }}>Clear selected tenant</button>}
  {selected.error && <p role="alert" className="sd-error">{selected.error.message}</p>}
  <div className="sd-summary">{[['Total Required', summary?.required], ['Total Collected', summary?.collected], ['Outstanding', summary?.outstanding], ['Refund Pending', summary?.refundPending], ...(tab === 'REFUNDS' ? [['Total Refunded', summary?.refunded]] : [])].map(([label, amount]) => <article className="sd-card" key={String(label)}><small>{label}</small><strong>{state.isFetching ? '…' : depositMoney(amount)}</strong></article>)}</div>
  <small>Across all matching records: required and outstanding cover active stays; collected covers all stays; refund pending covers approved balances for ended stays. Unknown deposits are excluded from totals.{summary?.reconciliationCount ? ` ${summary.reconciliationCount} account(s) require reconciliation.` : ''}</small>
  <nav className="sd-tabs" aria-label="Deposit views">{['COLLECTIONS', 'REFUNDS', 'HISTORY'].map(t => <button aria-pressed={tab === t} key={t} onClick={() => { setTab(t); setStatus(''); setFloor(''); setRoom(''); setPage(0); }}>{depositLabel(t)}</button>)}</nav>
  {notice && <p role="status" className="sd-success">{notice}</p>}
  {tab === 'HISTORY' ? <DepositHistory key={`${propertyId}:${debounced}:${stayId}`} propertyId={propertyId} stayId={stayId} search={debounced} owner /> : <>
   <div className="sd-heading"><span>{state.data?.totalCount || 0} matching accounts</span><button aria-pressed={table} onClick={() => setTable(!table)}>{table ? 'Card view' : 'Table view'}</button></div>
   {state.isPending ? <div className="sd-grid" role="status" aria-label="Loading deposits">{[1, 2, 3].map(n => <div className="sd-skeleton" key={n} />)}</div> : state.error ? <p role="alert" className="sd-error">{state.error.message} <button onClick={() => void state.refetch()}>Retry</button></p>
    : !state.data?.items.length ? <section className="sd-card">No deposit accounts match these filters.</section> : table ? <div className="sd-table-wrap"><table><thead><tr><th>Tenant / accommodation</th><th>Agreed</th><th>Collected</th><th>{tab === 'REFUNDS' ? 'Remaining refund' : 'Outstanding'}</th><th>Status</th><th>Actions</th></tr></thead><tbody>{state.data.items.map(d => <tr key={d.stay_id}><td>{d.tenant_name}<small>{d.property_name} · {d.floor_name} / {d.room_number} / {d.bed_code}</small></td><td>{depositMoney(d.agreed)}</td><td>{depositMoney(d.collected)}</td><td>{depositMoney(tab === 'REFUNDS' ? d.refund_pending : d.outstanding)}</td><td>{depositLabel(tab === 'REFUNDS' ? d.refund_status : d.collection_status)}</td><td><details><summary aria-label={`Actions for ${d.tenant_name}`}>•••</summary>{actions(d)}</details></td></tr>)}</tbody></table></div>
    : <div className="sd-grid">{state.data.items.map(d => <article className="sd-card" key={d.stay_id}><div className="sd-heading"><TenantAvatar mediaId={d.photo_media_id} name={d.tenant_name} /><div><h2>{d.tenant_name}</h2><small>{d.tenant_mobile}</small></div></div><p>{d.property_name}</p><p>{d.floor_name || 'Floor —'} · Room {d.room_number || '—'} · Bed {d.bed_code || '—'}</p><DepositAmounts deposit={d} />
     {tab === 'REFUNDS' && <><span className={`sd-status sd-${d.refund_status.toLowerCase()}`}>{depositLabel(d.refund_status)}</span><p>Checkout: {d.actual_checkout_date || '—'}</p><p>Deductions: {depositMoney(d.deduction)} · Refundable: {depositMoney(d.refundable)}</p><p>Refunded: {depositMoney(d.refunded)} · Remaining: {depositMoney(d.refund_pending)}</p><p>Deadline: {d.refund_deadline || 'Not configured'}</p></>}{actions(d)}</article>)}</div>}
   <div className="sd-pager"><button disabled={!page || state.isFetching} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page + 1}</span><button disabled={state.isFetching || (page + 1) * 20 >= (state.data?.totalCount || 0)} onClick={() => setPage(page + 1)}>Next</button></div>
  </>}
  {payment && <DepositPaymentModal deposit={payment.deposit} refund={payment.refund} onClose={() => setPayment(null)} onSaved={() => { setNotice(payment.refund ? 'Refund recorded.' : 'Collection recorded.'); setPayment(null); }} />}
 </div>;
}
