import React, { useEffect, useState } from 'react';
import { Navigate, Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { BellRing, CheckCircle2, ChevronRight, Clock, Coins, Download, History, Plus, Wallet } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { usePGFinder } from '../../context/PGFinderContext';
import { OwnerExpense } from '../../types/pgfinder';
import { formatINR, exportRowsToCsv } from '../../utils/formatters';
import { OwnerFinancePage as ExistingFinancePage } from './OwnerFinancePage';
import { currentMonth, LoadState, MonthPicker, monthLabel, PropertyPicker, scopedRoute } from './OwnerDashboardShared';
import { useOwnerDashboard } from './useOwnerDashboard';
import { RentManagementPage } from '../../features/rent/RentManagementPage';
import { ExpenseTrackerPage } from '../../features/expenses/ExpenseTrackerPage';

const categories: OwnerExpense['category'][] = ['Electricity', 'Water', 'Food', 'Groceries', 'Staff Salaries', 'Property Rent', 'Internet', 'Cleaning', 'Maintenance', 'Repairs', 'Furniture', 'Equipment', 'Laundry', 'Marketing', 'Licences', 'Other'];
const categoryGroup = (category: string) => ['Food', 'Groceries'].includes(category) ? 'Food & Mess' : ['Maintenance', 'Repairs', 'Cleaning', 'Furniture', 'Equipment'].includes(category) ? 'Maintenance' : ['Electricity', 'Water', 'Internet'].includes(category) ? 'Utilities' : category === 'Staff Salaries' ? 'Staff Salary' : 'Other';
const colors: Record<string, string> = { 'Food & Mess': '#059669', Maintenance: '#3B82F6', Utilities: '#F59E0B', 'Staff Salary': '#8B5CF6', Other: '#EC4899' };

export function OwnerFinanceRoute() {
  const { user } = useAuth(); const [params] = useSearchParams(); const location = useLocation();
  if (user && params.get('tab') === 'deposits') return <Navigate replace to={`/owner/security-deposits${params.get('propertyId') ? `?propertyId=${encodeURIComponent(params.get('propertyId')!)}` : ''}`} />;
  if (user && location.pathname.includes('/expenses')) return <ExpenseTrackerPage scope="OWNER_BUSINESS" />;
  if (user) return <RentManagementPage />;
  // Preserve the established local demo ledger, editing, receipts and reversal actions.
  return !user && (params.get('view') === 'ledger' || ['history', 'deposits'].includes(params.get('tab') || '')) ? <><p className="od-notice">Demo finance data. Changes are in memory only and are not production transactions.</p><ExistingFinancePage /></> : <OwnerFinanceRedesign />;
}
function OwnerFinanceRedesign() {
  const data = useOwnerDashboard(true); const context = usePGFinder(); const location = useLocation(); const navigate = useNavigate(); const [params] = useSearchParams();
  const expensesPage = location.pathname.includes('/expenses'); const adding = expensesPage && params.get('action') === 'add';
  const [month, setMonth] = useState(currentMonth); const [notice, setNotice] = useState(''); const [showAll, setShowAll] = useState(false);
  const propertyId = data.selected?.id;
  const incomingPropertyId = params.get('propertyId');
  useEffect(() => { if (incomingPropertyId) context.setOwnerSelectedPropertyId(incomingPropertyId); }, [incomingPropertyId, context.setOwnerSelectedPropertyId]);
  const invoices = context.rentInvoices.filter((i) => i.propertyId === propertyId && i.status !== 'Cancelled' && i.dueDate.startsWith(month));
  const collected = invoices.reduce((sum, i) => sum + Math.max(0, Number(i.paidAmount) || 0), 0);
  const pending = invoices.reduce((sum, i) => sum + Math.max(0, i.rentAmount + i.additionalCharges - i.paidAmount), 0);
  const percent = collected + pending ? Math.min(100, Math.max(0, Math.round(collected / (collected + pending) * 100))) : 0;
  const expenses = data.demo ? context.ownerExpenses.filter((e) => e.propertyId === propertyId && !e.reversed && e.date.startsWith(month)).sort((a, b) => b.date.localeCompare(a.date)) : [];
  const total = expenses.reduce((sum, e) => sum + e.amount, 0);
  const groups = Object.entries(colors).map(([name, color]) => ({ name, color, amount: expenses.filter((e) => categoryGroup(e.category) === name).reduce((sum, e) => sum + e.amount, 0) }));
  let angle = 0; const gradient = groups.map((group) => { const from = angle; angle += total ? group.amount / total * 360 : 0; return `${group.color} ${from}deg ${angle}deg`; }).join(', ');
  const trend = Array.from({ length: 6 }, (_, index) => { const date = new Date(`${month}-01T12:00:00`); date.setMonth(date.getMonth() - 5 + index); const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`; return { key, label: date.toLocaleDateString('en-IN', { month: 'short' }), amount: context.rentInvoices.filter((i) => i.propertyId === propertyId && i.status !== 'Cancelled' && i.dueDate.startsWith(key)).reduce((sum, i) => sum + Math.max(0, Number(i.paidAmount) || 0), 0) }; });
  const money = (amount: number) => data.demo ? formatINR(amount) : '—';
  const ledger = (tab: string) => navigate(scopedRoute(`/owner/finance?tab=${tab}&view=ledger&month=${month}`, propertyId));
  const unavailable = () => setNotice('Coming soon: live finance services are not connected yet.');
  if (adding) return <AddExpensePage propertyId={propertyId} data={data} onClose={() => navigate(scopedRoute('/owner/expenses', propertyId))} />;
  return <div className="od-page"><LoadState data={data} />{!data.loading && !data.error && <>
    <PropertyPicker data={data} /><MonthPicker value={month} onChange={(value) => { setMonth(value); setShowAll(false); }} />
    <p className="od-notice">{data.demo ? 'Demo data · changes are in memory only.' : 'Live finance is not connected. Amounts are unavailable; no payments or expenses will be recorded.'}</p>
    {!propertyId && <Link className="od-outline" to="/owner/properties">Add or approve a property to continue</Link>}
    {notice && <p role="status" className="od-notice">{notice}</p>}
    {!expensesPage ? <>
      <section className="od-panel"><div className="od-card-heading"><span className="od-icon od-more"><Wallet /></span><span><strong>Rent Collection</strong><small>{monthLabel(month)}</small></span></div><div className="od-amount">{money(collected)}</div><div className="od-progress-row"><progress max={100} value={data.demo ? percent : 0} aria-label="Collection percentage" /><span>{data.demo ? `${percent}%` : '—'}</span></div><div className="od-summary-split"><div className="od-collected"><CheckCircle2 size={18} /><small>Collected</small><strong>{money(collected)}</strong></div><div className="od-pending"><Clock size={18} /><small>Pending</small><strong>{money(pending)}</strong></div></div></section>
      <section className="od-panel od-actions">{[{ name: 'Collect Rent', icon: <Wallet />, action: () => ledger('rent') }, { name: 'Pending Rent', icon: <Clock />, action: () => navigate(scopedRoute(`/owner/finance?tab=rent&view=ledger&status=Unpaid&month=${month}`, propertyId)) }, { name: 'Payment History', icon: <History />, action: () => ledger('history') }, { name: 'Send Reminders', icon: <BellRing />, action: () => ledger('rent') }, { name: 'Download Report', icon: <Download />, action: () => exportRowsToCsv(`rent-${month}.csv`, ['Invoice', 'Expected', 'Collected', 'Pending'], invoices.map((i) => [i.id, i.rentAmount + i.additionalCharges, i.paidAmount, Math.max(0, i.rentAmount + i.additionalCharges - i.paidAmount)])) }].map((action) => <button key={action.name} onClick={() => data.demo && propertyId ? action.action() : unavailable()}><span className="od-icon od-more">{action.icon}</span><span>{action.name}</span><ChevronRight size={18} /></button>)}<Link className="od-outline" to={scopedRoute('/owner/security-deposits', propertyId)}>Security Deposits</Link></section>
      {params.get('tab') === 'deposits' && !data.demo && <p role="status" className="od-panel">Security deposit records are not connected yet.</p>}
      <section className="od-panel"><h2>Rent Collection Trend</h2>{data.demo ? <div className="od-trend" role="img" aria-label={trend.map((item) => `${item.label}: ${formatINR(item.amount)}`).join(', ')}>{trend.map((item) => <div key={item.key}><small>{formatINR(item.amount)}</small><div className={`od-bar ${item.key === currentMonth() ? 'od-bar-current' : ''}`} style={{ height: `${Math.max(2, item.amount / Math.max(1, ...trend.map((entry) => entry.amount)) * 110)}px` }} /><span>{item.label}</span></div>)}</div> : <p className="od-empty">Collection history will appear when live finance is available.</p>}</section>
    </> : <>
      <section className="od-panel"><div className="od-card-heading"><span className="od-icon od-amber"><Coins /></span><span><strong>Total Expenses</strong><small>{monthLabel(month)}</small></span></div><div className="od-amount">{money(total)}</div></section>
      <section className="od-panel"><h2>Expenses by Category</h2><div className="od-expense-chart"><div className="od-donut" role="img" aria-label={data.demo ? `Total expenses ${formatINR(total)}` : 'Expense totals unavailable'} style={{ background: total ? `conic-gradient(${gradient})` : 'var(--od-border)' }}><div><small>Total</small><strong>{money(total)}</strong></div></div><div className="od-legend">{groups.map((group) => <div key={group.name}><span style={{ background: group.color }} /><span>{group.name}</span><strong>{money(group.amount)}</strong><small>{data.demo ? `${total ? Math.round(group.amount / total * 100) : 0}%` : '—'}</small></div>)}</div></div></section>
      <Link to={scopedRoute('/owner/expenses?action=add', propertyId)} className="od-primary"><Plus size={18} /> Add Expense</Link>
      <section className="od-panel"><div className="od-section-title"><h2>Recent Expenses</h2><button onClick={() => setShowAll(!showAll)}>{showAll ? 'Show Recent' : 'View All'}</button></div>{expenses.length ? expenses.slice(0, showAll ? expenses.length : 5).map((expense) => <div className="od-expense-row" key={expense.id}><span className="od-icon" style={{ color: colors[categoryGroup(expense.category)], background: `${colors[categoryGroup(expense.category)]}18` }}><Coins /></span><span><strong>{expense.title}</strong><small>{expense.date}</small></span><strong>{formatINR(expense.amount)}</strong></div>) : <p className="od-empty">{data.demo ? 'No expenses recorded for this month.' : 'Expense records are not available yet.'}</p>}{data.demo && <Link className="od-outline" to={scopedRoute('/owner/expenses?view=ledger', propertyId)}>Manage expenses · edit, reverse or export</Link>}</section>
    </>}
  </>}</div>;
}

function AddExpensePage({ propertyId, data, onClose }: { propertyId?: string; data: ReturnType<typeof useOwnerDashboard>; onClose: () => void }) {
  const { addOwnerExpense } = usePGFinder();
  const [category, setCategory] = useState<OwnerExpense['category']>('Electricity'); const [amount, setAmount] = useState(''); const [date, setDate] = useState(() => { const now = new Date(); return `${currentMonth()}-${String(now.getDate()).padStart(2, '0')}`; });
  const [description, setDescription] = useState(''); const [method, setMethod] = useState<OwnerExpense['method']>('UPI'); const [vendor, setVendor] = useState(''); const [message, setMessage] = useState(''); const [saved, setSaved] = useState(false);
  return <div className="od-page od-form-page"><LoadState data={data} /><PropertyPicker data={data} /><p className="od-notice">{data.demo ? 'Demo only. This expense stays in memory and is lost on refresh.' : 'Expense saving is not connected yet. This form will not record a financial transaction.'}</p>
    <form className="od-panel od-form" onSubmit={(event) => { event.preventDefault(); if (!data.demo || !propertyId || saved) return; if (!description.trim() || !Number.isFinite(Number(amount)) || Number(amount) <= 0 || !date) { setMessage('Enter a description, valid date and an amount greater than zero.'); return; } addOwnerExpense({ propertyId, title: description.trim(), category, amount: Number(amount), date, method, vendor: vendor.trim() || 'Local Vendor', notes: description.trim(), recurring: false }); setSaved(true); setMessage('Demo expense added for this session only.'); }}>
      <label>Expense Category<span className="od-selector"><Coins size={18} /><select value={category} onChange={(e) => setCategory(e.target.value as OwnerExpense['category'])}>{categories.map((value) => <option key={value}>{value}</option>)}</select></span></label>
      <label>Amount (₹)<input required type="number" inputMode="decimal" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" /></label>
      <label>Expense Date<input required type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <label>Description<textarea required rows={4} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What was this expense for?" /></label>
      <label>Vendor (Optional)<input value={vendor} onChange={(e) => setVendor(e.target.value)} /></label>
      <label>Payment Method<select value={method} onChange={(e) => setMethod(e.target.value as OwnerExpense['method'])}>{['UPI', 'Bank Transfer', 'Cash', 'Card', 'Other'].map((value) => <option key={value}>{value}</option>)}</select></label>
      {message && <p role="status">{message}</p>}
      <button className="od-primary" type="submit" disabled={!data.demo || !propertyId || data.loading || !!data.error || saved}>Save Expense</button><button className="od-outline" type="button" onClick={onClose}>{saved ? 'Back to Expenses' : 'Cancel'}</button>
    </form>
  </div>;
}
