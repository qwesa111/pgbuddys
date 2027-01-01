import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Archive,
  ArrowDownToLine,
  ArrowLeft,
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  ChevronRight,
  CircleDollarSign,
  Edit3,
  FileImage,
  Filter,
  History,
  LayoutGrid,
  LockKeyhole,
  MoreVertical,
  Plus,
  Percent,
  Receipt,
  RefreshCw,
  Search,
  ShieldCheck,
  Target,
  Trash2,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../../auth/AuthContext';
import { ExpenseBillUploader } from './ExpenseBillUploader';
import type { ExpenseBillUploaderHandle } from './ExpenseBillUploader';
import { FullScreenActionPage } from '../../components/ui/FullScreenActionPage';
import { AnimatedCounter, SplitBlurText } from '../../components/ui/AnimationAndSkeleton';
import {
  amountToPaise,
  archiveExpense,
  archiveExpenseCategory,
  ExpenseCategory,
  ExpenseHistoryEvent,
  ExpenseMethod,
  ExpensePayload,
  ExpenseRecord,
  ExpenseRecurringSchedule,
  ExpenseScope,
  ExpenseSummary,
  getExpenseAuditHistory,
  getExpenseSummary,
  getRecurringExpenseHistory,
  istToday,
  listExpenses,
  listExpenseCategories,
  listOwnerExpenseProperties,
  listOwnerRentIncome,
  listRecurringExpenses,
  markRecurringExpensePaid,
  newExpenseIdempotencyKey,
  OwnerExpenseProperty,
  OwnerRentIncome,
  paiseToAmount,
  readExpenseBill,
  saveExpense,
  saveExpenseBudget,
  saveExpenseCategory,
  setRecurringExpenseAction,
  syncTenantRentPayments,
  updateRecurringExpense,
} from './expenseApi';
import { exportRowsToCsv, formatPaiseToINR } from '../../utils/formatters';
import './expenseTrackerPage.css';

type Section = 'overview' | 'history' | 'analytics' | 'recurring' | 'categories' | 'budgets';
type ExpenseFormDraft = {
  title: string;
  amount: string;
  categoryId: string;
  expenseDate: string;
  paymentMethod: ExpenseMethod | '';
  vendor: string;
  supplierMobile: string;
  referenceNumber: string;
  notes: string;
  recurring: boolean;
  recurringDay: string;
  remindersEnabled: boolean;
  attachmentId: string | null;
  propertyId: string;
};
type HistoryFilterDraft = {
  propertyId: string | null;
  categoryId: string;
  minAmount: string;
  maxAmount: string;
  method: string;
  preset: string;
  customFrom: string;
  customTo: string;
  recurring: 'ALL' | 'YES' | 'NO';
  attachment: 'ALL' | 'YES' | 'NO';
  state: 'ACTIVE' | 'ARCHIVED' | 'ALL';
};
type BudgetStatusFilter = 'ALL' | 'WITHIN' | 'APPROACHING' | 'EXCEEDED';
type BudgetFilterDraft = {
  propertyId: string | null;
  month: string;
  categoryId: string;
  status: BudgetStatusFilter;
};
type ExpenseBudget = ExpenseSummary['budgets'][number];

const PAGE_SIZE = 25;
const METHODS: Array<{ value: ExpenseMethod | ''; label: string }> = [
  { value: '', label: 'Unspecified' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CASH', label: 'Cash' },
  { value: 'DEBIT_CARD', label: 'Debit Card' },
  { value: 'CREDIT_CARD', label: 'Credit Card' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'OTHER', label: 'Other' },
];
const CATEGORY_ICONS: Record<string, LucideIcon> = {
  House: Building2,
  Building2,
  Utensils: CircleDollarSign,
  ShoppingBasket: Receipt,
  Bus: CircleDollarSign,
  GraduationCap: CircleDollarSign,
  Smartphone: CircleDollarSign,
  Wifi: CircleDollarSign,
  WashingMachine: CircleDollarSign,
  Zap: CircleDollarSign,
  ShoppingBag: Receipt,
  Film: CircleDollarSign,
  HeartPulse: ShieldCheck,
  Repeat: RefreshCw,
  Plane: CircleDollarSign,
  Sparkles: CircleDollarSign,
  Receipt,
  Users: CircleDollarSign,
  Droplets: CircleDollarSign,
  Fuel: CircleDollarSign,
  Wrench: CircleDollarSign,
  SprayCan: CircleDollarSign,
  Armchair: CircleDollarSign,
  ShieldCheck,
  Landmark: CircleDollarSign,
  FileCheck2: FileImage,
  Megaphone: CircleDollarSign,
  MonitorCog: CircleDollarSign,
  Banknote: Wallet,
  Wallet,
  Truck: CircleDollarSign,
  Recycle: CircleDollarSign,
  Bug: CircleDollarSign,
  BatteryCharging: CircleDollarSign,
  Ellipsis: CircleDollarSign,
};

const panelClass = 'rounded-2xl border border-[#E2E8F0] bg-white p-4 dark:border-[#374151] dark:bg-[#111827]';
const inputClass = 'h-10 w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm dark:border-[#374151] dark:bg-[#1F2937]';
const labelClass = 'block space-y-1.5 text-xs font-medium text-[#334155] dark:text-[#CBD5E1]';

function currentMonth() {
  return istToday().slice(0, 7);
}

function monthRange(month: string) {
  const [year, value] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, value, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, '0')}` };
}

function shiftedDate(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function monthShift(month: string, months: number) {
  const [year, value] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, value - 1 + months, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function rangeFor(
  preset: string,
  month: string,
  customFrom: string,
  customTo: string,
): { from: string | null; to: string } {
  const today = istToday();
  if (preset === 'TODAY') return { from: today, to: today };
  if (preset === 'WEEK') return { from: shiftedDate(today, -6), to: today };
  if (preset === 'MONTH') return { ...monthRange(month), to: month === currentMonth() ? today : monthRange(month).to };
  if (preset === 'LAST_MONTH') return monthRange(monthShift(currentMonth(), -1));
  if (preset === 'YEAR') return { from: `${today.slice(0, 4)}-01-01`, to: today };
  if (preset === 'CUSTOM') return { from: customFrom || null, to: customTo || today };
  return { from: null, to: today };
}

function formatDate(value: string) {
  const date = new Date(`${value.slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatMonth(value: string) {
  const date = new Date(`${value}-01T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

function categoryIcon(iconKey: string): LucideIcon {
  return CATEGORY_ICONS[iconKey] ?? Receipt;
}

function reportRange(
  mode: 'MONTHLY' | 'QUARTERLY' | 'YEARLY' | 'CUSTOM',
  month: string,
  customFrom: string,
  customTo: string,
) {
  if (mode === 'CUSTOM') return { from: customFrom, to: customTo || istToday() };
  const months = mode === 'QUARTERLY' ? 3 : mode === 'YEARLY' ? 12 : 1;
  const fromMonth = monthShift(month, -(months - 1));
  return { from: `${fromMonth}-01`, to: monthRange(month).to };
}

function IconBadge({ iconKey, color, size = 20 }: { iconKey: string; color: string; size?: number }) {
  const Icon = categoryIcon(iconKey);
  return (
    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={{ color, backgroundColor: `${color}18` }}>
      <Icon size={size} />
    </span>
  );
}

function SectionButton({ active, children, onClick }: { active: boolean; children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className={`min-h-10 shrink-0 rounded-xl px-3 text-xs font-semibold ${active ? 'bg-[#047857] text-white dark:bg-[#34D399] dark:text-[#0B1220]' : 'border border-[#E2E8F0] text-[#475569] dark:border-[#374151] dark:text-[#CBD5E1]'}`}>
      {children}
    </button>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className={`${panelClass} space-y-2 border-red-200 text-sm text-red-700 dark:border-red-900 dark:text-red-300`}>
      <p>{message}</p>
      <button type="button" onClick={onRetry} className="inline-flex items-center gap-1.5 font-semibold underline">
        <RefreshCw size={14} /> Retry
      </button>
    </div>
  );
}

function LoadingPanel({ rows = 3 }: { rows?: number }) {
  return (
    <div className={`${panelClass} space-y-3`} role="status" aria-label="Loading expenses">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="h-12 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
      ))}
    </div>
  );
}

function Overlay({ children, onClose, title }: { children: ReactNode; onClose: () => void; title: string }) {
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-950/60 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <section className="max-h-[94dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl dark:bg-[#111827] sm:rounded-3xl sm:p-6">
        <header className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close dialog" className="rounded-full p-2 hover:bg-slate-100 dark:hover:bg-slate-800"><X size={20} /></button>
        </header>
        {children}
      </section>
    </div>
  );
}

function ExpenseActionOverlay({
  owner,
  children,
  onClose,
  title,
  description,
  footer,
  panelClassName = '',
  backButton = false,
}: {
  owner: boolean;
  children: ReactNode;
  onClose: () => void;
  title: string;
  description?: string;
  footer?: ReactNode;
  panelClassName?: string;
  backButton?: boolean;
}) {
  if (owner) {
    return (
      <FullScreenActionPage
        title={title}
        description={description}
        backButton={backButton}
        className={`expense-tracker-action-page ${panelClassName}`}
        footer={footer}
        onClose={onClose}
      >
        {children}
      </FullScreenActionPage>
    );
  }
  return <Overlay title={title} onClose={onClose}>{children}</Overlay>;
}

function SecureBillPreview({ mediaId }: { mediaId: string }) {
  const [url, setUrl] = useState('');
  const [downloadUrl, setDownloadUrl] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void Promise.all([readExpenseBill(mediaId), readExpenseBill(mediaId, true)])
      .then(([preview, download]) => {
        if (active) {
          setUrl(preview.url);
          setDownloadUrl(download.url);
        }
      })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : 'Bill preview is unavailable.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [mediaId]);
  if (loading) return <p className="text-xs text-slate-500">Loading secure bill preview…</p>;
  if (error) return <p role="alert" className="text-xs text-red-600">{error}</p>;
  return <div className="space-y-2">
    <a href={url} target="_blank" rel="noreferrer" className="block w-fit">
      <img src={url} alt="Private bill attachment" className="max-h-[70vh] max-w-full rounded-xl border object-contain" />
    </a>
    <a href={downloadUrl} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold"><ArrowDownToLine size={14} />Download Bill</a>
  </div>;
}

export function ExpenseTrackerPage({ scope }: { scope: ExpenseScope }) {
  const { role, user } = useAuth();
  const [searchParams] = useSearchParams();
  const authorized = scope === 'TENANT_PERSONAL' ? role === 'TENANT' : role === 'PG_OWNER';
  const isOwner = scope === 'OWNER_BUSINESS';
  const today = istToday();
  const [section, setSection] = useState<Section>(() => {
    const requested = searchParams.get('tab');
    if (requested === 'analytics') return 'overview';
    if (requested === 'categories') return 'categories';
    return requested === 'history' || requested === 'recurring'
      || requested === 'budgets' ? requested : 'overview';
  });
  const [month, setMonth] = useState(currentMonth);
  const [propertyId, setPropertyId] = useState<string | null>(() => searchParams.get('propertyId'));
  const [properties, setProperties] = useState<OwnerExpenseProperty[]>([]);
  const [propertiesError, setPropertiesError] = useState('');
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [categoriesError, setCategoriesError] = useState('');
  const [summary, setSummary] = useState<ExpenseSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState('');
  const [analyticsSummary, setAnalyticsSummary] = useState<ExpenseSummary | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [analyticsError, setAnalyticsError] = useState('');
  const [history, setHistory] = useState<ExpenseRecord[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [filteredTotalPaise, setFilteredTotalPaise] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const [historyPage, setHistoryPage] = useState(0);
  const [historySearch, setHistorySearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [historyCategory, setHistoryCategory] = useState('');
  const [historyMethod, setHistoryMethod] = useState('');
  const [historyRecurring, setHistoryRecurring] = useState<'ALL' | 'YES' | 'NO'>('ALL');
  const [historyAttachment, setHistoryAttachment] = useState<'ALL' | 'YES' | 'NO'>('ALL');
  const [historyState, setHistoryState] = useState<'ACTIVE' | 'ARCHIVED' | 'ALL'>('ACTIVE');
  const [historyMinAmount, setHistoryMinAmount] = useState('');
  const [historyMaxAmount, setHistoryMaxAmount] = useState('');
  const [historyFilterOpen, setHistoryFilterOpen] = useState(false);
  const [historyFilterDraft, setHistoryFilterDraft] = useState<HistoryFilterDraft | null>(null);
  const [historyFilterError, setHistoryFilterError] = useState('');
  const [historyPreset, setHistoryPreset] = useState('MONTH');
  const [historyCustomFrom, setHistoryCustomFrom] = useState(`${currentMonth()}-01`);
  const [historyCustomTo, setHistoryCustomTo] = useState(today);
  const [historyMode, setHistoryMode] = useState<'ALL' | 'EXPENSES' | 'INCOME'>('EXPENSES');
  const [income, setIncome] = useState<OwnerRentIncome[]>([]);
  const [incomeTotal, setIncomeTotal] = useState(0);
  const [incomeAmount, setIncomeAmount] = useState(0);
  const [incomeError, setIncomeError] = useState('');
  const [incomeLoading, setIncomeLoading] = useState(false);
  const [recurring, setRecurring] = useState<ExpenseRecurringSchedule[]>([]);
  const [recurringLoading, setRecurringLoading] = useState(false);
  const [recurringError, setRecurringError] = useState('');
  const [recurringFilter, setRecurringFilter] = useState<'ACTIVE' | 'PAUSED' | 'ALL'>('ALL');
  const [reportMode, setReportMode] = useState<'MONTHLY' | 'QUARTERLY' | 'YEARLY' | 'CUSTOM'>('MONTHLY');
  const [reportCustomFrom, setReportCustomFrom] = useState(`${currentMonth()}-01`);
  const [reportCustomTo, setReportCustomTo] = useState(today);
  const [analyticsView, setAnalyticsView] = useState<'category' | 'trend'>('category');
  const [queryVersion, setQueryVersion] = useState(0);
  const [success, setSuccess] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(null);
  const [draft, setDraft] = useState<ExpenseFormDraft | null>(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [billBusy, setBillBusy] = useState(false);
  const [formReason, setFormReason] = useState('');
  const [detail, setDetail] = useState<ExpenseRecord | null>(null);
  const [auditTarget, setAuditTarget] = useState<ExpenseRecord | null>(null);
  const billUploaderRef = useRef<ExpenseBillUploaderHandle>(null);
  const [audit, setAudit] = useState<ExpenseHistoryEvent[]>([]);
  const [auditError, setAuditError] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [categoryEdit, setCategoryEdit] = useState<ExpenseCategory | null>(null);
  const [categoryIconKey, setCategoryIconKey] = useState('Receipt');
  const [categoryColor, setCategoryColor] = useState('#047857');
  const [categorySearch, setCategorySearch] = useState('');
  const [inlineCategoryOpen, setInlineCategoryOpen] = useState(false);
  const [inlineCategoryName, setInlineCategoryName] = useState('');
  const [categoryError, setCategoryError] = useState('');
  const [categoryBusy, setCategoryBusy] = useState(false);
  const [budgetCategory, setBudgetCategory] = useState('');
  const [budgetAmount, setBudgetAmount] = useState('');
  const [budgetThreshold, setBudgetThreshold] = useState('80');
  const [budgetError, setBudgetError] = useState('');
  const [budgetBusy, setBudgetBusy] = useState(false);
  const [budgetTab, setBudgetTab] = useState<'BUDGETS' | 'HISTORY'>('BUDGETS');
  const [budgetSearch, setBudgetSearch] = useState('');
  const [budgetFilterCategory, setBudgetFilterCategory] = useState('');
  const [budgetStatus, setBudgetStatus] = useState<BudgetStatusFilter>('ALL');
  const [budgetFilterOpen, setBudgetFilterOpen] = useState(false);
  const [budgetFilterDraft, setBudgetFilterDraft] = useState<BudgetFilterDraft | null>(null);
  const [budgetFilterError, setBudgetFilterError] = useState('');
  const [budgetFormOpen, setBudgetFormOpen] = useState(false);
  const [budgetFormPropertyId, setBudgetFormPropertyId] = useState('');
  const [budgetFormMonth, setBudgetFormMonth] = useState(currentMonth);
  const [editingBudget, setEditingBudget] = useState<ExpenseBudget | null>(null);
  const [viewingBudget, setViewingBudget] = useState<ExpenseBudget | null>(null);
  const [payingSchedule, setPayingSchedule] = useState<ExpenseRecurringSchedule | null>(null);
  const [payingAmount, setPayingAmount] = useState('');
  const [recurringEdit, setRecurringEdit] = useState<ExpenseRecurringSchedule | null>(null);
  const [recurringAmountInput, setRecurringAmountInput] = useState('');
  const [recurringReason, setRecurringReason] = useState('');
  const [recurringEditError, setRecurringEditError] = useState('');
  const [recurringHistory, setRecurringHistory] = useState<ExpenseHistoryEvent[] | null>(null);
  const [rentSyncBusy, setRentSyncBusy] = useState(false);
  const [rentSyncError, setRentSyncError] = useState('');
  const [actionError, setActionError] = useState('');
  const submissionKey = useRef<{ fingerprint: string; key: string } | null>(null);
  const recurringPaymentKey = useRef<{ fingerprint: string; key: string } | null>(null);
  const historyAmountFilterCache = useRef<{ key: string; items: ExpenseRecord[] } | null>(null);

  const monthDates = useMemo(() => monthRange(month), [month]);
  const analyticsDates = useMemo(
    () => reportRange(reportMode, month, reportCustomFrom, reportCustomTo),
    [reportMode, month, reportCustomFrom, reportCustomTo],
  );
  const historyDates = useMemo(
    () => rangeFor(historyPreset, month, historyCustomFrom, historyCustomTo),
    [historyPreset, month, historyCustomFrom, historyCustomTo],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => setAppliedSearch(historySearch.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [historySearch]);

  useEffect(() => {
    if (!authorized || !isOwner) return;
    let active = true;
    setPropertiesError('');
    void listOwnerExpenseProperties().then((items) => {
      if (!active) return;
      setProperties(items);
      setPropertyId((current) => current && items.some((item) => item.id === current) ? current : null);
    }).catch((reason: unknown) => {
      if (active) setPropertiesError(reason instanceof Error ? reason.message : 'Authorized properties could not be loaded.');
    });
    return () => { active = false; };
  }, [authorized, isOwner, queryVersion]);

  useEffect(() => {
    if (!authorized) return;
    let active = true;
    setCategoriesError('');
    void listExpenseCategories(scope)
      .then((items) => { if (active) setCategories(items); })
      .catch((reason: unknown) => {
        if (active) setCategoriesError(reason instanceof Error ? reason.message : 'Expense categories could not be loaded.');
      });
    return () => { active = false; };
  }, [authorized, scope, queryVersion]);

  useEffect(() => {
    if (!authorized) return;
    let active = true;
    setAnalyticsLoading(true);
    setAnalyticsError('');
    void getExpenseSummary(scope, isOwner ? propertyId : null, analyticsDates.from, analyticsDates.to)
      .then((result) => { if (active) setAnalyticsSummary(result); })
      .catch((reason: unknown) => {
        if (active) {
          setAnalyticsSummary(null);
          setAnalyticsError(reason instanceof Error ? reason.message : 'Expense analytics could not be loaded.');
        }
      })
      .finally(() => { if (active) setAnalyticsLoading(false); });
    return () => { active = false; };
  }, [authorized, scope, isOwner, propertyId, analyticsDates.from, analyticsDates.to, queryVersion]);

  useEffect(() => {
    if (!authorized) return;
    let active = true;
    setSummaryLoading(true);
    setSummaryError('');
    void getExpenseSummary(scope, isOwner ? propertyId : null, monthDates.from, monthDates.to)
      .then((result) => { if (active) setSummary(result); })
      .catch((reason: unknown) => {
        if (active) {
          setSummary(null);
          setSummaryError(reason instanceof Error ? reason.message : 'Expense summary could not be loaded.');
        }
      })
      .finally(() => { if (active) setSummaryLoading(false); });
    return () => { active = false; };
  }, [authorized, scope, isOwner, propertyId, monthDates.from, monthDates.to, queryVersion]);

  useEffect(() => {
    if (!authorized) return;
    let active = true;
    setHistoryLoading(true);
    setHistoryError('');
    const request = {
      scope,
      propertyId: isOwner ? propertyId : null,
      from: historyDates.from,
      to: historyDates.to,
      search: appliedSearch,
      categoryId: historyCategory || null,
      method: historyMethod || null,
      recurring: historyRecurring,
      attachment: historyAttachment,
      state: historyState,
    };
    const hasAmountRange = isOwner && (historyMinAmount !== '' || historyMaxAmount !== '');
    const amountRangeKey = JSON.stringify({ ...request, queryVersion });
    const loadHistory = async () => {
      if (!hasAmountRange) {
        const result = await listExpenses({
          ...request,
          limit: PAGE_SIZE,
          offset: historyPage * PAGE_SIZE,
        });
        if (!active) return;
        setHistory(result.items);
        setHistoryTotal(result.total);
        setFilteredTotalPaise(result.totalAmountPaise);
        return;
      }

      let allItems = historyAmountFilterCache.current?.key === amountRangeKey
        ? historyAmountFilterCache.current.items
        : null;
      if (!allItems) {
        allItems = [];
        let total = 0;
        let offset = 0;
        do {
          const result = await listExpenses({ ...request, limit: 100, offset });
          if (offset === 0) total = result.total;
          if (total > 10000) {
            throw new Error('Amount filtering is limited to 10,000 matching records. Narrow the date range and try again.');
          }
          if (!result.items.length && offset < total) {
            throw new Error('Expense records could not be fully loaded for amount filtering. Please retry.');
          }
          allItems.push(...result.items);
          offset += result.items.length;
        } while (offset < total);
        historyAmountFilterCache.current = { key: amountRangeKey, items: allItems };
      }

      const minimum = historyMinAmount ? amountToPaise(historyMinAmount) : null;
      const maximum = historyMaxAmount ? amountToPaise(historyMaxAmount) : null;
      const matches = allItems.filter((item) =>
        (minimum === null || item.amountPaise >= minimum)
        && (maximum === null || item.amountPaise <= maximum));
      if (!active) return;
      setHistory(matches.slice(historyPage * PAGE_SIZE, (historyPage + 1) * PAGE_SIZE));
      setHistoryTotal(matches.length);
      setFilteredTotalPaise(matches.reduce((sum, item) => sum + item.amountPaise, 0));
    };
    void loadHistory().catch((reason: unknown) => {
      if (!active) return;
      setHistory([]);
      setHistoryTotal(0);
      setFilteredTotalPaise(0);
      setHistoryError(reason instanceof Error ? reason.message : 'Expense history could not be loaded.');
    }).finally(() => { if (active) setHistoryLoading(false); });
    return () => { active = false; };
  }, [authorized, scope, isOwner, propertyId, historyDates.from, historyDates.to, appliedSearch,
    historyCategory, historyMethod, historyRecurring, historyAttachment, historyState, historyPage,
    historyMinAmount, historyMaxAmount, queryVersion]);

  useEffect(() => {
    if (!authorized || !isOwner || historyMode === 'EXPENSES') {
      setIncome([]);
      setIncomeTotal(0);
      setIncomeAmount(0);
      setIncomeError('');
      return;
    }
    let active = true;
    setIncomeLoading(true);
    setIncomeError('');
    void listOwnerRentIncome({
      propertyId,
      from: historyDates.from ?? '2000-01-01',
      to: historyDates.to,
      search: appliedSearch,
      limit: PAGE_SIZE,
      offset: historyPage * PAGE_SIZE,
    }).then((result) => {
      if (!active) return;
      setIncome(result.items);
      setIncomeTotal(result.total);
      setIncomeAmount(result.totalAmount);
    }).catch((reason: unknown) => {
      if (active) {
        setIncome([]);
        setIncomeTotal(0);
        setIncomeAmount(0);
        setIncomeError(reason instanceof Error ? reason.message : 'Rent income history could not be loaded.');
      }
    }).finally(() => { if (active) setIncomeLoading(false); });
    return () => { active = false; };
  }, [authorized, isOwner, historyMode, propertyId, historyDates.from, historyDates.to, appliedSearch, historyPage, queryVersion]);

  useEffect(() => {
    if (!authorized) return;
    let active = true;
    setRecurringLoading(true);
    setRecurringError('');
    void listRecurringExpenses(scope, isOwner ? propertyId : null)
      .then((items) => { if (active) setRecurring(items); })
      .catch((reason: unknown) => {
        if (active) {
          setRecurring([]);
          setRecurringError(reason instanceof Error ? reason.message : 'Recurring expenses could not be loaded.');
        }
      }).finally(() => { if (active) setRecurringLoading(false); });
    return () => { active = false; };
  }, [authorized, scope, isOwner, propertyId, queryVersion]);

  const notifyBusy = useCallback((busy: boolean) => setBillBusy(busy), []);

  const createDraft = () => {
    const defaultCategory = categories.find((item) => !item.archivedAt)?.id ?? '';
    submissionKey.current = null;
    setEditingExpense(null);
    setFormReason('');
    setFormError('');
    setDraft({
      title: '',
      amount: '',
      categoryId: defaultCategory,
      expenseDate: today,
      paymentMethod: '',
      vendor: '',
      supplierMobile: '',
      referenceNumber: '',
      notes: '',
      recurring: false,
      recurringDay: String(Number(today.slice(8, 10))),
      remindersEnabled: false,
      attachmentId: null,
      propertyId: propertyId ?? properties[0]?.id ?? '',
    });
    setFormOpen(true);
  };

  const editDraft = (expense: ExpenseRecord) => {
    if (expense.sourceRentPaymentId) return;
    const existingSchedule = recurring.find((item) => item.id === expense.recurringScheduleId);
    submissionKey.current = null;
    setEditingExpense(expense);
    setFormReason('');
    setFormError('');
    setDraft({
      title: expense.title,
      amount: paiseToAmount(expense.amountPaise),
      categoryId: expense.categoryId,
      expenseDate: expense.expenseDate,
      paymentMethod: expense.paymentMethod ?? '',
      vendor: expense.vendor ?? '',
      supplierMobile: expense.supplierMobile ?? '',
      referenceNumber: expense.referenceNumber ?? '',
      notes: expense.notes ?? '',
      recurring: Boolean(expense.recurringScheduleId),
      recurringDay: String(expense.recurringDay ?? existingSchedule?.anchorDay ?? Number(expense.expenseDate.slice(8, 10))),
      remindersEnabled: expense.remindersEnabled ?? existingSchedule?.remindersEnabled ?? false,
      attachmentId: expense.attachmentId,
      propertyId: expense.propertyId ?? '',
    });
    setFormOpen(true);
  };

  const refresh = () => {
    setQueryVersion((version) => version + 1);
    setSuccess('');
  };

  const saveDraft = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft || saving) return;
    setSaving(true);
    setFormError('');
    try {
      const amountPaise = amountToPaise(draft.amount);
      if (!draft.title.trim()) throw new Error('Enter an expense title.');
      if (!draft.categoryId) throw new Error('Choose an expense category.');
      if (draft.expenseDate > today) throw new Error('Expense date cannot be in the future.');
      if (isOwner && !draft.propertyId) throw new Error('Choose a property before saving a business expense.');
      if (billBusy) throw new Error('Wait for the bill upload and verification to finish.');
      const attachmentId = await billUploaderRef.current?.uploadPendingBill() ?? null;
      const payload: ExpensePayload = {
        propertyId: isOwner ? draft.propertyId : null,
        categoryId: draft.categoryId,
        title: draft.title.trim(),
        amountPaise,
        expenseDate: draft.expenseDate,
        paymentMethod: draft.paymentMethod || null,
        vendor: draft.vendor.trim() || null,
        supplierMobile: draft.supplierMobile.trim() || null,
        referenceNumber: draft.referenceNumber.trim() || null,
        notes: draft.notes.trim() || null,
        attachmentId,
        recurring: draft.recurring,
        recurringFrequency: 'MONTHLY',
        recurringDay: draft.recurring ? Number(draft.recurringDay) : null,
        remindersEnabled: draft.remindersEnabled,
      };
      const fingerprint = `${editingExpense?.id ?? 'new'}:${JSON.stringify(payload)}`;
      const idempotencyKey = submissionKey.current?.fingerprint === fingerprint
        ? submissionKey.current.key
        : newExpenseIdempotencyKey();
      submissionKey.current = { fingerprint, key: idempotencyKey };
      await saveExpense({
        scope,
        expenseId: editingExpense?.id,
        payload,
        idempotencyKey,
        expectedUpdatedAt: editingExpense?.updatedAt,
        reason: formReason.trim() || undefined,
      });
      setFormOpen(false);
      setDraft(null);
      submissionKey.current = null;
      setSuccess(editingExpense ? 'Expense updated.' : 'Expense recorded.');
      refresh();
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : 'Expense could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const askArchiveExpense = async (expense: ExpenseRecord) => {
    if (expense.sourceRentPaymentId) return;
    const reason = window.prompt(isOwner ? 'Reason for archiving this business expense:' : 'Reason for deleting this expense:');
    if (reason === null) return;
    setActionError('');
    try {
      await archiveExpense(expense.id, reason.trim());
      setSuccess(isOwner ? 'Expense archived with an audit record.' : 'Expense deleted from your active tracker.');
      if (detail?.id === expense.id) setDetail(null);
      refresh();
    } catch (reasonError) {
      setActionError(reasonError instanceof Error ? reasonError.message : 'Expense could not be archived.');
    }
  };

  const saveCategory = async (event: FormEvent) => {
    event.preventDefault();
    if (categoryBusy) return;
    setCategoryBusy(true);
    setCategoryError('');
    try {
      const result = await saveExpenseCategory(scope, {
        name: categoryName.trim(),
        iconKey: categoryIconKey,
        color: categoryColor,
        categoryId: categoryEdit?.id,
      });
      setCategories((current) => {
        const remaining = current.filter((category) => category.id !== result.id);
        return [...remaining, result].sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
      });
      if (draft && !categoryEdit) {
        setDraft((current) => current ? { ...current, categoryId: result.id } : current);
      }
      setCategoryName('');
      setCategoryEdit(null);
      setCategoryIconKey('Receipt');
      setCategoryColor('#047857');
    } catch (reason) {
      setCategoryError(reason instanceof Error ? reason.message : 'Category could not be saved.');
    } finally {
      setCategoryBusy(false);
    }
  };

  const saveInlineCategory = async () => {
    if (!inlineCategoryName.trim() || categoryBusy) return;
    setCategoryBusy(true);
    setFormError('');
    try {
      const result = await saveExpenseCategory(scope, {
        name: inlineCategoryName.trim(),
        iconKey: 'Receipt',
        color: '#047857',
      });
      setCategories((current) => [...current.filter((item) => item.id !== result.id), result]
        .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name)));
      setDraft((current) => current ? { ...current, categoryId: result.id } : current);
      setInlineCategoryName('');
      setInlineCategoryOpen(false);
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : 'Category could not be saved.');
    } finally {
      setCategoryBusy(false);
    }
  };

  const handleArchiveCategory = async (category: ExpenseCategory, archive: boolean) => {
    setCategoryError('');
    try {
      await archiveExpenseCategory(scope, category.id, archive);
      setQueryVersion((version) => version + 1);
    } catch (reason) {
      setCategoryError(reason instanceof Error ? reason.message : 'Category could not be updated.');
    }
  };

  const openHistoryFilters = () => {
    setHistoryFilterError('');
    setHistoryFilterDraft({
      propertyId,
      categoryId: historyCategory,
      minAmount: historyMinAmount,
      maxAmount: historyMaxAmount,
      method: historyMethod,
      preset: historyPreset,
      customFrom: historyCustomFrom,
      customTo: historyCustomTo,
      recurring: historyRecurring,
      attachment: historyAttachment,
      state: historyState,
    });
    setHistoryFilterOpen(true);
  };

  const clearHistoryFilterDraft = () => {
    setHistoryFilterError('');
    setHistoryFilterDraft({
      propertyId: null,
      categoryId: '',
      minAmount: '',
      maxAmount: '',
      method: '',
      preset: 'ALL',
      customFrom: '',
      customTo: '',
      recurring: 'ALL',
      attachment: 'ALL',
      state: 'ACTIVE',
    });
  };

  const applyHistoryFilters = () => {
    if (!historyFilterDraft) return;
    setHistoryFilterError('');
    try {
      const minimum = historyFilterDraft.minAmount.trim() ? amountToPaise(historyFilterDraft.minAmount) : null;
      const maximum = historyFilterDraft.maxAmount.trim() ? amountToPaise(historyFilterDraft.maxAmount) : null;
      if (minimum !== null && maximum !== null && minimum > maximum) {
        throw new Error('Minimum amount cannot be greater than maximum amount.');
      }
      if (historyFilterDraft.preset === 'CUSTOM'
        && historyFilterDraft.customFrom && historyFilterDraft.customTo
        && historyFilterDraft.customFrom > historyFilterDraft.customTo) {
        throw new Error('From date must be on or before To date.');
      }
      setPropertyId(historyFilterDraft.propertyId);
      setHistoryCategory(historyFilterDraft.categoryId);
      setHistoryMinAmount(historyFilterDraft.minAmount.trim());
      setHistoryMaxAmount(historyFilterDraft.maxAmount.trim());
      setHistoryMethod(historyFilterDraft.method);
      setHistoryPreset(historyFilterDraft.preset);
      setHistoryCustomFrom(historyFilterDraft.customFrom);
      setHistoryCustomTo(historyFilterDraft.customTo);
      setHistoryRecurring(historyFilterDraft.recurring);
      setHistoryAttachment(historyFilterDraft.attachment);
      setHistoryState(historyFilterDraft.state);
      setHistoryPage(0);
      setHistoryFilterOpen(false);
    } catch (reason) {
      setHistoryFilterError(reason instanceof Error ? reason.message : 'Review the selected filters.');
    }
  };

  const openBudgetForm = (budget: ExpenseBudget | null = null) => {
    setEditingBudget(budget);
    setBudgetFormPropertyId(propertyId ?? (budget ? '' : properties[0]?.id ?? ''));
    setBudgetFormMonth(month);
    setBudgetCategory(budget?.categoryId ?? '');
    setBudgetAmount(budget ? paiseToAmount(budget.limitPaise) : '');
    setBudgetThreshold(String(budget?.alertThresholdPct ?? 80));
    setBudgetError('');
    setBudgetFormOpen(true);
  };

  const openBudgetFilters = () => {
    setBudgetFilterError('');
    setBudgetFilterDraft({ propertyId, month, categoryId: budgetFilterCategory, status: budgetStatus });
    setBudgetFilterOpen(true);
  };

  const clearBudgetFilterDraft = () => {
    setBudgetFilterError('');
    setBudgetFilterDraft({ propertyId: null, month: currentMonth(), categoryId: '', status: 'ALL' });
  };

  const applyBudgetFilters = () => {
    if (!budgetFilterDraft) return;
    if (!/^\d{4}-\d{2}$/.test(budgetFilterDraft.month)) {
      setBudgetFilterError('Select a valid month.');
      return;
    }
    setBudgetFilterError('');
    setPropertyId(budgetFilterDraft.propertyId);
    setMonth(budgetFilterDraft.month);
    setBudgetFilterCategory(budgetFilterDraft.categoryId);
    setBudgetStatus(budgetFilterDraft.status);
    setHistoryPage(0);
    setBudgetFilterOpen(false);
  };

  const handleSaveBudget = async (event: FormEvent) => {
    event.preventDefault();
    setBudgetBusy(true);
    setBudgetError('');
    try {
      const limitPaise = amountToPaise(budgetAmount);
      await saveExpenseBudget({
        scope,
        propertyId: isOwner ? (budgetFormOpen ? budgetFormPropertyId || null : propertyId) : null,
        monthStart: isOwner && budgetFormOpen ? `${budgetFormMonth}-01` : monthDates.from,
        categoryId: budgetCategory || null,
        limitPaise,
        threshold: Number(budgetThreshold),
      });
      if (isOwner && budgetFormOpen) {
        setPropertyId(budgetFormPropertyId || null);
        setMonth(budgetFormMonth);
        setBudgetFormOpen(false);
        setEditingBudget(null);
        setBudgetTab('BUDGETS');
      }
      setBudgetAmount('');
      setSuccess('Budget saved.');
      refresh();
    } catch (reason) {
      setBudgetError(reason instanceof Error ? reason.message : 'Budget could not be saved.');
    } finally {
      setBudgetBusy(false);
    }
  };

  const handleRecurringAction = async (schedule: ExpenseRecurringSchedule, action: 'PAUSE' | 'RESUME' | 'ARCHIVE') => {
    try {
      await setRecurringExpenseAction(schedule.id, action);
      setSuccess(`Recurring expense ${action.toLowerCase()}.`);
      refresh();
    } catch (reason) {
      setRecurringError(reason instanceof Error ? reason.message : 'Recurring expense could not be updated.');
    }
  };

  const handleMarkRecurringPaid = async (event: FormEvent) => {
    event.preventDefault();
    if (!payingSchedule) return;
    try {
      const amountPaise = amountToPaise(payingAmount);
      const fingerprint = `${payingSchedule.id}:${payingSchedule.nextDueDate}:${amountPaise}`;
      const idempotencyKey = recurringPaymentKey.current?.fingerprint === fingerprint
        ? recurringPaymentKey.current.key
        : newExpenseIdempotencyKey();
      recurringPaymentKey.current = { fingerprint, key: idempotencyKey };
      await markRecurringExpensePaid(payingSchedule, amountPaise, idempotencyKey);
      setPayingSchedule(null);
      setPayingAmount('');
      recurringPaymentKey.current = null;
      setSuccess('Recurring occurrence recorded once.');
      refresh();
    } catch (reason) {
      setRecurringError(reason instanceof Error ? reason.message : 'Recurring expense could not be confirmed.');
    }
  };

  const handleSaveRecurring = async (event: FormEvent) => {
    event.preventDefault();
    if (!recurringEdit) return;
    setRecurringEditError('');
    try {
      await updateRecurringExpense({
        scheduleId: recurringEdit.id,
        expectedUpdatedAt: recurringEdit.updatedAt,
        reason: recurringReason.trim() || undefined,
        payload: {
          title: recurringEdit.title,
          amountPaise: amountToPaise(recurringAmountInput),
          categoryId: recurringEdit.categoryId,
          paymentMethod: recurringEdit.paymentMethod,
          vendor: recurringEdit.vendor,
          supplierMobile: recurringEdit.supplierMobile,
          referenceNumber: recurringEdit.referenceNumber,
          notes: recurringEdit.notes,
          anchorDay: recurringEdit.anchorDay,
          remindersEnabled: recurringEdit.remindersEnabled,
        },
      });
      setRecurringEdit(null);
      setRecurringReason('');
      refresh();
    } catch (reason) {
      setRecurringEditError(reason instanceof Error ? reason.message : 'Recurring expense could not be updated.');
    }
  };

  const showExpenseAudit = async (expense: ExpenseRecord) => {
    setAuditTarget(expense);
    setAuditError('');
    setAudit([]);
    try {
      setAudit(await getExpenseAuditHistory(expense.id));
    } catch (reason) {
      setAuditError(reason instanceof Error ? reason.message : 'Edit history could not be loaded.');
    }
  };

  const showRecurringHistory = async (schedule: ExpenseRecurringSchedule) => {
    setRecurringEdit(schedule);
    setRecurringAmountInput(paiseToAmount(schedule.expectedAmountPaise));
    setRecurringHistory([]);
    setRecurringEditError('');
    try {
      setRecurringHistory(await getRecurringExpenseHistory(schedule.id));
    } catch (reason) {
      setRecurringHistory([]);
      setRecurringEditError(reason instanceof Error ? reason.message : 'Recurring history could not be loaded.');
    }
  };

  const syncRent = async () => {
    setRentSyncBusy(true);
    setRentSyncError('');
    try {
      const result = await syncTenantRentPayments();
      setSuccess(`Rent records updated: ${result.inserted} added, ${result.superseded} superseded.`);
      refresh();
    } catch (reason) {
      setRentSyncError(reason instanceof Error ? reason.message : 'Rent payments could not be imported.');
    } finally {
      setRentSyncBusy(false);
    }
  };

  const historyQuery = {
    scope,
    propertyId: isOwner ? propertyId : null,
    from: historyDates.from,
    to: historyDates.to,
    search: appliedSearch,
    categoryId: historyCategory || null,
    method: historyMethod || null,
    recurring: historyRecurring,
    attachment: historyAttachment,
    state: historyState,
  };

  const exportHistory = async () => {
    try {
      const all: ExpenseRecord[] = [];
      let total = 0;
      for (let offset = 0; offset === 0 || offset < Math.min(total, 10000); offset += 100) {
        const result = await listExpenses({ ...historyQuery, limit: 100, offset });
        if (offset === 0) total = result.total;
        all.push(...result.items);
      }
      if (total > all.length) throw new Error('Export exceeds 10,000 rows. Narrow the date range and try again.');
      const minimum = isOwner && historyMinAmount ? amountToPaise(historyMinAmount) : null;
      const maximum = isOwner && historyMaxAmount ? amountToPaise(historyMaxAmount) : null;
      const exportItems = all.filter((item) =>
        (minimum === null || item.amountPaise >= minimum)
        && (maximum === null || item.amountPaise <= maximum));
      exportRowsToCsv(
        `${isOwner ? 'pg-business' : 'personal'}-expenses.csv`,
        ['Expense ID', 'Date', 'Property', 'Title', 'Category', 'Vendor', 'Method', 'Amount INR', 'Status', 'Receipt'],
        exportItems.map((expense) => [
          expense.id,
          expense.expenseDate,
          expense.propertyName ?? '',
          expense.title,
          expense.categoryName,
          expense.vendor ?? '',
          expense.paymentMethod ?? 'Unspecified',
          paiseToAmount(expense.amountPaise),
          expense.archivedAt ? 'Archived' : expense.sourceRentPaymentActive ? 'Recorded' : 'Superseded rent payment',
          expense.hasAttachment ? 'Attached' : '',
        ]),
      );
    } catch (reason) {
      setHistoryError(reason instanceof Error ? reason.message : 'CSV export failed.');
    }
  };

  const exportIncome = async () => {
    try {
      const all: OwnerRentIncome[] = [];
      let total = incomeTotal;
      for (let offset = 0; offset < Math.min(total, 10000); offset += 100) {
        const result = await listOwnerRentIncome({
          propertyId,
          from: historyDates.from ?? '2000-01-01',
          to: historyDates.to,
          search: appliedSearch,
          limit: 100,
          offset,
        });
        all.push(...result.items);
        total = result.total;
      }
      if (total > all.length) throw new Error('Export exceeds 10,000 rows. Narrow the date range and try again.');
      exportRowsToCsv('pg-rent-income.csv',
        ['Payment ID', 'Date', 'Property', 'Tenant', 'Amount INR', 'Method', 'Receipt Number', 'Reference'],
        all.map((payment) => [payment.id, payment.receivedDate, payment.propertyName, payment.tenantName,
          payment.amount, payment.paymentMethod, payment.receiptNumber, payment.reference ?? '']));
    } catch (reason) {
      setIncomeError(reason instanceof Error ? reason.message : 'Rent income export failed.');
    }
  };

  if (!authorized) {
    return <div role="alert" className={panelClass}>This expense tracker is available only to the matching authenticated account role.</div>;
  }

  const title = isOwner ? 'Expense Tracker' : 'Expense Tracker';
  const sections: Array<{ id: Section; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'history', label: 'History' },
    { id: 'analytics', label: 'Analytics' },
    { id: 'recurring', label: 'Recurring' },
    { id: 'categories', label: 'Categories' },
    { id: 'budgets', label: 'Budgets' },
  ];
  const sectionIcons: Record<Section, LucideIcon> = {
    overview: BarChart3,
    history: History,
    analytics: TrendingUp,
    recurring: RefreshCw,
    categories: LayoutGrid,
    budgets: ShieldCheck,
  };
  const visibleSections = sections.filter((item) => item.id === 'overview' || item.id === 'history'
    || item.id === 'recurring' || item.id === 'budgets');
  const activeRecurring = recurring.filter((item) => item.status === 'ACTIVE');
  const visibleRecurring = recurring.filter((item) => item.status === recurringFilter
    || (recurringFilter === 'ALL' && item.status !== 'ARCHIVED'));
  const historyActiveFilterCount = [
    propertyId !== null,
    Boolean(historyCategory),
    Boolean(historyMinAmount),
    Boolean(historyMaxAmount),
    Boolean(historyMethod),
    historyPreset !== 'MONTH',
    historyRecurring !== 'ALL',
    historyAttachment !== 'ALL',
    historyState !== 'ACTIVE',
  ].filter(Boolean).length;
  const budgetActiveFilterCount = [
    propertyId !== null,
    month !== currentMonth(),
    Boolean(budgetFilterCategory),
    budgetStatus !== 'ALL',
  ].filter(Boolean).length;
  const budgetUsagePct = (budget: ExpenseBudget) => budget.limitPaise > 0
    ? Math.round(budget.spentPaise / budget.limitPaise * 100)
    : 0;
  const budgetStatusFor = (budget: ExpenseBudget): Exclude<BudgetStatusFilter, 'ALL'> => {
    const usage = budgetUsagePct(budget);
    if (usage >= 100) return 'EXCEEDED';
    return usage >= budget.alertThresholdPct ? 'APPROACHING' : 'WITHIN';
  };
  const visibleBudgets = (summary?.budgets ?? []).filter((budget) => {
    const search = budgetSearch.trim().toLowerCase();
    const selectedPropertyName = properties.find((item) => item.id === propertyId)?.name ?? 'All Properties';
    const matchesSearch = !search || `${budget.categoryName ?? 'Overall monthly budget'} ${month} ${selectedPropertyName}`.toLowerCase().includes(search);
    const matchesCategory = !budgetFilterCategory
      || (budgetFilterCategory === '__overall' ? budget.categoryId === null : budget.categoryId === budgetFilterCategory);
    const matchesStatus = budgetStatus === 'ALL' || budgetStatusFor(budget) === budgetStatus;
    return matchesSearch && matchesCategory && matchesStatus;
  });
  const overallBudgets = visibleBudgets.filter((budget) => budget.categoryId === null);
  const categoryBudgets = visibleBudgets.filter((budget) => budget.categoryId !== null);
  const renderBudgetCard = (budget: ExpenseBudget, historyRecord = false, includeActions = true) => {
    const usage = budgetUsagePct(budget);
    const status = budgetStatusFor(budget);
    const category = categories.find((item) => item.id === budget.categoryId);
    const remaining = budget.limitPaise - budget.spentPaise;
    const statusLabel = status === 'EXCEEDED' ? 'Limit reached or exceeded'
      : status === 'APPROACHING' ? 'Approaching limit' : 'Within budget';
    const statusClass = status === 'EXCEEDED' ? 'expense-budget-status-exceeded'
      : status === 'APPROACHING' ? 'expense-budget-status-approaching' : 'expense-budget-status-within';
    return (
      <article key={budget.id} className={`expense-budget-card ${statusClass}`}>
        <div className="flex min-w-0 items-start gap-3">
          <IconBadge iconKey={category?.iconKey ?? 'Wallet'} color={category?.color ?? '#047857'} size={18} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
              <strong className="min-w-0 flex-1 break-words text-sm">{budget.categoryName ?? 'Overall monthly budget'}</strong>
              <span className="shrink-0 text-right text-xs font-bold">{formatPaiseToINR(budget.limitPaise)} limit</span>
            </div>
            {historyRecord && <p className="mt-1 text-[11px] text-slate-500">Budget month · {formatMonth(month)}</p>}
            <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-xs">
              <span>Spent <strong>{formatPaiseToINR(budget.spentPaise)}</strong></span>
              <span className={remaining < 0 ? 'font-semibold text-red-700 dark:text-red-300' : 'text-slate-600 dark:text-slate-300'}>
                {remaining < 0 ? `Exceeded by ${formatPaiseToINR(Math.abs(remaining))}` : `${formatPaiseToINR(remaining)} remaining`}
              </span>
            </div>
          </div>
        </div>
        <div className="expense-budget-progress" role="progressbar" aria-label={`${budget.categoryName ?? 'Overall'} budget usage`}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.max(0, usage))}>
          <span style={{ width: `${Math.min(100, Math.max(0, usage))}%` }} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={`expense-budget-status-pill ${statusClass}`}>{statusLabel}</span>
          <span className="text-xs font-bold tabular-nums">{usage}% used</span>
          <span className="text-[10px] text-slate-500">Alert at {budget.alertThresholdPct}%</span>
        </div>
        {includeActions && <div className="flex justify-end gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
          <button type="button" onClick={() => setViewingBudget(budget)} className="expense-budget-action">View</button>
          <button type="button" disabled={!propertyId} title={!propertyId ? 'Select one property to edit this budget.' : undefined}
            onClick={() => openBudgetForm(budget)} className="expense-budget-action">Edit</button>
        </div>}
      </article>
    );
  };
  const reportPercent = summary?.previousExpensePaise
    ? Math.round((summary.totalExpensePaise - summary.previousExpensePaise) / summary.previousExpensePaise * 100)
    : null;
  const totalMonthlyRecurringPaise = activeRecurring.reduce((sum, item) => sum + item.expectedAmountPaise, 0);
  const analyticsDayCount = Math.max(1, Math.floor(
    (Date.parse(`${analyticsDates.to}T00:00:00Z`) - Date.parse(`${analyticsDates.from}T00:00:00Z`)) / 86400000,
  ) + 1);

  return (
    <main className={`mx-auto max-w-7xl space-y-5 px-3 pb-24 pt-4 sm:px-5 lg:px-7 ${isOwner ? 'expense-tracker-owner' : 'expense-tracker-owner expense-tracker-tenant'}`}>
      <header className={`flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between ${isOwner ? `expense-owner-mobile-header ${section === 'overview' ? 'expense-owner-overview-header' : ''}` : `expense-owner-mobile-header ${section === 'overview' ? 'expense-owner-overview-header' : ''}`}`}>
        <div className="flex items-start gap-3">
          <Link to={isOwner ? '/owner/dashboard' : '/tenant/dashboard'} aria-label={isOwner ? 'Back to PG Owner Dashboard Home' : 'Back to Tenant Dashboard'}
            className="mt-0.5 rounded-xl border border-[#E2E8F0] p-2 dark:border-[#374151] expense-owner-header-back"><ArrowLeft size={17} /></Link>
          <div>
            {isOwner
              ? <SplitBlurText as="h1" text={title} className="text-xl font-bold font-display text-white sm:text-2xl" />
              : <h1 className="text-xl font-bold font-display sm:text-2xl">{title}</h1>}
            <p className="mt-1 flex items-center gap-1.5 text-xs text-[#64748B] dark:text-[#9CA3AF]">
              {isOwner ? <Building2 size={14} /> : <LockKeyhole size={14} />}
              {isOwner ? 'Manage your PG business expenses' : 'Track and manage your personal spending. Your records stay private.'}
            </p>
          </div>
        </div>
        <button type="button" onClick={createDraft}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#047857] px-5 text-sm font-semibold text-white dark:bg-[#34D399] dark:text-[#0B1220] expense-owner-header-cta">
          <Plus size={18} /> {isOwner ? 'Add Business Expense' : 'Add Expense'}
        </button>
      </header>

      {success && (
        <div role="status" className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          <span>{success}</span><button type="button" onClick={() => setSuccess('')} aria-label="Dismiss success"><X size={16} /></button>
        </div>
      )}
      {actionError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">{actionError}</p>}

      {isOwner && (
        <div className="expense-owner-filters">
          <label>
            <span className="inline-flex items-center gap-1"><Building2 size={14} /> Property</span>
            <select value={propertyId ?? 'ALL'} onChange={(event) => { setPropertyId(event.target.value === 'ALL' ? null : event.target.value); setHistoryPage(0); }}
            >
              <option value="ALL">All Properties</option>
              {properties.map((property) => <option key={property.id} value={property.id}>{property.name}</option>)}
            </select>
          </label>
          <label>
            <span>Month</span>
            <input type="month" value={month} onChange={(event) => { setMonth(event.target.value); setHistoryPage(0); }} />
          </label>
          {propertiesError && <p role="alert" className="col-span-full text-xs text-red-600">{propertiesError} <button type="button" onClick={refresh} className="font-semibold underline">Retry</button></p>}
        </div>
      )}
      {!isOwner && (
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-semibold">
            Month
            <input type="month" value={month} onChange={(event) => { setMonth(event.target.value); setHistoryPage(0); }}
              className="h-10 rounded-xl border border-[#E2E8F0] bg-white px-3 dark:border-[#374151] dark:bg-[#111827]" />
          </label>
          <span className="inline-flex items-center gap-1 text-xs text-slate-500"><LockKeyhole size={13} /> Private to {user?.email ?? 'your account'}</span>
          <button type="button" onClick={() => void syncRent()} disabled={rentSyncBusy}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#047857] px-3 text-xs font-semibold text-[#047857] disabled:opacity-50 dark:border-[#34D399] dark:text-[#34D399]">
            <RefreshCw size={14} className={rentSyncBusy ? 'animate-spin' : ''} /> Import PG Rent Payments
          </button>
          {rentSyncError && <span role="alert" className="text-xs text-red-600">{rentSyncError}</span>}
        </div>
      )}

      <nav className="expense-owner-tabs" aria-label="Expense tracker sections">
        {visibleSections.map((item) => {
          const Icon = sectionIcons[item.id];
          return (
            <button key={item.id} type="button" aria-current={section === item.id ? 'page' : undefined}
              onClick={() => setSection(item.id)}
              className="expense-owner-tab">
              <Icon className="expense-owner-tab-icon" size={18} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {section === 'overview' && (
        <div className="space-y-5">
          {isOwner && <div className="expense-business-summary-heading"><h2>Business Summary</h2><span>{formatMonth(month)}</span></div>}
          {summaryError ? <ErrorState message={summaryError} onRetry={refresh} /> : summaryLoading || !summary ? <LoadingPanel rows={2} /> : (
            isOwner ? (
              <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                <article className="expense-owner-stat expense-owner-stat-expense">
                  <div className="expense-owner-stat-top"><span className="expense-owner-stat-icon"><Wallet size={16} /></span><span className="expense-owner-stat-label">Business expenses</span></div>
                  <p className="expense-owner-stat-value"><AnimatedCounter value={summary.totalExpensePaise} format={formatPaiseToINR} /></p>
                  <p className="expense-owner-stat-detail">{summary.transactionCount} transactions · {month}</p>
                </article>
                <article className="expense-owner-stat expense-owner-stat-income">
                  <div className="expense-owner-stat-top"><span className="expense-owner-stat-icon"><TrendingUp size={16} /></span><span className="expense-owner-stat-label">Rent income</span></div>
                  <p className="expense-owner-stat-value"><AnimatedCounter value={summary.rentIncomePaise} format={formatPaiseToINR} /></p>
                  <p className="expense-owner-stat-detail">Recorded rent payments</p>
                </article>
                <article className="expense-owner-stat expense-owner-stat-surplus">
                  <div className="expense-owner-stat-top"><span className="expense-owner-stat-icon"><CircleDollarSign size={16} /></span><span className="expense-owner-stat-label">Net cash surplus</span></div>
                  <p className="expense-owner-stat-value"><AnimatedCounter value={summary.netCashSurplusPaise} format={formatPaiseToINR} /></p>
                  <p className="expense-owner-stat-detail">Income minus expenses</p>
                </article>
                <article className="expense-owner-stat expense-owner-stat-ratio">
                  <div className="expense-owner-stat-top"><span className="expense-owner-stat-icon"><Percent size={16} /></span><span className="expense-owner-stat-label">Expense-to-income</span></div>
                  <p className="expense-owner-stat-value">{summary.expenseToIncomePct === null ? '—' : <AnimatedCounter value={summary.expenseToIncomePct} format={(value) => `${value}%`} />}</p>
                  <p className="expense-owner-stat-detail">{summary.rentIncomePaise === 0 ? 'No rent income in this period' : 'Of recorded rent income'}</p>
                </article>
              </section>
            ) : (
              <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                <article className="expense-owner-stat expense-owner-stat-expense">
                  <div className="expense-owner-stat-top"><span className="expense-owner-stat-icon"><Wallet size={16} /></span><span className="expense-owner-stat-label">Total expenses · {month}</span></div>
                  <p className="expense-owner-stat-value">{formatPaiseToINR(summary.totalExpensePaise)}</p>
                  <p className="expense-owner-stat-detail">{summary.transactionCount} recorded transactions</p>
                </article>
                <article className="expense-owner-stat expense-owner-stat-income">
                  <div className="expense-owner-stat-top"><span className="expense-owner-stat-icon"><History size={16} /></span><span className="expense-owner-stat-label">Previous period</span></div>
                  <p className="expense-owner-stat-value">{formatPaiseToINR(summary.previousExpensePaise)}</p>
                  <p className="expense-owner-stat-detail">For the previous equal-length period</p>
                </article>
                <article className="expense-owner-stat expense-owner-stat-surplus">
                  <div className="expense-owner-stat-top"><span className="expense-owner-stat-icon"><Percent size={16} /></span><span className="expense-owner-stat-label">Period change</span></div>
                  <p className="expense-owner-stat-value">{reportPercent === null ? '—' : `${reportPercent > 0 ? '+' : ''}${reportPercent}%`}</p>
                  <p className="expense-owner-stat-detail">Compared with the previous period</p>
                </article>
                <article className="expense-owner-stat expense-owner-stat-ratio">
                  <div className="expense-owner-stat-top"><span className="expense-owner-stat-icon"><RefreshCw size={16} /></span><span className="expense-owner-stat-label">Monthly recurring</span></div>
                  <p className="expense-owner-stat-value">{formatPaiseToINR(totalMonthlyRecurringPaise)}</p>
                  <p className="expense-owner-stat-detail">Expected recurring amounts</p>
                </article>
              </section>
            )
          )}

          {summary && (
            <section className="grid gap-4 lg:grid-cols-[1.25fr_0.75fr]">
              <div className={`${panelClass} min-h-72 ${isOwner ? 'expense-owner-section expense-owner-section-enter' : ''}`}>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-sm font-bold">Expenses by Category</h2>
                  <span className="text-xs text-slate-500">{month}</span>
                </div>
                {summary.byCategory.some((category) => category.amountPaise > 0) ? (
                  <div className={`grid h-64 grid-cols-1 items-center gap-2 sm:grid-cols-2 ${isOwner ? 'expense-owner-category-desktop-layout' : ''}`}>
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={summary.byCategory.filter((category) => category.amountPaise > 0)}
                          dataKey="amountPaise" nameKey="name" innerRadius="58%" outerRadius="82%" paddingAngle={2}>
                          {summary.byCategory.filter((category) => category.amountPaise > 0).map((category) =>
                            <Cell key={category.categoryId} fill={category.color} />)}
                        </Pie>
                        <Tooltip formatter={(value) => formatPaiseToINR(Number(value))} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className={`max-h-60 space-y-2 overflow-auto text-xs ${isOwner ? 'expense-owner-category-legend' : ''}`}>
                      {summary.byCategory.filter((category) => category.amountPaise > 0).map((category) => (
                        <div key={category.categoryId} className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-2"><i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: category.color }} />{category.name}</span>
                          <strong className="font-mono-num">{formatPaiseToINR(category.amountPaise)}</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : <p className="grid h-56 place-items-center text-sm text-slate-500">No expense data for this period.</p>}
                {isOwner && summary.byCategory.some((category) => category.amountPaise > 0) && (
                  <div className="expense-owner-mobile-category-list space-y-3">
                    {summary.byCategory.filter((category) => category.amountPaise > 0).slice(0, 5).map((category) => {
                      const share = summary.totalExpensePaise > 0 ? Math.round(category.amountPaise / summary.totalExpensePaise * 100) : 0;
                      return (
                        <div key={category.categoryId} className="expense-owner-category-row">
                          <IconBadge iconKey={category.iconKey} color={category.color} size={16} />
                          <div className="expense-owner-category-copy">
                            <div className="flex items-center justify-between gap-2">
                              <span className="expense-owner-category-name">{category.name}</span>
                              <span className="expense-owner-category-percent">{share}%</span>
                            </div>
                            <div className="expense-owner-progress mt-1.5"><span style={{ width: `${share}%`, background: category.color }} /></div>
                          </div>
                          <strong className="expense-owner-category-amount">{formatPaiseToINR(category.amountPaise)}</strong>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className={`${panelClass} space-y-3 ${isOwner ? 'expense-owner-section expense-owner-section-enter' : ''}`}>
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold">Budget Usage</h2>
                  <button type="button" onClick={() => setSection('budgets')} className="text-xs font-semibold text-[#047857] dark:text-[#34D399]">Manage</button>
                </div>
                {summary.budgets.length ? summary.budgets.map((budget) => {
                  const pct = Math.round(budget.spentPaise / budget.limitPaise * 100);
                  return (
                    <div key={budget.id} className="space-y-1.5">
                      <div className="flex justify-between gap-2 text-xs"><span>{budget.categoryName || 'Overall'}</span><span className="font-mono-num">{formatPaiseToINR(budget.spentPaise)} / {formatPaiseToINR(budget.limitPaise)}</span></div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div className={`h-full rounded-full ${pct >= 100 ? 'bg-red-500' : pct >= budget.alertThresholdPct ? 'bg-amber-500' : 'bg-[#047857]'}`} style={{ width: `${Math.min(100, pct)}%` }} />
                      </div>
                      {pct >= budget.alertThresholdPct && <p className="text-[11px] text-amber-600">{pct}% of this budget used.</p>}
                    </div>
                  );
                }) : <p className="text-xs text-slate-500">No budgets configured for {month}.</p>}
                <button type="button" onClick={() => setSection('budgets')} className="w-full rounded-xl border border-[#047857] py-2 text-xs font-semibold text-[#047857] dark:border-[#34D399] dark:text-[#34D399]">Set a monthly budget</button>
              </div>
            </section>
          )}

          <section className="grid gap-4 lg:grid-cols-[1fr_1fr]">
            <div className={`${panelClass} space-y-3 ${isOwner ? 'expense-owner-section expense-owner-section-enter' : ''}`}>
              <div className="flex items-center justify-between"><h2 className="text-sm font-bold">Recent Expenses</h2><button type="button" onClick={() => setSection('history')} className="text-xs font-semibold text-[#047857] dark:text-[#34D399]">View history</button></div>
              {historyLoading ? <div className="h-32 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
                : historyError ? <p role="alert" className="text-xs text-red-600">{historyError}</p>
                  : history.filter((expense) => expense.sourceRentPaymentActive && !expense.archivedAt).slice(0, 5).map((expense) => (
                    <ExpenseRow key={expense.id} expense={expense} owner={isOwner} onOpen={() => setDetail(expense)} />
                  ))}
              {!historyLoading && !historyError && !history.some((expense) => expense.sourceRentPaymentActive && !expense.archivedAt)
                && <p className="py-5 text-center text-sm text-slate-500">{isOwner ? 'No business expenses recorded for this property.' : 'No expenses recorded yet. Add your first expense to start tracking your spending.'}</p>}
            </div>
            {!isOwner && <div className={`${panelClass} space-y-3`}>
              <h2 className="text-sm font-bold">Quick Actions</h2>
              <button type="button" onClick={createDraft} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#047857] text-sm font-semibold text-white dark:bg-[#34D399] dark:text-[#0B1220]"><Plus size={17} />{isOwner ? 'Add Business Expense' : 'Add Expense'}</button>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { label: 'Expense History', icon: History, action: () => setSection('history') },
                  { label: 'Analytics', icon: BarChart3, action: () => setSection('overview') },
                  { label: 'Recurring', icon: CalendarDays, action: () => setSection('recurring') },
                  { label: 'Categories', icon: Receipt, action: () => setSection('categories') },
                  { label: 'Budget Settings', icon: Wallet, action: () => setSection('budgets') },
                ].map((item) => <button key={item.label} type="button" onClick={item.action} className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] px-3 text-left text-xs font-semibold dark:border-[#374151]"><span className="flex items-center gap-2"><item.icon size={15} />{item.label}</span><ChevronRight size={14} /></button>)}
              </div>
            </div>}
          </section>
        </div>
      )}

      {section === 'history' && (
        <section className="space-y-4">
          {!isOwner && (
            <div className="flex justify-end">
              <button type="button" onClick={() => setSection('categories')}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#047857] px-3 text-xs font-semibold text-[#047857] dark:border-[#34D399] dark:text-[#34D399]">
                <LayoutGrid size={15} /> Manage Categories
              </button>
            </div>
          )}
          <div className={`${panelClass} space-y-3`}>
            {isOwner && (
              <div className="flex flex-wrap gap-2">
                {(['ALL', 'EXPENSES', 'INCOME'] as const).map((mode) => (
                  <SectionButton key={mode} active={historyMode === mode} onClick={() => { setHistoryMode(mode); setHistoryPage(0); }}>
                    {mode === 'ALL' ? 'All Transactions' : mode === 'EXPENSES' ? 'Expenses' : 'Rent Income'}
                  </SectionButton>
                ))}
              </div>
            )}
            {isOwner ? (
              <div className="expense-history-toolbar">
                <label className="relative min-w-0 flex-1">
                  <Search size={16} className="absolute left-3 top-3 text-slate-400" />
                  <input value={historySearch} onChange={(event) => { setHistorySearch(event.target.value); setHistoryPage(0); }}
                    placeholder="Search expenses…" aria-label="Search expenses" className={`${inputClass} pl-9 pr-10`} />
                  {historySearch && <button type="button" onClick={() => { setHistorySearch(''); setHistoryPage(0); }} aria-label="Clear search"
                    className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X size={14} /></button>}
                </label>
                <button type="button" onClick={openHistoryFilters} aria-label={`Open expense filters${historyActiveFilterCount ? `, ${historyActiveFilterCount} active` : ''}`}
                  className="expense-filter-trigger">
                  <Filter size={17} /><span>Filters</span>
                  {historyActiveFilterCount > 0 && <span className="expense-filter-count">{historyActiveFilterCount}</span>}
                </button>
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <label className="relative">
                  <Search size={16} className="absolute left-3 top-3 text-slate-400" />
                  <input value={historySearch} onChange={(event) => { setHistorySearch(event.target.value); setHistoryPage(0); }}
                    placeholder="Search title, supplier, receipt…" className={`${inputClass} pl-9`} />
                </label>
                <select value={historyPreset} onChange={(event) => { setHistoryPreset(event.target.value); setHistoryPage(0); }} className={inputClass}>
                  <option value="TODAY">Today</option><option value="WEEK">This Week</option><option value="MONTH">This Month</option>
                  <option value="LAST_MONTH">Last Month</option><option value="YEAR">This Year</option><option value="ALL">All Time</option><option value="CUSTOM">Custom Range</option>
                </select>
                <select value={historyCategory} onChange={(event) => { setHistoryCategory(event.target.value); setHistoryPage(0); }} className={inputClass}>
                  <option value="">All Categories</option>{categories.filter((category) => !category.archivedAt).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                </select>
                <select value={historyMethod} onChange={(event) => { setHistoryMethod(event.target.value); setHistoryPage(0); }} className={inputClass}>
                  <option value="">All Payment Methods</option>{METHODS.filter((method) => method.value).map((method) => <option key={method.value} value={method.value}>{method.label}</option>)}
                </select>
                {historyPreset === 'CUSTOM' && (
                  <div className="flex gap-2 sm:col-span-2"><input type="date" value={historyCustomFrom} onChange={(event) => { setHistoryCustomFrom(event.target.value); setHistoryPage(0); }} className={inputClass} /><input type="date" value={historyCustomTo} onChange={(event) => { setHistoryCustomTo(event.target.value); setHistoryPage(0); }} className={inputClass} /></div>
                )}
                <select value={historyRecurring} onChange={(event) => { setHistoryRecurring(event.target.value as typeof historyRecurring); setHistoryPage(0); }} className={inputClass}>
                  <option value="ALL">Recurring: All</option><option value="YES">Recurring only</option><option value="NO">Non-recurring only</option>
                </select>
                <select value={historyAttachment} onChange={(event) => { setHistoryAttachment(event.target.value as typeof historyAttachment); setHistoryPage(0); }} className={inputClass}>
                  <option value="ALL">Bills: All</option><option value="YES">With bill</option><option value="NO">Without bill</option>
                </select>
                <select value={historyState} onChange={(event) => { setHistoryState(event.target.value as typeof historyState); setHistoryPage(0); }} className={inputClass}>
                  <option value="ACTIVE">Active expenses</option><option value="ARCHIVED">Archived expenses</option><option value="ALL">All expense records</option>
                </select>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
              <span className="font-semibold">{historyMode === 'INCOME'
                ? `${incomeTotal} rent payments · ${formatPaiseToINR(Math.round(incomeAmount * 100))}`
                : `${historyTotal} expense records · ${formatPaiseToINR(filteredTotalPaise)} ${isOwner ? 'filtered expense total' : 'active-record total'}${isOwner && historyMode === 'ALL' ? ` · ${incomeTotal} rent payments · ${formatPaiseToINR(Math.round(incomeAmount * 100))}` : ''}`}</span>
              <button type="button" onClick={() => void (historyMode === 'INCOME' ? exportIncome() : exportHistory())} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 px-3 font-semibold dark:border-slate-600"><ArrowDownToLine size={14} />Export CSV</button>
            </div>
          </div>
          {historyError && <ErrorState message={historyError} onRetry={refresh} />}
          {incomeError && historyMode !== 'EXPENSES' && <ErrorState message={incomeError} onRetry={refresh} />}
          {historyLoading || (historyMode !== 'EXPENSES' && incomeLoading) ? <LoadingPanel /> : (
            <>
              {historyMode !== 'INCOME' && (
                history.length ? (
                  <>
                    <div className="hidden overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white dark:border-[#374151] dark:bg-[#111827] lg:block">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-500 dark:bg-slate-900"><tr>{['Expense', 'Property', 'Category', 'Date', 'Method', 'Amount', 'Status', 'Actions'].map((head) => <th key={head} className="px-3 py-3 font-semibold">{head}</th>)}</tr></thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">{history.map((expense) => (
                          <tr key={expense.id} className={expense.archivedAt || !expense.sourceRentPaymentActive ? 'opacity-65' : ''}>
                            <td className="px-3 py-3"><button type="button" onClick={() => setDetail(expense)} className="text-left font-semibold">{expense.title}</button><small className="block text-slate-500">{expense.vendor || '—'}</small></td>
                            <td className="px-3 py-3">{expense.propertyName || 'Personal'}</td>
                            <td className="px-3 py-3">{expense.categoryName}</td><td className="px-3 py-3">{formatDate(expense.expenseDate)}</td>
                            <td className="px-3 py-3">{METHODS.find((method) => method.value === expense.paymentMethod)?.label ?? 'Unspecified'}</td>
                            <td className="px-3 py-3 font-mono-num font-bold">{formatPaiseToINR(expense.amountPaise)}</td>
                            <td className="px-3 py-3">{expense.archivedAt ? 'Archived' : !expense.sourceRentPaymentActive ? 'Superseded' : expense.sourceRentPaymentId ? 'Imported rent' : 'Recorded'}</td>
                            <td className="px-3 py-3"><ExpenseActions expense={expense} onView={() => setDetail(expense)} onEdit={() => editDraft(expense)} onArchive={() => void askArchiveExpense(expense)} onAudit={() => void showExpenseAudit(expense)} /></td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                    <div className="space-y-2 lg:hidden">{history.map((expense) => (
                      <article key={expense.id} className={`${panelClass} flex gap-3 ${isOwner ? 'expense-owner-history-card expense-owner-history-card-owner' : ''}`}>
                        <IconBadge iconKey={expense.categoryIcon} color={expense.categoryColor} />
                        <div className={`min-w-0 flex-1 ${isOwner ? 'expense-owner-history-copy' : ''}`}>
                          <button type="button" onClick={() => setDetail(expense)} className={`block max-w-full text-left text-sm font-semibold ${isOwner ? 'expense-owner-history-title' : 'truncate'}`}>{expense.title}</button>
                          <p className="mt-1 text-[11px] text-slate-500">{expense.categoryName} · {formatDate(expense.expenseDate)}{expense.propertyName ? ` · ${expense.propertyName}` : ''}</p>
                          <p className="mt-1 text-xs text-slate-500">{METHODS.find((method) => method.value === expense.paymentMethod)?.label ?? 'Unspecified'}{expense.hasAttachment ? ' · Bill attached' : ''}{expense.recurringScheduleId ? ' · Recurring' : ''}</p>
                          <p className="mt-1 font-mono-num text-sm font-bold">{formatPaiseToINR(expense.amountPaise)}</p>
                          <div className={`mt-2 ${isOwner ? 'flex justify-end' : ''}`}><ExpenseActions compact={isOwner} expense={expense} onView={() => setDetail(expense)} onEdit={() => editDraft(expense)} onArchive={() => void askArchiveExpense(expense)} onAudit={() => void showExpenseAudit(expense)} /></div>
                        </div>
                      </article>
                    ))}</div>
                  </>
                ) : !historyError && <div className={`${panelClass} py-10 text-center text-sm text-slate-500`}>{historyState === 'ACTIVE' && historyPreset === 'ALL' ? (isOwner ? 'No business expenses recorded for this property.' : 'No expenses recorded yet. Add your first expense to start tracking your spending.') : 'No matching expenses found.'}</div>
              )}
              {isOwner && historyMode !== 'EXPENSES' && income.length > 0 && (
                <div className="space-y-2">
                  {income.map((payment) => <OwnerIncomeRow key={payment.id} payment={payment} />)}
                </div>
              )}
              {isOwner && historyMode === 'INCOME' && !income.length && !incomeError && (
                <div className={`${panelClass} py-10 text-center text-sm text-slate-500`}>No recorded rent income in this range. Rent payments remain read-only here.</div>
              )}
              {historyMode !== 'INCOME' && historyState !== 'ARCHIVED' && !history.length && !historyError && !isOwner && (
                <button type="button" onClick={createDraft} className="w-full rounded-xl bg-[#047857] py-3 text-sm font-semibold text-white dark:bg-[#34D399] dark:text-[#0B1220]">+ Add Expense</button>
              )}
            </>
          )}
          <div className="flex items-center justify-between text-xs">
            <button type="button" disabled={historyPage === 0} onClick={() => setHistoryPage((page) => page - 1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">Previous</button>
            <span>Page {historyPage + 1} of {Math.max(1, Math.ceil((historyMode === 'INCOME' ? incomeTotal : historyTotal) / PAGE_SIZE))}</span>
            <button type="button" disabled={(historyPage + 1) * PAGE_SIZE >= (historyMode === 'INCOME' ? incomeTotal : historyTotal)} onClick={() => setHistoryPage((page) => page + 1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">Next</button>
          </div>
        </section>
      )}

      {(section === 'analytics' || (!isOwner && section === 'overview')) && (
        <div className="space-y-4">
          <div className={`${panelClass} flex flex-wrap items-center gap-3`}>
            <label className="text-xs font-semibold">Period
              <select value={reportMode} onChange={(event) => setReportMode(event.target.value as typeof reportMode)} className={`ml-2 ${inputClass} inline-flex w-auto`}>
                <option value="MONTHLY">Monthly</option><option value="QUARTERLY">Quarterly</option><option value="YEARLY">Yearly</option><option value="CUSTOM">Custom</option>
              </select>
            </label>
            {reportMode !== 'CUSTOM' ? <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} className={inputClass + ' w-auto'} />
              : <div className="flex gap-2"><input type="date" value={reportCustomFrom} onChange={(event) => setReportCustomFrom(event.target.value)} className={inputClass} /><input type="date" value={reportCustomTo} onChange={(event) => setReportCustomTo(event.target.value)} className={inputClass} /></div>}
            <span className="text-xs text-slate-500">{analyticsDates.from} – {analyticsDates.to}</span>
          </div>
          {analyticsError ? <ErrorState message={analyticsError} onRetry={refresh} /> : analyticsLoading || !analyticsSummary ? <LoadingPanel rows={2} /> : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {isOwner ? (
                  <>
                    <Kpi label="Rent Income" value={formatPaiseToINR(analyticsSummary.rentIncomePaise)} />
                    <Kpi label="Business Expenses" value={formatPaiseToINR(analyticsSummary.totalExpensePaise)} />
                    <Kpi label="Net Cash Surplus" value={formatPaiseToINR(analyticsSummary.netCashSurplusPaise)} />
                    <Kpi label="Expense-to-Income Ratio" value={analyticsSummary.expenseToIncomePct === null ? '—' : `${analyticsSummary.expenseToIncomePct}%`} />
                  </>
                ) : (
                  <>
                    <Kpi label="Total Expenses" value={formatPaiseToINR(analyticsSummary.totalExpensePaise)} />
                    <Kpi label="Average per day" value={formatPaiseToINR(Math.round(analyticsSummary.totalExpensePaise / analyticsDayCount))} />
                    <Kpi label="Transactions" value={String(analyticsSummary.transactionCount)} />
                    <Kpi label="Top Category" value={analyticsSummary.byCategory[0]?.amountPaise
                      ? `${analyticsSummary.byCategory[0].name} · ${formatPaiseToINR(analyticsSummary.byCategory[0].amountPaise)}`
                      : '—'} />
                  </>
                )}
              </div>
              {isOwner && (
                <>
                  <div className="expense-owner-analytics-switch md:hidden" role="group" aria-label="Analytics view">
                    <button type="button" aria-pressed={analyticsView === 'category'} onClick={() => setAnalyticsView('category')}>
                      <LayoutGrid size={15} /> Categories
                    </button>
                    <button type="button" aria-pressed={analyticsView === 'trend'} onClick={() => setAnalyticsView('trend')}>
                      <TrendingUp size={15} /> Monthly trend
                    </button>
                  </div>
                  <section className="expense-owner-analytics-mobile space-y-4">
                    {analyticsView === 'category' ? (
                      <div className={`${panelClass} space-y-3`}>
                        <div className="flex items-center justify-between gap-2">
                          <h2 className="text-sm font-bold">Expenses by Category</h2>
                          <span className="text-xs text-slate-500">{analyticsDates.from} – {analyticsDates.to}</span>
                        </div>
                        {analyticsSummary.byCategory.some((category) => category.amountPaise > 0) ? (
                          <>
                            <div className="relative mx-auto h-52 max-w-64">
                              <ResponsiveContainer width="100%" height="100%">
                                <PieChart>
                                  <Pie data={analyticsSummary.byCategory.filter((category) => category.amountPaise > 0)}
                                    dataKey="amountPaise" nameKey="name" innerRadius="64%" outerRadius="88%" paddingAngle={2}>
                                    {analyticsSummary.byCategory.filter((category) => category.amountPaise > 0).map((category) =>
                                      <Cell key={category.categoryId} fill={category.color} />)}
                                  </Pie>
                                  <Tooltip formatter={(value) => formatPaiseToINR(Number(value))} />
                                </PieChart>
                              </ResponsiveContainer>
                              <div className="expense-owner-donut-center">
                                <strong>{formatPaiseToINR(analyticsSummary.totalExpensePaise)}</strong>
                                <span>Total expenses</span>
                              </div>
                            </div>
                            <div className="space-y-3">
                              {analyticsSummary.byCategory.filter((category) => category.amountPaise > 0).slice(0, 6).map((category) => {
                                const share = analyticsSummary.totalExpensePaise > 0
                                  ? Math.round(category.amountPaise / analyticsSummary.totalExpensePaise * 100)
                                  : 0;
                                return (
                                  <div key={category.categoryId} className="expense-owner-category-row">
                                    <IconBadge iconKey={category.iconKey} color={category.color} size={16} />
                                    <div className="expense-owner-category-copy">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="expense-owner-category-name">{category.name}</span>
                                        <span className="expense-owner-category-percent">{share}%</span>
                                      </div>
                                      <div className="expense-owner-progress mt-1.5"><span style={{ width: `${share}%`, background: category.color }} /></div>
                                    </div>
                                    <strong className="expense-owner-category-amount">{formatPaiseToINR(category.amountPaise)}</strong>
                                  </div>
                                );
                              })}
                            </div>
                          </>
                        ) : <p className="py-10 text-center text-sm text-slate-500">No expense data for this period.</p>}
                      </div>
                    ) : (
                      <div className={`${panelClass} min-h-72`}>
                        <h2 className="mb-4 text-sm font-bold">Rent Income vs Business Expenses</h2>
                        {analyticsSummary.monthlyTrend.length ? <ResponsiveContainer width="100%" height={260}>
                          <BarChart data={analyticsSummary.monthlyTrend.map((item) => ({ ...item, label: item.month.slice(0, 7) }))}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} />
                            <XAxis dataKey="label" /><YAxis tickFormatter={(value) => {
                              const rupees = Number(value) / 100;
                              return rupees >= 1000 ? `₹${(rupees / 1000).toFixed(1)}k` : `₹${Math.round(rupees)}`;
                            }} />
                            <Tooltip formatter={(value) => formatPaiseToINR(Number(value))} />
                            <Bar dataKey="expenseAmountPaise" name="Business Expenses" fill="#EF6A5B" radius={[5, 5, 0, 0]} />
                            <Bar dataKey="incomeAmountPaise" name="Rent Income" fill="#047857" radius={[5, 5, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer> : <p className="grid h-64 place-items-center text-sm text-slate-500">No spending history in this range.</p>}
                      </div>
                    )}
                  </section>
                </>
              )}
              <div className={`grid gap-4 lg:grid-cols-2 ${isOwner ? 'expense-owner-analytics-desktop' : ''}`}>
                <div className={`${panelClass} min-h-72`}>
                  <h2 className="mb-4 text-sm font-bold">{isOwner ? 'Rent Income vs Business Expenses' : 'Monthly Spending Trend'}</h2>
                  {analyticsSummary.monthlyTrend.length ? <ResponsiveContainer width="100%" height={260}>
                    <BarChart data={analyticsSummary.monthlyTrend.map((item) => ({ ...item, label: item.month.slice(0, 7) }))}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="label" /><YAxis tickFormatter={(value) => {
                        const rupees = Number(value) / 100;
                        return rupees >= 1000 ? `₹${(rupees / 1000).toFixed(1)}k` : `₹${Math.round(rupees)}`;
                      }} />
                      <Tooltip formatter={(value) => formatPaiseToINR(Number(value))} />
                      <Bar dataKey="expenseAmountPaise" name={isOwner ? 'Business Expenses' : 'Expenses'} fill={isOwner ? '#EF6A5B' : '#047857'} radius={[5, 5, 0, 0]} />
                      {isOwner && <Bar dataKey="incomeAmountPaise" name="Rent Income" fill="#047857" radius={[5, 5, 0, 0]} />}
                    </BarChart>
                  </ResponsiveContainer> : <p className="grid h-64 place-items-center text-sm text-slate-500">No spending history in this range.</p>}
                </div>
                <div className={`${panelClass} min-h-72`}>
                  <h2 className="mb-4 text-sm font-bold">Spending by Payment Method</h2>
                  {Object.values(analyticsSummary.byMethod).some((amount) => amount > 0) ? <ResponsiveContainer width="100%" height={260}>
                    <BarChart data={Object.entries(analyticsSummary.byMethod).map(([method, amountPaise]) => ({ method: method.replaceAll('_', ' '), amountPaise }))} layout="vertical">
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                      <XAxis type="number" hide /><YAxis type="category" dataKey="method" width={112} />
                      <Tooltip formatter={(value) => formatPaiseToINR(Number(value))} />
                      <Bar dataKey="amountPaise" name="Expenses" fill="#047857" radius={[0, 5, 5, 0]} />
                    </BarChart>
                  </ResponsiveContainer> : <p className="grid h-64 place-items-center text-sm text-slate-500">No payment method totals to show.</p>}
                </div>
              </div>
              {isOwner && (
                <div className="grid gap-4 lg:grid-cols-2">
                  <section className={`${panelClass} space-y-2`}>
                    <h2 className="text-sm font-bold">Property-wise Expenses</h2>
                    {analyticsSummary.propertyTotals.length ? analyticsSummary.propertyTotals.map((item) => (
                      <div key={item.propertyId} className="flex items-center justify-between gap-3 border-b border-slate-100 py-2 text-xs last:border-0 dark:border-slate-800">
                        <span className="truncate">{item.propertyName}</span>
                        <strong className="font-mono-num">{formatPaiseToINR(item.amountPaise)}</strong>
                      </div>
                    )) : <p className="text-xs text-slate-500">No property expenses in this period.</p>}
                  </section>
                  <section className={`${panelClass} space-y-2`}>
                    <h2 className="text-sm font-bold">Supplier Spending</h2>
                    {analyticsSummary.supplierTotals.length ? analyticsSummary.supplierTotals.slice(0, 10).map((item) => (
                      <div key={item.supplier} className="flex items-center justify-between gap-3 border-b border-slate-100 py-2 text-xs last:border-0 dark:border-slate-800">
                        <span className="truncate">{item.supplier}</span>
                        <strong className="font-mono-num">{formatPaiseToINR(item.amountPaise)}</strong>
                      </div>
                    )) : <p className="text-xs text-slate-500">No supplier spending in this period.</p>}
                  </section>
                </div>
              )}
              {isOwner && <div className={`${panelClass} space-y-2`}>
                <h2 className="text-sm font-bold">Business Finance Summary</h2>
                <p className="text-xs text-slate-500">Rent income is read from the existing payment ledger. Reversed and superseded payments are excluded; unpaid invoices and deposits are not counted.</p>
                <Link to="/owner/payment-history" className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-[#047857] dark:text-[#34D399]">Open Payment History <ChevronRight size={15} /></Link>
              </div>}
              {!isOwner && analyticsSummary.budgets.map((budget) => {
                const pct = Math.round(budget.spentPaise / budget.limitPaise * 100);
                return <div key={budget.id} className={panelClass}><div className="flex justify-between text-xs"><strong>{budget.categoryName ?? 'Overall Budget'}</strong><span>{formatPaiseToINR(budget.spentPaise)} / {formatPaiseToINR(budget.limitPaise)}</span></div><progress max={100} value={Math.min(100, pct)} className="mt-3 h-2 w-full accent-[#047857]" /><p className="mt-1 text-xs text-slate-500">{pct}% used; alert threshold {budget.alertThresholdPct}%.</p></div>;
              })}
            </>
          )}
        </div>
      )}

      {section === 'recurring' && (
        <div className={`space-y-4 ${isOwner ? 'expense-owner-recurring' : ''}`}>
          <section className="grid gap-3 sm:grid-cols-2 expense-owner-recurring-kpis">
            <Kpi label="Active recurring expenses" value={String(activeRecurring.length)} />
            <Kpi label="Expected monthly total" value={formatPaiseToINR(totalMonthlyRecurringPaise)} />
          </section>
          <div className="flex flex-wrap gap-2">
            {(['ALL', 'ACTIVE', 'PAUSED'] as const).map((filter) => (
              <SectionButton key={filter} active={recurringFilter === filter} onClick={() => setRecurringFilter(filter)}>
                {filter === 'ALL' ? 'All Schedules' : filter === 'ACTIVE' ? 'Active' : 'Paused'}
              </SectionButton>
            ))}
          </div>
          {recurringError && <ErrorState message={recurringError} onRetry={refresh} />}
          {recurringLoading ? <LoadingPanel /> : visibleRecurring.length ? (
            <div className="grid gap-3 lg:grid-cols-2">
              {visibleRecurring.map((schedule) => (
                <article key={schedule.id} className={`${panelClass} space-y-3 ${isOwner ? 'expense-owner-recurring-card expense-owner-section expense-owner-section-enter' : ''}`}>
                  <div className="flex items-start gap-3">
                    <IconBadge iconKey={schedule.categoryIcon} color={schedule.categoryColor} />
                    <div className="min-w-0 flex-1"><h3 className="font-semibold">{schedule.title}</h3><p className="text-xs text-slate-500">{schedule.categoryName}{schedule.propertyName ? ` · ${schedule.propertyName}` : ''} · Due {formatDate(schedule.nextDueDate)}</p><p className="mt-1 text-sm font-bold font-mono-num">{formatPaiseToINR(schedule.expectedAmountPaise)} expected</p></div>
                    <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${schedule.status === 'ACTIVE' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800'}`}>{schedule.status}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {schedule.status === 'ACTIVE' && <button type="button" disabled={schedule.nextDueDate > today} onClick={() => { setPayingSchedule(schedule); setPayingAmount(paiseToAmount(schedule.expectedAmountPaise)); }} className="rounded-lg bg-[#047857] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40 dark:bg-[#34D399] dark:text-[#0B1220]">Mark as Paid</button>}
                    <button type="button" onClick={() => { setRecurringEdit(schedule); setRecurringAmountInput(paiseToAmount(schedule.expectedAmountPaise)); setRecurringHistory(null); setRecurringReason(''); setRecurringEditError(''); }} className="rounded-lg border px-3 py-2 text-xs font-semibold">Edit</button>
                    {schedule.status === 'ACTIVE' ? <button type="button" onClick={() => void handleRecurringAction(schedule, 'PAUSE')} className="rounded-lg border px-3 py-2 text-xs font-semibold">Pause</button> : <button type="button" onClick={() => void handleRecurringAction(schedule, 'RESUME')} className="rounded-lg border px-3 py-2 text-xs font-semibold">Resume</button>}
                    <button type="button" onClick={() => void handleRecurringAction(schedule, 'ARCHIVE')} className="rounded-lg border px-3 py-2 text-xs font-semibold text-red-600">Archive</button>
                    <button type="button" onClick={() => void showRecurringHistory(schedule)} className="rounded-lg border px-3 py-2 text-xs font-semibold">View History</button>
                  </div>
                  {schedule.history.length > 0 && <p className="text-[11px] text-slate-500">Last recorded: {formatDate(schedule.history[0].expenseDate)} · {formatPaiseToINR(schedule.history[0].amountPaise)}</p>}
                </article>
              ))}
            </div>
          ) : !recurringError && <div className={`${panelClass} py-10 text-center text-sm text-slate-500`}>{recurringFilter === 'ALL' ? 'No recurring expenses configured. Mark an expense as monthly recurring when adding it.' : `No ${recurringFilter.toLowerCase()} recurring expenses.`}</div>}
        </div>
      )}

      {section === 'categories' && (
        <div className="grid gap-4 lg:grid-cols-[0.8fr_1.2fr]">
          {!isOwner && (
            <button type="button" onClick={() => setSection('history')}
              className="inline-flex min-h-10 w-fit items-center gap-2 rounded-xl border border-[#E2E8F0] px-3 text-xs font-semibold lg:col-span-2 dark:border-[#374151]">
              <ArrowLeft size={15} /> Back to History
            </button>
          )}
          <form onSubmit={saveCategory} className={`${panelClass} space-y-3 ${isOwner ? 'expense-owner-category-form' : ''}`}>
            {isOwner && <button type="button" onClick={() => setSection('budgets')} className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-[#047857] dark:text-[#34D399]"><ArrowLeft size={14} />Back to Budgets</button>}
            <h2 className="text-sm font-bold">{categoryEdit ? 'Rename Custom Category' : 'Add a Private Category'}</h2>
            <label className={labelClass}>Category name
              <input value={categoryName} onChange={(event) => setCategoryName(event.target.value)} maxLength={60} required className={inputClass} placeholder="e.g. Pet care" />
            </label>
            <label className={labelClass}>Icon
              <select value={categoryIconKey} onChange={(event) => setCategoryIconKey(event.target.value)} className={inputClass}>
                {Object.keys(CATEGORY_ICONS).map((key) => <option key={key} value={key}>{key}</option>)}
              </select>
            </label>
            <label className={labelClass}>Color
              <input type="color" value={categoryColor} onChange={(event) => setCategoryColor(event.target.value)} className="h-10 w-full rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900" />
            </label>
            {categoryError && <p role="alert" className="text-xs text-red-600">{categoryError}</p>}
            <button disabled={categoryBusy} className="w-full rounded-xl bg-[#047857] py-2.5 text-sm font-semibold text-white disabled:opacity-50 dark:bg-[#34D399] dark:text-[#0B1220]">{categoryBusy ? 'Saving…' : categoryEdit ? 'Save Category' : 'Add Category'}</button>
            {categoryEdit && <button type="button" onClick={() => { setCategoryEdit(null); setCategoryName(''); setCategoryIconKey('Receipt'); setCategoryColor('#047857'); }} className="w-full rounded-xl border py-2 text-xs">Cancel Edit</button>}
          </form>
          <div className={`${panelClass} space-y-2 ${isOwner ? 'expense-owner-category-list' : ''}`}>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><h2 className="text-sm font-bold">Categories</h2><span className="text-xs text-slate-500">Defaults and private custom categories</span></div>
            <label className="relative block"><Search size={15} className="absolute left-3 top-3 text-slate-400" /><input value={categorySearch} onChange={(event) => setCategorySearch(event.target.value)} placeholder="Search categories" className={`${inputClass} pl-9`} /></label>
            {categoriesError ? <ErrorState message={categoriesError} onRetry={refresh} /> : categories.filter((category) => category.name.toLowerCase().includes(categorySearch.trim().toLowerCase())).map((category) => (
              <div key={category.id} className={`flex items-center gap-3 rounded-xl border border-slate-100 p-3 dark:border-slate-800 ${isOwner ? 'expense-owner-category-item' : ''} ${category.archivedAt ? 'opacity-60' : ''}`}>
                <IconBadge iconKey={category.iconKey} color={category.color} size={17} />
                <div className="min-w-0 flex-1"><strong className="text-sm">{category.name}</strong><p className="text-[11px] text-slate-500">{category.isDefault ? 'Default' : 'Private'} · {category.usageCount} records{category.archivedAt ? ' · Archived' : ''}</p></div>
                {!category.isDefault && (
                  <>
                    {!category.archivedAt && <button type="button" onClick={() => { setCategoryEdit(category); setCategoryName(category.name); setCategoryIconKey(category.iconKey); setCategoryColor(category.color); }} aria-label={`Edit ${category.name}`} className="rounded-lg border p-2"><Edit3 size={15} /></button>}
                    <button type="button" onClick={() => void handleArchiveCategory(category, !category.archivedAt)} aria-label={category.archivedAt ? `Restore ${category.name}` : `Archive ${category.name}`} className="rounded-lg border p-2">{category.archivedAt ? <RefreshCw size={15} /> : <Archive size={15} />}</button>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {section === 'budgets' && (
        isOwner ? (
          <div className="expense-owner-budget-page space-y-3">
            <div className="expense-budget-tabs" role="tablist" aria-label="Budget sections">
              <button type="button" role="tab" aria-selected={budgetTab === 'BUDGETS'} onClick={() => setBudgetTab('BUDGETS')}>Budgets</button>
              <button type="button" role="tab" aria-selected={budgetTab === 'HISTORY'} onClick={() => setBudgetTab('HISTORY')}>History</button>
            </div>

            <section className="expense-budget-intro">
              <span className="expense-budget-target-icon"><Target size={23} /></span>
              <div className="min-w-0 flex-1">
                <h2>Monthly Budgets</h2>
                <p>Set category-wise spending limits and track usage.</p>
              </div>
              {budgetTab === 'BUDGETS' && (
                <button type="button" onClick={() => openBudgetForm()} className="expense-budget-add">
                  <Plus size={16} /><span>Add Budget</span>
                </button>
              )}
            </section>

            <div className="expense-budget-search-row">
              <label className="relative min-w-0 flex-1">
                <Search size={16} className="absolute left-3 top-3 text-slate-400" />
                <input value={budgetSearch} onChange={(event) => setBudgetSearch(event.target.value)}
                  aria-label="Search budgets" placeholder="Search budgets…" className={`${inputClass} pl-9 pr-10`} />
                {budgetSearch && <button type="button" onClick={() => setBudgetSearch('')} aria-label="Clear budget search"
                  className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X size={14} /></button>}
              </label>
              <button type="button" onClick={openBudgetFilters}
                aria-label={`Open budget filters${budgetActiveFilterCount ? `, ${budgetActiveFilterCount} active` : ''}`}
                className="expense-filter-trigger">
                <Filter size={17} /><span>Filters</span>
                {budgetActiveFilterCount > 0 && <span className="expense-filter-count">{budgetActiveFilterCount}</span>}
              </button>
            </div>

            <div className="expense-budget-results">
              <div className="expense-budget-results-heading">
                <h2>{budgetTab === 'HISTORY' ? 'Budget History' : 'Budget Usage'}</h2>
                <span>{formatMonth(month)}</span>
              </div>
              {budgetTab === 'HISTORY' && (
                <p className="expense-budget-history-note">
                  Showing saved budget limits and actual spending available for {formatMonth(month)}. Choose another month above to review its available records.
                </p>
              )}
              {summaryError ? <ErrorState message={summaryError} onRetry={refresh} />
                : summaryLoading || !summary ? <LoadingPanel rows={3} />
                  : visibleBudgets.length ? (
                    <div className="space-y-3">
                      {overallBudgets.length > 0 && (
                        <section className="space-y-2">
                          <h3 className="expense-budget-group-title">Overall monthly budget</h3>
                          {overallBudgets.map((budget) => renderBudgetCard(budget, budgetTab === 'HISTORY'))}
                        </section>
                      )}
                      {categoryBudgets.length > 0 && (
                        <section className="space-y-2">
                          <h3 className="expense-budget-group-title">Category budgets</h3>
                          {categoryBudgets.map((budget) => renderBudgetCard(budget, budgetTab === 'HISTORY'))}
                        </section>
                      )}
                    </div>
                  ) : (
                    <div className="expense-budget-empty">
                      <Target size={26} />
                      <strong>{budgetSearch || budgetFilterCategory || budgetStatus !== 'ALL' ? 'No matching budgets' : 'No budgets for this month'}</strong>
                      <span>{budgetSearch || budgetFilterCategory || budgetStatus !== 'ALL' ? 'Adjust your search or filters.' : 'Add a monthly limit to start tracking category spending.'}</span>
                      {budgetTab === 'BUDGETS' && !budgetSearch && !budgetFilterCategory && budgetStatus === 'ALL'
                        && <button type="button" onClick={() => openBudgetForm()} className="expense-budget-add"><Plus size={16} />Add Budget</button>}
                    </div>
                  )}
            </div>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[0.8fr_1.2fr]">
            <form onSubmit={handleSaveBudget} className={`${panelClass} space-y-3`}>
              <h2 className="text-sm font-bold">Monthly Budget · {month}</h2>
              <label className={labelClass}>Category budget
                <select value={budgetCategory} onChange={(event) => setBudgetCategory(event.target.value)} className={inputClass}>
                  <option value="">Overall monthly limit</option>{categories.filter((category) => !category.archivedAt).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                </select>
              </label>
              <label className={labelClass}>Limit (INR)
                <input value={budgetAmount} onChange={(event) => setBudgetAmount(event.target.value)} inputMode="decimal" type="number" min="0.01" step="0.01" required className={inputClass} placeholder="25000.00" />
              </label>
              <label className={labelClass}>Alert threshold (%)
                <input value={budgetThreshold} onChange={(event) => setBudgetThreshold(event.target.value)} type="number" min="50" max="100" required className={inputClass} />
              </label>
              {budgetError && <p role="alert" className="text-xs text-red-600">{budgetError}</p>}
              <button type="submit" disabled={budgetBusy} className="w-full rounded-xl bg-[#047857] py-2.5 text-sm font-semibold text-white disabled:opacity-50 dark:bg-[#34D399] dark:text-[#0B1220]">{budgetBusy ? 'Saving…' : 'Save Budget'}</button>
              <p className="text-[11px] text-slate-500">Budgets are planning limits, not expenses. Alerts are shown at your configured threshold and 100%.</p>
            </form>
            <div className={`${panelClass} space-y-3`}>
              <h2 className="text-sm font-bold">Budget Usage</h2>
              {summaryError ? <ErrorState message={summaryError} onRetry={refresh} /> : summaryLoading || !summary ? <LoadingPanel rows={2} />
                : summary.budgets.length ? summary.budgets.map((budget) => {
                  const pct = Math.round(budget.spentPaise / budget.limitPaise * 100);
                  return <div key={budget.id} className="rounded-xl border border-slate-100 p-3 dark:border-slate-800">
                    <div className="flex justify-between gap-2 text-xs"><strong>{budget.categoryName ?? 'Overall'}</strong><span>{formatPaiseToINR(budget.spentPaise)} / {formatPaiseToINR(budget.limitPaise)}</span></div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className={`h-full ${pct >= 100 ? 'bg-red-500' : pct >= budget.alertThresholdPct ? 'bg-amber-500' : 'bg-[#047857]'}`} style={{ width: `${Math.min(100, pct)}%` }} /></div>
                    <p className="mt-1 text-[11px] text-slate-500">{pct}% used · alert at {budget.alertThresholdPct}%</p>
                  </div>;
                }) : <p className="text-sm text-slate-500">No budgets configured for this period.</p>}
            </div>
          </div>
        )
      )}

      {formOpen && draft && (
        <ExpenseActionOverlay
          owner={isOwner}
          title={editingExpense ? isOwner ? 'Edit Business Expense' : 'Edit Expense' : isOwner ? 'Add Business Expense' : 'Add Personal Expense'}
          description={isOwner && editingExpense ? 'Update the recorded expense details.' : undefined}
          panelClassName={isOwner ? 'expense-tracker-single-action' : ''}
          onClose={() => { setFormOpen(false); setDraft(null); }}
          footer={isOwner ? (
            <button type="submit" form="owner-expense-form" disabled={saving || billBusy || !draft.categoryId}>
              {saving ? 'Saving…' : billBusy ? 'Verifying bill…' : 'Save Expense'}
            </button>
          ) : undefined}
        >
          <div className={isOwner ? 'expense-owner-form-intro' : ''}>
            {isOwner && <span className="expense-owner-form-illustration"><Receipt size={34} /></span>}
            {isOwner && <h3>{editingExpense ? 'Update the business expense' : 'Record a Business Expense'}</h3>}
            {isOwner && <p>Add PG-related expenses like food, maintenance, utilities and salaries.</p>}
          </div>
          <form id={isOwner ? 'owner-expense-form' : undefined} onSubmit={(event) => void saveDraft(event)} className="space-y-3">
            {!isOwner && <p className="flex items-center gap-1.5 rounded-xl bg-emerald-50 p-2 text-xs text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"><LockKeyhole size={14} /> Your personal expenses are private.</p>}
            {categoriesError && <ErrorState message={categoriesError} onRetry={refresh} />}
            {isOwner && <label className={labelClass}>Property *
              <select required value={draft.propertyId} onChange={(event) => setDraft({ ...draft, propertyId: event.target.value, attachmentId: null })} className={inputClass}>
                <option value="">Select a property</option>{properties.map((property) => <option key={property.id} value={property.id}>{property.name}</option>)}
              </select>
            </label>}
            <label className={labelClass}>Expense title *
              <input required maxLength={120} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} className={inputClass} placeholder={isOwner ? 'Electricity Bill' : 'Lunch or monthly internet'} />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>Amount (INR) *
                <input required type="number" min="0.01" step="0.01" inputMode="decimal" value={draft.amount} onChange={(event) => setDraft({ ...draft, amount: event.target.value })} className={inputClass} placeholder="0.00" />
              </label>
              <label className={labelClass}>Expense date *
                <input required type="date" max={today} value={draft.expenseDate} onChange={(event) => setDraft({ ...draft, expenseDate: event.target.value, recurringDay: String(Number(event.target.value.slice(8, 10))) })} className={inputClass} />
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>Category *
                <select required value={draft.categoryId} onChange={(event) => setDraft({ ...draft, categoryId: event.target.value })} className={inputClass}>
                  <option value="">Select category</option>{categories.filter((category) => !category.archivedAt || category.id === draft.categoryId).map((category) => <option key={category.id} value={category.id}>{category.name}{category.archivedAt ? ' (archived)' : ''}</option>)}
                </select>
                <button type="button" onClick={() => setInlineCategoryOpen((open) => !open)} className="mt-1 text-[11px] font-semibold text-[#047857] dark:text-[#34D399]">
                  {inlineCategoryOpen ? 'Cancel new category' : '+ Add category'}
                </button>
              </label>
              <label className={labelClass}>Payment method
                <select value={draft.paymentMethod} onChange={(event) => setDraft({ ...draft, paymentMethod: event.target.value as ExpenseMethod | '' })} className={inputClass}>
                  {METHODS.map((method) => <option key={method.value} value={method.value}>{method.label}</option>)}
                </select>
              </label>
            </div>
            {inlineCategoryOpen && (
              <div className="flex flex-col gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/30 sm:flex-row">
                <input required maxLength={60} value={inlineCategoryName} onChange={(event) => setInlineCategoryName(event.target.value)} className={inputClass} placeholder="New category name" />
                <button type="button" disabled={categoryBusy || !inlineCategoryName.trim()} onClick={() => void saveInlineCategory()} className="shrink-0 rounded-xl bg-[#047857] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 dark:bg-[#34D399] dark:text-[#0B1220]">Save Category</button>
              </div>
            )}
            {isOwner && <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>Supplier / vendor
                <input maxLength={120} value={draft.vendor} onChange={(event) => setDraft({ ...draft, vendor: event.target.value })} className={inputClass} />
              </label>
              <label className={labelClass}>Supplier mobile
                <input maxLength={20} value={draft.supplierMobile} onChange={(event) => setDraft({ ...draft, supplierMobile: event.target.value })} className={inputClass} />
              </label>
            </div>}
            {isOwner && <label className={labelClass}>Invoice / reference number
              <input maxLength={120} value={draft.referenceNumber} onChange={(event) => setDraft({ ...draft, referenceNumber: event.target.value })} className={inputClass} />
            </label>}
            <label className={labelClass}>Notes
              <textarea rows={3} maxLength={1000} value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-sm dark:border-[#374151] dark:bg-[#1F2937]" />
            </label>
            <div className="space-y-2 rounded-xl border border-slate-100 p-3 dark:border-slate-800">
              <label className="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={draft.recurring} disabled={Boolean(editingExpense?.recurringScheduleId)} onChange={(event) => setDraft({ ...draft, recurring: event.target.checked })} className="accent-[#047857]" /> {editingExpense?.recurringScheduleId ? 'Monthly recurring schedule (managed separately)' : 'Mark as monthly recurring expense'}</label>
              {draft.recurring && <div className="grid gap-2 sm:grid-cols-2">
                <label className={labelClass}>Recurring payment day (1–31)
                  <input type="number" min="1" max="31" value={draft.recurringDay} onChange={(event) => setDraft({ ...draft, recurringDay: event.target.value })} className={inputClass} />
                </label>
                <label className="flex items-center gap-2 self-end pb-2 text-xs"><input type="checkbox" checked={draft.remindersEnabled} onChange={(event) => setDraft({ ...draft, remindersEnabled: event.target.checked })} className="accent-[#047857]" /><Bell size={14} /> Save reminder preference</label>
                <p className="text-[11px] text-slate-500 sm:col-span-2">Future occurrences are estimates only. Confirm each actual payment using Mark as Paid. Reminder delivery is not configured.</p>
              </div>}
            </div>
            <ExpenseBillUploader ref={billUploaderRef} key={`${editingExpense?.id ?? 'new'}-${draft.propertyId}`} scope={scope} propertyId={isOwner ? draft.propertyId || null : null}
              mediaId={draft.attachmentId} onChange={(id) => setDraft((current) => current ? { ...current, attachmentId: id } : current)} onBusyChange={notifyBusy} />
            {isOwner && editingExpense && <label className={labelClass}>Reason for this financial edit *
              <input required minLength={3} maxLength={500} value={formReason} onChange={(event) => setFormReason(event.target.value)} className={inputClass} placeholder="Explain what changed" />
            </label>}
            {formError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">{formError}</p>}
            {!isOwner && <button type="submit" disabled={saving || billBusy || !draft.categoryId}
              className="w-full rounded-xl bg-[#047857] py-3 text-sm font-semibold text-white disabled:opacity-50 dark:bg-[#34D399] dark:text-[#0B1220]">
              {saving ? 'Saving…' : billBusy ? 'Verifying bill…' : 'Save Expense'}
            </button>}
          </form>
        </ExpenseActionOverlay>
      )}

      {isOwner && historyFilterOpen && historyFilterDraft && (
        <ExpenseActionOverlay
          owner
          title="Filters"
          description="Narrow the expense history using supported filters."
          panelClassName="expense-tracker-filter-page"
          onClose={() => setHistoryFilterOpen(false)}
          footer={(
            <>
              <button type="button" onClick={clearHistoryFilterDraft}>Clear All</button>
              <button type="button" onClick={applyHistoryFilters}>Apply Filters</button>
            </>
          )}
        >
          <div className="expense-filter-fields">
            <label className={labelClass}>Property
              <select value={historyFilterDraft.propertyId ?? 'ALL'} onChange={(event) => setHistoryFilterDraft((current) => current
                ? { ...current, propertyId: event.target.value === 'ALL' ? null : event.target.value } : current)} className={inputClass}>
                <option value="ALL">All Properties</option>
                {properties.map((property) => <option key={property.id} value={property.id}>{property.name}</option>)}
              </select>
            </label>
            <label className={labelClass}>Category
              <select value={historyFilterDraft.categoryId} onChange={(event) => setHistoryFilterDraft((current) => current
                ? { ...current, categoryId: event.target.value } : current)} className={inputClass}>
                <option value="">All Categories</option>
                {categories.filter((category) => !category.archivedAt || category.id === historyFilterDraft.categoryId).map((category) => <option key={category.id} value={category.id}>{category.name}{category.archivedAt ? ' (archived)' : ''}</option>)}
              </select>
            </label>
            <div className="expense-filter-range">
              <label className={labelClass}>Minimum amount (INR)
                <input type="number" min="0" step="0.01" inputMode="decimal" value={historyFilterDraft.minAmount}
                  onChange={(event) => setHistoryFilterDraft((current) => current ? { ...current, minAmount: event.target.value } : current)}
                  className={inputClass} placeholder="No minimum" />
              </label>
              <label className={labelClass}>Maximum amount (INR)
                <input type="number" min="0" step="0.01" inputMode="decimal" value={historyFilterDraft.maxAmount}
                  onChange={(event) => setHistoryFilterDraft((current) => current ? { ...current, maxAmount: event.target.value } : current)}
                  className={inputClass} placeholder="No maximum" />
              </label>
            </div>
            <label className={labelClass}>Payment method
              <select value={historyFilterDraft.method} onChange={(event) => setHistoryFilterDraft((current) => current
                ? { ...current, method: event.target.value } : current)} className={inputClass}>
                <option value="">All Payment Methods</option>
                {METHODS.filter((method) => method.value).map((method) => <option key={method.value} value={method.value}>{method.label}</option>)}
              </select>
            </label>
            <label className={labelClass}>Date range
              <select value={historyFilterDraft.preset} onChange={(event) => setHistoryFilterDraft((current) => current
                ? { ...current, preset: event.target.value } : current)} className={inputClass}>
                <option value="TODAY">Today</option><option value="WEEK">This Week</option><option value="MONTH">This Month</option>
                <option value="LAST_MONTH">Last Month</option><option value="YEAR">This Year</option><option value="ALL">All Time</option><option value="CUSTOM">Custom Range</option>
              </select>
            </label>
            {historyFilterDraft.preset === 'CUSTOM' && (
              <div className="expense-filter-range">
                <label className={labelClass}>From
                  <input type="date" value={historyFilterDraft.customFrom} onChange={(event) => setHistoryFilterDraft((current) => current
                    ? { ...current, customFrom: event.target.value } : current)} className={inputClass} />
                </label>
                <label className={labelClass}>To
                  <input type="date" value={historyFilterDraft.customTo} onChange={(event) => setHistoryFilterDraft((current) => current
                    ? { ...current, customTo: event.target.value } : current)} className={inputClass} />
                </label>
              </div>
            )}
            <label className={labelClass}>Recurring expenses
              <select value={historyFilterDraft.recurring} onChange={(event) => setHistoryFilterDraft((current) => current
                ? { ...current, recurring: event.target.value as HistoryFilterDraft['recurring'] } : current)} className={inputClass}>
                <option value="ALL">All</option><option value="YES">Recurring only</option><option value="NO">Non-recurring only</option>
              </select>
            </label>
            <label className={labelClass}>Receipt attachment
              <select value={historyFilterDraft.attachment} onChange={(event) => setHistoryFilterDraft((current) => current
                ? { ...current, attachment: event.target.value as HistoryFilterDraft['attachment'] } : current)} className={inputClass}>
                <option value="ALL">All</option><option value="YES">With receipt</option><option value="NO">Without receipt</option>
              </select>
            </label>
            <label className={labelClass}>Record status
              <select value={historyFilterDraft.state} onChange={(event) => setHistoryFilterDraft((current) => current
                ? { ...current, state: event.target.value as HistoryFilterDraft['state'] } : current)} className={inputClass}>
                <option value="ACTIVE">Active expenses</option><option value="ARCHIVED">Archived expenses</option><option value="ALL">All expense records</option>
              </select>
            </label>
            {historyFilterError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">{historyFilterError}</p>}
          </div>
        </ExpenseActionOverlay>
      )}

      {isOwner && budgetFormOpen && (
        <ExpenseActionOverlay
          owner
          title={editingBudget ? 'Edit Monthly Budget' : 'Add Monthly Budget'}
          description="Set a planning limit for one property and month."
          panelClassName="expense-tracker-single-action"
          onClose={() => { setBudgetFormOpen(false); setEditingBudget(null); }}
          footer={(
            <button type="submit" form="owner-budget-form" disabled={budgetBusy || !budgetFormPropertyId}>
              {budgetBusy ? 'Saving…' : 'Save Budget'}
            </button>
          )}
        >
          <div className="expense-owner-form-intro">
            <span className="expense-owner-form-illustration"><Target size={34} /></span>
            <h3>{editingBudget ? 'Update your monthly limit' : 'Plan a monthly budget'}</h3>
            <p>Budgets are planning limits, not expenses. Spending totals come from recorded expenses.</p>
          </div>
          <form id="owner-budget-form" onSubmit={(event) => void handleSaveBudget(event)} className="space-y-4">
            <label className={labelClass}>Property *
              <select required disabled={Boolean(editingBudget)} value={budgetFormPropertyId} onChange={(event) => setBudgetFormPropertyId(event.target.value)} className={inputClass}>
                <option value="">Select a property</option>
                {properties.map((property) => <option key={property.id} value={property.id}>{property.name}</option>)}
              </select>
            </label>
            <label className={labelClass}>Month *
              <input required disabled={Boolean(editingBudget)} type="month" value={budgetFormMonth} onChange={(event) => setBudgetFormMonth(event.target.value)} className={inputClass} />
            </label>
            <div className="space-y-1.5">
              <label className={labelClass}>Budget category
                <select value={budgetCategory} disabled={Boolean(editingBudget)}
                  onChange={(event) => setBudgetCategory(event.target.value)} className={inputClass}>
                  <option value="">Overall monthly limit</option>
                  {categories.filter((category) => !category.archivedAt || category.id === budgetCategory).map((category) => <option key={category.id} value={category.id}>{category.name}{category.archivedAt ? ' (archived)' : ''}</option>)}
                </select>
              </label>
              {editingBudget && <span className="block text-[11px] text-slate-500">The category is fixed when updating an existing budget.</span>}
              {!editingBudget && <button type="button" onClick={() => { setBudgetFormOpen(false); setSection('categories'); }}
                className="mt-1 text-[11px] font-semibold text-[#047857] dark:text-[#34D399]">Manage categories</button>}
            </div>
            <label className={labelClass}>Limit (INR) *
              <input required value={budgetAmount} onChange={(event) => setBudgetAmount(event.target.value)}
                inputMode="decimal" type="number" min="0.01" step="0.01" className={inputClass} placeholder="0.00" />
            </label>
            <label className={labelClass}>Alert threshold (%) *
              <input required value={budgetThreshold} onChange={(event) => setBudgetThreshold(event.target.value)}
                type="number" min="50" max="100" className={inputClass} />
            </label>
            {budgetError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">{budgetError}</p>}
          </form>
        </ExpenseActionOverlay>
      )}

      {isOwner && viewingBudget && (
        <ExpenseActionOverlay
          owner
          title={viewingBudget.categoryName ?? 'Overall Monthly Budget'}
          description={`Budget month · ${formatMonth(month)}`}
          panelClassName="expense-tracker-single-action"
          onClose={() => setViewingBudget(null)}
          footer={<button type="button" disabled={!propertyId} onClick={() => { setViewingBudget(null); openBudgetForm(viewingBudget); }}>Edit Budget</button>}
        >
          <div className="space-y-4">
            {renderBudgetCard(viewingBudget, true, false)}
            <p className="rounded-xl border border-slate-200 p-3 text-xs text-slate-500 dark:border-slate-700">
              This view uses the saved budget limit and expense spending returned for the selected month. Budget history is not available beyond the monthly summary contract.
            </p>
          </div>
        </ExpenseActionOverlay>
      )}

      {isOwner && budgetFilterOpen && budgetFilterDraft && (
        <ExpenseActionOverlay
          owner
          title="Budget Filters"
          description="Filter the budgets and monthly records currently available."
          panelClassName="expense-tracker-filter-page"
          onClose={() => setBudgetFilterOpen(false)}
          footer={(
            <>
              <button type="button" onClick={clearBudgetFilterDraft}>Clear All</button>
              <button type="button" onClick={applyBudgetFilters}>Apply Filters</button>
            </>
          )}
        >
          <div className="expense-filter-fields">
            <label className={labelClass}>Property
              <select value={budgetFilterDraft.propertyId ?? 'ALL'} onChange={(event) => setBudgetFilterDraft((current) => current
                ? { ...current, propertyId: event.target.value === 'ALL' ? null : event.target.value } : current)} className={inputClass}>
                <option value="ALL">All Properties</option>
                {properties.map((property) => <option key={property.id} value={property.id}>{property.name}</option>)}
              </select>
            </label>
            <label className={labelClass}>Month
              <input type="month" value={budgetFilterDraft.month} onChange={(event) => setBudgetFilterDraft((current) => current
                ? { ...current, month: event.target.value } : current)} className={inputClass} />
            </label>
            <label className={labelClass}>Category
              <select value={budgetFilterDraft.categoryId} onChange={(event) => setBudgetFilterDraft((current) => current
                ? { ...current, categoryId: event.target.value } : current)} className={inputClass}>
                <option value="">All Categories</option>
                <option value="__overall">Overall monthly budget</option>
                {categories.filter((category) => !category.archivedAt || category.id === budgetFilterDraft.categoryId).map((category) => <option key={category.id} value={category.id}>{category.name}{category.archivedAt ? ' (archived)' : ''}</option>)}
              </select>
            </label>
            <label className={labelClass}>Budget status
              <select value={budgetFilterDraft.status} onChange={(event) => setBudgetFilterDraft((current) => current
                ? { ...current, status: event.target.value as BudgetStatusFilter } : current)} className={inputClass}>
                <option value="ALL">All statuses</option>
                <option value="WITHIN">Within budget</option>
                <option value="APPROACHING">Approaching limit</option>
                <option value="EXCEEDED">Limit reached or exceeded</option>
              </select>
            </label>
            {budgetFilterError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">{budgetFilterError}</p>}
          </div>
        </ExpenseActionOverlay>
      )}

      {detail && (
        <ExpenseActionOverlay owner={isOwner} title={detail.title} description={isOwner ? `${detail.categoryName} · ${formatDate(detail.expenseDate)}` : undefined} onClose={() => setDetail(null)}>
          <div className="space-y-3 text-sm">
            <div className="flex items-center gap-3"><IconBadge iconKey={detail.categoryIcon} color={detail.categoryColor} /><div><p className="text-2xl font-bold font-mono-num">{formatPaiseToINR(detail.amountPaise)}</p><p className="text-xs text-slate-500">{detail.categoryName} · {formatDate(detail.expenseDate)}</p></div></div>
            {detail.propertyName && <p><strong>Property:</strong> {detail.propertyName}</p>}
            {detail.vendor && <p><strong>Supplier:</strong> {detail.vendor}{detail.supplierMobile ? ` · ${detail.supplierMobile}` : ''}</p>}
            <p><strong>Payment method:</strong> {METHODS.find((method) => method.value === detail.paymentMethod)?.label ?? 'Unspecified'}</p>
            {detail.referenceNumber && <p><strong>Reference:</strong> {detail.referenceNumber}</p>}
            {detail.notes && <p className="whitespace-pre-wrap"><strong>Notes:</strong> {detail.notes}</p>}
            <p><strong>Created:</strong> {formatDate(detail.createdAt)}</p>
            {detail.recurringScheduleId && <p className="text-xs text-emerald-700">Recurring payment occurrence.</p>}
            {detail.sourceRentPaymentId && <p className="text-xs text-slate-500">Imported from the existing rent ledger. Corrections follow the rent payment record.</p>}
            {detail.archivedAt && <p className="text-xs text-amber-700">Archived: {detail.archiveReason}</p>}
            {detail.attachmentId && <div className="space-y-2"><h3 className="text-xs font-bold">Secure Bill Preview</h3><SecureBillPreview mediaId={detail.attachmentId} /></div>}
            <div className="flex flex-wrap gap-2">
              {!detail.sourceRentPaymentId && !detail.archivedAt && <button type="button" onClick={() => { setDetail(null); editDraft(detail); }} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold"><Edit3 size={14} />Edit Expense</button>}
              {!detail.sourceRentPaymentId && !detail.archivedAt && <button type="button" onClick={() => void askArchiveExpense(detail)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-600"><Trash2 size={14} />Delete / Archive</button>}
              <button type="button" onClick={() => void showExpenseAudit(detail)} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold"><History size={14} />Edit History</button>
            </div>
          </div>
        </ExpenseActionOverlay>
      )}

      {auditTarget && (
        <Overlay title={`Edit History · ${auditTarget.title}`} onClose={() => setAuditTarget(null)}>
          {auditError ? <ErrorState message={auditError} onRetry={() => void showExpenseAudit(auditTarget)} /> : audit.length ? <AuditList items={audit} /> : <p className="text-sm text-slate-500">No edits recorded.</p>}
        </Overlay>
      )}

      {payingSchedule && (
        <Overlay title="Confirm Recurring Payment" onClose={() => setPayingSchedule(null)}>
          <form onSubmit={(event) => void handleMarkRecurringPaid(event)} className="space-y-3">
            <p className="text-sm">{payingSchedule.title} · due {formatDate(payingSchedule.nextDueDate)}</p>
            <label className={labelClass}>Actual amount paid (INR)
              <input required type="number" min="0.01" step="0.01" value={payingAmount} onChange={(event) => setPayingAmount(event.target.value)} className={inputClass} />
            </label>
            {recurringError && <p role="alert" className="text-xs text-red-600">{recurringError}</p>}
            <button className="w-full rounded-xl bg-[#047857] py-3 text-sm font-semibold text-white dark:bg-[#34D399] dark:text-[#0B1220]">Mark as Paid</button>
          </form>
        </Overlay>
      )}

      {recurringEdit && (
        <Overlay title={recurringHistory ? 'Recurring Schedule History' : 'Edit Recurring Expense'} onClose={() => { setRecurringEdit(null); setRecurringHistory(null); }}>
          {recurringHistory ? recurringEditError ? <ErrorState message={recurringEditError} onRetry={() => void showRecurringHistory(recurringEdit)} /> : <AuditList items={recurringHistory} /> : (
            <form onSubmit={(event) => void handleSaveRecurring(event)} className="space-y-3">
              <label className={labelClass}>Title<input value={recurringEdit.title} onChange={(event) => setRecurringEdit({ ...recurringEdit, title: event.target.value })} className={inputClass} /></label>
              <label className={labelClass}>Expected monthly amount (INR)<input type="number" min="0.01" step="0.01" value={recurringAmountInput} onChange={(event) => setRecurringAmountInput(event.target.value)} className={inputClass} /></label>
              <label className={labelClass}>Category<select value={recurringEdit.categoryId} onChange={(event) => {
                const category = categories.find((item) => item.id === event.target.value);
                if (category) setRecurringEdit({ ...recurringEdit, categoryId: category.id, categoryName: category.name });
              }} className={inputClass}>{categories.filter((category) => !category.archivedAt).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
              <label className={labelClass}>Recurring anchor day<input type="number" min="1" max="31" value={recurringEdit.anchorDay} onChange={(event) => setRecurringEdit({ ...recurringEdit, anchorDay: Number(event.target.value) })} className={inputClass} /></label>
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={recurringEdit.remindersEnabled} onChange={(event) => setRecurringEdit({ ...recurringEdit, remindersEnabled: event.target.checked })} />Reminder preference</label>
              {isOwner && <label className={labelClass}>Edit reason *<input required minLength={3} value={recurringReason} onChange={(event) => setRecurringReason(event.target.value)} className={inputClass} /></label>}
              {recurringEditError && <p role="alert" className="text-xs text-red-600">{recurringEditError}</p>}
              <button className="w-full rounded-xl bg-[#047857] py-3 text-sm font-semibold text-white dark:bg-[#34D399] dark:text-[#0B1220]">Save Schedule</button>
            </form>
          )}
        </Overlay>
      )}
    </main>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return <div className={panelClass}><p className="text-xs text-slate-500">{label}</p><p className="mt-2 text-xl font-bold font-mono-num">{value}</p></div>;
}

function ExpenseRow({ expense, owner, onOpen }: { expense: ExpenseRecord; owner: boolean; onOpen: () => void }) {
  return <button type="button" onClick={onOpen} className={`${owner ? 'expense-owner-recent-row' : ''} flex w-full items-center gap-3 border-b border-slate-100 py-2 text-left last:border-0 dark:border-slate-800`}>
    <IconBadge iconKey={expense.categoryIcon} color={expense.categoryColor} size={17} />
    <span className="min-w-0 flex-1"><strong className="block truncate text-xs">{expense.title}</strong><small className="text-[11px] text-slate-500">{expense.categoryName} · {formatDate(expense.expenseDate)}</small></span>
    <strong className="shrink-0 font-mono-num text-xs">{formatPaiseToINR(expense.amountPaise)}</strong><ChevronRight size={15} className="text-slate-400" />
  </button>;
}

function ExpenseActions({ expense, onView, onEdit, onArchive, onAudit, compact = false }: {
  expense: ExpenseRecord;
  onView: () => void;
  onEdit: () => void;
  onArchive: () => void;
  onAudit: () => void;
  compact?: boolean;
}) {
  if (compact) {
    return (
      <details className="expense-mobile-actions">
        <summary aria-label={`Actions for ${expense.title}`}><MoreVertical size={18} /></summary>
        <div className="expense-mobile-action-menu">
          <button type="button" onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); onView(); }}><Receipt size={14} />View details</button>
          {!expense.sourceRentPaymentId && !expense.archivedAt && <button type="button" onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); onEdit(); }}><Edit3 size={14} />Edit expense</button>}
          {expense.hasAttachment && <button type="button" onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); onView(); }}><FileImage size={14} />View bill</button>}
          <button type="button" onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); onAudit(); }}><History size={14} />Edit history</button>
          {!expense.sourceRentPaymentId && !expense.archivedAt && <button type="button" onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); onArchive(); }} className="text-red-600"><Trash2 size={14} />Archive expense</button>}
        </div>
      </details>
    );
  }
  return <div className="flex flex-wrap gap-1.5">
    <button type="button" onClick={onView} title="View Details" className="rounded-lg border p-2"><Receipt size={14} /></button>
    {!expense.sourceRentPaymentId && !expense.archivedAt && <button type="button" onClick={onEdit} title="Edit Expense" className="rounded-lg border p-2"><Edit3 size={14} /></button>}
    {expense.hasAttachment && <button type="button" onClick={onView} title="View Bill" className="rounded-lg border p-2"><FileImage size={14} /></button>}
    <button type="button" onClick={onAudit} title="Edit History" className="rounded-lg border p-2"><History size={14} /></button>
    {!expense.sourceRentPaymentId && !expense.archivedAt && <button type="button" onClick={onArchive} title="Archive Expense" className="rounded-lg border border-red-200 p-2 text-red-600"><Trash2 size={14} /></button>}
  </div>;
}

function OwnerIncomeRow({ payment }: { payment: OwnerRentIncome }) {
  return <article className={`${panelClass} flex items-center gap-3`}>
    <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-[#047857] dark:bg-emerald-950 dark:text-[#34D399]"><TrendingUp size={19} /></span>
    <div className="min-w-0 flex-1"><strong className="block truncate text-sm">{payment.tenantName}</strong><p className="text-[11px] text-slate-500">{payment.propertyName} · {formatDate(payment.receivedDate)} · {payment.receiptNumber}</p></div>
    <strong className="font-mono-num text-sm text-emerald-700 dark:text-emerald-300">{formatPaiseToINR(Math.round(payment.amount * 100))}</strong>
  </article>;
}

function AuditList({ items }: { items: ExpenseHistoryEvent[] }) {
  return <div className="space-y-3">
    {items.map((item) => (
      <article key={item.id} className="rounded-xl border border-slate-100 p-3 text-xs dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-2"><strong>{item.event.replaceAll('_', ' ')}</strong><time className="text-slate-500">{new Date(item.createdAt).toLocaleString('en-IN')}</time></div>
        <p className="mt-1 text-slate-500">{item.actorName || 'Account owner'}{item.reason ? ` · ${item.reason}` : ''}</p>
        {item.previousValues && <pre className="mt-2 overflow-auto rounded-lg bg-slate-50 p-2 text-[10px] dark:bg-slate-900">Previous: {JSON.stringify(item.previousValues, null, 2)}</pre>}
        {item.updatedValues && <pre className="mt-2 overflow-auto rounded-lg bg-slate-50 p-2 text-[10px] dark:bg-slate-900">Updated: {JSON.stringify(item.updatedValues, null, 2)}</pre>}
      </article>
    ))}
  </div>;
}
