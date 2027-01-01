import { TenantSecurityDepositCard } from '../security-deposits/DepositSummary';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Banknote, BedDouble, Building2, CalendarDays, CheckCircle2, ChevronLeft,
  Clock3, CreditCard, Eye, FileText, History, Home, Layers3,
  Pencil, Phone, ReceiptText, ShieldCheck, Wallet, X,
} from 'lucide-react';
import { AnimatedCounter, AnimatedProgressBar, AnimatedSection, Skeleton, SplitBlurText } from '../../components/ui/AnimationAndSkeleton';
import { useOwnerDashboard } from '../../pages/owner/useOwnerDashboard';
import { formatINR } from '../../utils/formatters';
import { CurrentRentDisplay } from '../../components/ui/CurrentRentDisplay';
import {
  InvoiceHistoryRow, PaymentHistoryV2Row, RentCardV2, TenantDetails,
  applyRentalModificationCredit,
  generateEligibleInvoices,
  rentTenantDetails, rentTenantInvoiceHistory, tenantPaymentHistoryV2,
} from './rentApi';
import { BillingCommencementDialog, CollectDialog } from './RentManagementPage';
import { PaymentCorrectionDialog, PaymentDetailsDialog } from './PaymentHistoryDialogs';
import { collectionCountdown } from './conversionDates';
import { TenantAvatar } from './TenantAvatar';
import { useFinanceActionPage } from './useFinanceActionPage';
import { OwnerTenantActionSheet, TenantActionPreview } from '../onboarding/OwnerTenantActionSheet';
import type { Terms } from '../onboarding/onboardingApi';

type Tab = 'overview' | 'history' | 'stay';
type RentTenantDetailsPageProps = {
  stayId?: string;
  propertyId?: string;
  period?: string;
  onClose?: () => void;
  onFinancialChange?: () => void;
  externalRefresh?: number;
};

function DetailRows({ items }: { items: Array<{ label: string; value: React.ReactNode; icon: React.ReactNode }> }) {
  return (
    <dl className="rent-details-rows">
      {items.map((item) => (
        <div key={item.label}>
          <dt><span aria-hidden="true">{item.icon}</span>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

const detailDate = (value: string | null | undefined) => {
  if (!value) return 'Not available';
  const date = new Date(`${value.slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
  });
};

const enumLabel = (value: string | null | undefined) => {
  if (!value) return 'Not available';
  const known: Record<string, string> = {
    DAILY: 'Daily',
    BILLING_SETUP_REQUIRED: 'Billing setup required',
    NOT_INVOICED: 'Not invoiced',
    MONTHLY_JOINING_DATE: 'Monthly · Joining date',
    MONTHLY_FIXED_DATE: 'Monthly · Fixed date',
    JOINING_DATE: 'Joining date',
    CHECKOUT_DATE: 'Checkout date',
    CUSTOM_DATE: 'Custom date',
    STANDARD_30: 'Standard 30-day method',
    ACTUAL_CALENDAR: 'Actual calendar days',
    ACTIVE: 'Active',
    SUPERSEDED: 'Superseded',
    CANCELLED: 'Cancelled',
    PAID: 'Paid',
    PARTIAL: 'Partially paid',
    UNPAID: 'Unpaid',
    UPCOMING: 'Upcoming',
    DUE_SOON: 'Due soon',
    DUE_TODAY: 'Due today',
    WITHIN_GRACE_PERIOD: 'Within grace period',
    DEADLINE_TODAY: 'Deadline today',
    OVERDUE: 'Overdue',
  };
  return known[value] || value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
};

export function RentTenantDetailsPage({
  stayId: suppliedStayId,
  propertyId: suppliedPropertyId,
  period: suppliedPeriod,
  onClose,
  onFinancialChange,
  externalRefresh = 0,
}: RentTenantDetailsPageProps = {}) {
  const navigate = useNavigate();
  const route = useParams();
  const stayId = suppliedStayId || route.stayId;
  const [params] = useSearchParams();
  const dashboard = useOwnerDashboard(true);
  const propertyId = suppliedPropertyId || params.get('propertyId') || dashboard.selected?.id;
  const period = suppliedPeriod ?? params.get('period');
  const periodRange = useMemo<{ start?: string; end?: string }>(() => {
    if (!period || !/^\d{4}-\d{2}$/.test(period)) return {};
    const [year, month] = period.split('-').map(Number);
    return {
      start: `${period}-01`,
      end: new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10),
    };
  }, [period]);
  const billingPeriodRange = useMemo(() => {
    if (periodRange.start && periodRange.end) return { start: periodRange.start, end: periodRange.end };
    const currentMonth = indianDate().slice(0, 7);
    const [year, month] = currentMonth.split('-').map(Number);
    return { start: `${currentMonth}-01`, end: new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10) };
  }, [periodRange]);
  const [tab, setTab] = useState<Tab>('overview');
  const [closing, setClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const [historySection, setHistorySection] = useState<'payments' | 'invoices'>('payments');
  const [details, setDetails] = useState<TenantDetails | null>(null);
  const [payments, setPayments] = useState<PaymentHistoryV2Row[]>([]);
  const [paymentTotal, setPaymentTotal] = useState(0);
  const [paymentOffset, setPaymentOffset] = useState(0);
  const [paymentHistoryLoading, setPaymentHistoryLoading] = useState(false);
  const [invoices, setInvoices] = useState<InvoiceHistoryRow[]>([]);
  const [invoiceTotal, setInvoiceTotal] = useState(0);
  const [invoiceOffset, setInvoiceOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [collect, setCollect] = useState<RentCardV2 | null>(null);
  const [billingStart, setBillingStart] = useState<RentCardV2 | null>(null);
  const [rentalAction, setRentalAction] = useState<TenantActionPreview | null>(null);
  const [notice, setNotice] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [success, setSuccess] = useState<{ paymentId: string; receiptNumber: string; amount: number; remainingBalance: number } | null>(null);
  const [paymentDetails, setPaymentDetails] = useState<{ payment?: PaymentHistoryV2Row; paymentId?: string; view: 'details' | 'receipt'; focusHistory?: boolean } | null>(null);
  const [paymentToCorrect, setPaymentToCorrect] = useState<PaymentHistoryV2Row | null>(null);
  const paymentHistoryKey = JSON.stringify([propertyId, stayId, refresh]);
  const paymentHistoryKeyRef = useRef('');
  const paymentHistoryLoadedKeyRef = useRef('');

  const closeSidebar = () => {
    if (closing || closeTimerRef.current !== null) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (onClose) onClose();
      else navigate(-1);
      return;
    }
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      if (onClose) onClose();
      else navigate(-1);
    }, 260);
  };

  useFinanceActionPage(pageRef, closeSidebar);

  useEffect(() => () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
  }, []);

  useEffect(() => {
    paymentHistoryKeyRef.current = paymentHistoryKey;
  }, [paymentHistoryKey]);
  useEffect(() => {
    const now = Date.now();
    const istNow = now + (5.5 * 60 * 60 * 1000);
    const istDate = new Date(istNow);
    const nextIstMidnight = Date.UTC(istDate.getUTCFullYear(), istDate.getUTCMonth(), istDate.getUTCDate() + 1);
    const timer = window.setTimeout(() => setRefresh((value) => value + 1), Math.max(100, nextIstMidnight - istNow));
    return () => window.clearTimeout(timer);
  }, [refresh]);

  useEffect(() => {
    const refreshOnResume = () => setRefresh((value) => value + 1);
    const onVisibility = () => { if (document.visibilityState === 'visible') refreshOnResume(); };
    window.addEventListener('focus', refreshOnResume);
    window.addEventListener('tenant-allocation-updated', refreshOnResume);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', refreshOnResume);
      window.removeEventListener('tenant-allocation-updated', refreshOnResume);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    if (!propertyId || !stayId) return;
    let active = true;
    setLoading(true);
    setError('');
    void rentTenantDetails(propertyId, stayId, periodRange.start, periodRange.end)
      .then((value) => { if (active) setDetails(value); })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : 'Tenant details could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [propertyId, stayId, periodRange.start, periodRange.end, refresh, externalRefresh]);

  useEffect(() => {
    if (!propertyId || !stayId || tab !== 'history') return;
    if (paymentHistoryLoadedKeyRef.current === paymentHistoryKey) return;
    let active = true;
    setPaymentHistoryLoading(true);
    setError('');
    Promise.all([
      tenantPaymentHistoryV2(propertyId, stayId, 10, 0),
      rentTenantInvoiceHistory(propertyId, stayId, 10, 0),
    ]).then(([paymentResult, invoiceResult]) => {
      if (!active) return;
      setPayments(paymentResult.items);
      setPaymentTotal(paymentResult.total);
      setPaymentOffset(paymentResult.items.length);
      setInvoices(invoiceResult.items);
      setInvoiceTotal(invoiceResult.total);
      setInvoiceOffset(invoiceResult.items.length);
      paymentHistoryLoadedKeyRef.current = paymentHistoryKey;
    }).catch((reason) => {
      if (active) setError(reason instanceof Error ? reason.message : 'Tenant history could not be loaded.');
    }).finally(() => { if (active) setPaymentHistoryLoading(false); });
    return () => { active = false; };
  }, [propertyId, stayId, tab, refresh, paymentHistoryKey, externalRefresh]);

  const loadMoreTenantPayments = async () => {
    if (!propertyId || !stayId || paymentHistoryLoading || payments.length >= paymentTotal) return;
    const requestKey = paymentHistoryKeyRef.current;
    setPaymentHistoryLoading(true);
    try {
      const result = await tenantPaymentHistoryV2(propertyId, stayId, 10, paymentOffset);
      if (requestKey !== paymentHistoryKeyRef.current) return;
      setPayments((current) => {
        const byId = new Map<string, PaymentHistoryV2Row>();
        current.forEach((payment) => byId.set(payment.id, payment));
        result.items.forEach((payment) => { if (!byId.has(payment.id)) byId.set(payment.id, payment); });
        return [...byId.values()];
      });
      setPaymentTotal(result.total);
      setPaymentOffset((current) => current + result.items.length);
    } catch (reason) {
      if (requestKey === paymentHistoryKeyRef.current) {
        setError(reason instanceof Error ? reason.message : 'More tenant payment history could not be loaded.');
      }
    } finally {
      if (requestKey === paymentHistoryKeyRef.current) setPaymentHistoryLoading(false);
    }
  };

  const loadMoreTenantInvoices = async () => {
    if (!propertyId || !stayId || paymentHistoryLoading || invoices.length >= invoiceTotal) return;
    const requestKey = paymentHistoryKeyRef.current;
    setPaymentHistoryLoading(true);
    try {
      const result = await rentTenantInvoiceHistory(propertyId, stayId, 10, invoiceOffset);
      if (requestKey !== paymentHistoryKeyRef.current) return;
      setInvoices((current) => {
        const byId = new Map<string, InvoiceHistoryRow>();
        current.forEach((invoice) => byId.set(invoice.id, invoice));
        result.items.forEach((invoice) => { if (!byId.has(invoice.id)) byId.set(invoice.id, invoice); });
        return [...byId.values()];
      });
      setInvoiceTotal(result.total);
      setInvoiceOffset((current) => current + result.items.length);
    } catch (reason) {
      if (requestKey === paymentHistoryKeyRef.current) {
        setError(reason instanceof Error ? reason.message : 'More tenant invoice history could not be loaded.');
      }
    } finally {
      if (requestKey === paymentHistoryKeyRef.current) setPaymentHistoryLoading(false);
    }
  };

  const groupedPayments = useMemo(() => {
    const groups = new Map<string, PaymentHistoryV2Row[]>();
    payments.forEach((payment) => {
      const month = payment.received_date.slice(0, 7) || 'unknown';
      groups.set(month, [...(groups.get(month) || []), payment]);
    });
    return [...groups.entries()]
      .sort(([left], [right]) => right.localeCompare(left))
      .map(([month, items]) => ({
        month,
        label: /^\d{4}-\d{2}$/.test(month)
          ? new Date(`${month}-01T12:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
          : 'Date not available',
        items,
      }));
  }, [payments]);

  const openCollect = async () => {
    if (!propertyId || !stayId || !details) return;
    setError('');
    setNotice('');
    setLoading(true);
    try {
      let latest = await rentTenantDetails(propertyId, stayId, periodRange.start, periodRange.end);
      setDetails(latest);
      if (!latest.card.agreement_id) {
        setBillingStart(latest.card);
        return;
      }
      if (!latest.card.unpaid_invoice_ids.length || latest.card.total_outstanding <= 0) {
        await generateEligibleInvoices(propertyId, indianDate());
        latest = await rentTenantDetails(propertyId, stayId, periodRange.start, periodRange.end);
        setDetails(latest);
        setRefresh((value) => value + 1);
        if (latest.card.invoice_id) {
          await applyRentalModificationCredit(stayId, latest.card.invoice_id);
          latest = await rentTenantDetails(propertyId, stayId, periodRange.start, periodRange.end);
          setDetails(latest);
        }
        onFinancialChange?.();
      }
      if (latest.card.unpaid_invoice_ids.length && latest.card.total_outstanding > 0) {
        setCollect(latest.card);
      } else if (latest.card.payment_state === 'PAID') {
        setNotice(`This tenant is paid${latest.card.next_billing_date ? `. Next billing date: ${latest.card.next_billing_date}` : ''}.`);
      } else {
        const nextDate = latest.card.next_billing_date || latest.card.effective_date || latest.card.billing_start_date;
        setNotice(nextDate
          ? `There is no collectible invoice yet. The next eligible billing date is ${nextDate}.`
          : 'There is no collectible invoice for this tenant yet.');
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Collectible invoices could not be prepared.');
    } finally {
      setLoading(false);
    }
  };

  if (!propertyId || !stayId) {
    return <div className="p-4 text-sm text-[#64748B]">Tenant details are unavailable.</div>;
  }
  if (loading && !details) return (
    <div ref={pageRef} className={`rent-details-backdrop ${closing ? 'is-closing' : ''}`}>
      <section className="rent-details-sidebar" role="dialog" aria-modal="true" aria-label="Loading tenant details">
        <header className="rent-details-header">
          <button type="button" aria-label="Back" onClick={closeSidebar}><ChevronLeft size={21} /></button>
          <div><h1>Rent Details</h1><p>Rent and stay details</p></div>
          <button type="button" aria-label="Close" onClick={closeSidebar}><X size={20} /></button>
        </header>
        <div className="rent-details-scroll" role="status" aria-label="Loading tenant details">
          <div className="rent-details-loading-person"><Skeleton className="h-12 w-12 rounded-full" /><div className="flex-1"><Skeleton className="h-4 w-2/3" /><Skeleton className="mt-2 h-3 w-1/2" /></div></div>
          <div className="mt-4 grid grid-cols-3 gap-2"><Skeleton className="h-24" /><Skeleton className="h-24" /><Skeleton className="h-24" /></div>
          <Skeleton className="mt-4 h-40" /><Skeleton className="mt-3 h-40" />
        </div>
      </section>
    </div>
  );
  if (!details) return (
    <div ref={pageRef} className={`rent-details-backdrop ${closing ? 'is-closing' : ''}`}>
      <section className="rent-details-sidebar" role="dialog" aria-modal="true" aria-label="Tenant details unavailable">
        <header className="rent-details-header">
          <button type="button" aria-label="Back" onClick={closeSidebar}><ChevronLeft size={21} /></button>
          <div><h1>Rent Details</h1><p>Rent and stay details</p></div>
          <button type="button" aria-label="Close" onClick={closeSidebar}><X size={20} /></button>
        </header>
        <div className="rent-details-scroll">
            <TenantSecurityDepositCard stayId={stayId} owner/>
          <p role="alert" className="rent-details-error">{error || 'Tenant details could not be loaded.'}</p>
          <button type="button" onClick={() => setRefresh((value) => value + 1)} className="rent-details-primary">Retry</button>
        </div>
      </section>
    </div>
  );

  const card = details.card;
  const tenant = details.tenant as { full_name?: string; mobile?: string };
  const property = details.property as { property_name?: string };
  const room = details.room as { room_number?: string } | null;
  const bed = details.bed as { label?: string } | null;
  const stay = details.stay as {
    status?: string;
    joining_date?: string;
    planned_checkout?: string | null;
    ended_at?: string | null;
    stay_type?: 'MONTHLY' | 'DAILY';
    days?: number | null;
    base_rent?: number;
    agreed_rent?: number;
    discount?: number;
    security_deposit?: number | null;
  };
  const agreement = details.agreement as {
    billing_model?: string;
    billing_start_date?: string;
    effective_date?: string;
    anchor_day?: number;
    grace_days?: number;
    proration_method?: string;
    deadline_policy?: string;
    deadline_date?: string | null;
    status?: string;
  } | null;
  const dailyBilling = agreement?.billing_model === 'DAILY';
  const completedDays = card.stay_completed_days;
  const remainingDays = card.stay_remaining_days;
  const plannedDays = stay.days ?? (
    completedDays !== null && completedDays !== undefined &&
    remainingDays !== null && remainingDays !== undefined
      ? completedDays + remainingDays
      : null
  );
  const progressPercent = plannedDays && plannedDays > 0 && completedDays !== null && completedDays !== undefined
    ? Math.min(100, Math.max(0, Math.round(completedDays / plannedDays * 100)))
    : null;
  const checkoutMessage = stay.status === 'ENDED'
    ? 'Completed checkout'
    : card.checkout_overdue_days > 0
      ? `Checkout overdue by ${card.checkout_overdue_days} day${card.checkout_overdue_days === 1 ? '' : 's'}`
      : card.checkout_today
      ? 'Checkout today'
      : card.checkout_remaining_days !== null && card.checkout_remaining_days > 0
        ? `Checkout in ${card.checkout_remaining_days} day${card.checkout_remaining_days === 1 ? '' : 's'}`
        : 'Not available';

  return (
    <>
      <div ref={pageRef} className={`rent-details-backdrop ${closing ? 'is-closing' : ''}`} role="presentation" onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeSidebar();
      }}>
        <section className={`rent-details-sidebar ${closing ? 'is-closing' : ''}`} role="dialog" aria-modal="true" aria-label="Tenant rent and stay details">
          <header className="rent-details-header">
            <button type="button" aria-label="Back" onClick={closeSidebar}><ChevronLeft size={21} /></button>
            <div><SplitBlurText as="h1" text="Rent Details" /><p>Rent and stay details</p></div>
            <button type="button" aria-label="Close" onClick={closeSidebar}><X size={20} /></button>
          </header>
          <div className="rent-details-scroll">
            <AnimatedSection className="rent-details-tenant">
              <TenantAvatar mediaId={card.photo_media_id} name={tenant.full_name || card.tenant_name} size={52} />
              <div className="rent-details-tenant-copy">
                <SplitBlurText as="h2" text={tenant.full_name || card.tenant_name} />
                <p>{property.property_name || 'Property'} · Room {room?.room_number || 'Not assigned'} · Bed {bed?.label || 'Not assigned'}</p>
              </div>
              <span className={`rent-details-status ${card.payment_state === 'PAID' ? 'paid' : card.deadline_state === 'OVERDUE' ? 'overdue' : card.payment_state === 'PARTIAL' ? 'partial' : 'neutral'}`}>
                {card.payment_state !== 'PAID' && card.deadline_state === 'OVERDUE' ? 'Overdue' : enumLabel(card.payment_state)}
              </span>
              {tenant.mobile && <a href={`tel:${tenant.mobile}`} aria-label={`Call ${tenant.full_name || card.tenant_name}`}><Phone size={18} /></a>}
            </AnimatedSection>

            {error && <div role="alert" className="rent-details-error"><span>{error}</span><button type="button" onClick={() => setRefresh((value) => value + 1)}>Retry</button></div>}
            {notice && <div role="status" className="rent-details-notice">{notice}</div>}
            {period && period < indianDate().slice(0, 7) && <p className="rent-details-period-notice">Historical financial values for {period}. Live countdowns remain current.</p>}

            <nav className="rent-details-tabs" role="tablist" aria-label="Tenant details sections">
              {(['overview', 'history', 'stay'] as Tab[]).map((value) => (
                <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => setTab(value)}>
                  {value === 'overview' ? 'Overview' : value === 'history' ? 'Payment History' : 'Stay Details'}
                </button>
              ))}
            </nav>

            <div key={tab} className="rent-details-tab-content">
              {tab === 'overview' && (
                <div className="rent-details-sections">
                  <AnimatedSection className="rent-details-current-rate">
                    <span>Current agreed rent</span>
                    <CurrentRentDisplay baseRent={card.base_rent} agreedRent={card.agreed_rent} stayType={card.stay_type} />
                  </AnimatedSection>
                  <section className="rent-details-financial-grid" aria-label="Rent summary">
                    <AnimatedSection className="rent-details-financial-card total">
                      <Wallet size={19} /><span>Total Rent</span><strong><AnimatedCounter value={card.period_rent} format={formatINR} /></strong>
                    </AnimatedSection>
                    <AnimatedSection className="rent-details-financial-card paid">
                      <CheckCircle2 size={19} /><span>Paid</span><strong><AnimatedCounter value={card.period_paid} format={formatINR} /></strong>
                    </AnimatedSection>
                    <AnimatedSection className="rent-details-financial-card outstanding">
                      <ReceiptText size={19} /><span>Outstanding</span><strong><AnimatedCounter value={card.total_outstanding} format={formatINR} /></strong>
                    </AnimatedSection>
                  </section>
                  <AnimatedSection className="rent-details-arrears">
                    <span><Clock3 size={18} />Previous Arrears</span>
                    <strong><AnimatedCounter value={card.previous_arrears} format={formatINR} /></strong>
                  </AnimatedSection>
                  {card.allocation_inconsistency && <p role="alert" className="rent-details-error">Allocation inconsistency detected. Review the ledger before collection.</p>}

                  <AnimatedSection className="rent-details-card rent-details-card-green">
                    <div className="rent-details-card-heading"><h2><CalendarDays size={18} />Stay Progress</h2><span>{completedDays ?? 'Not available'} of {plannedDays ?? 'Not available'} days</span></div>
                    {progressPercent !== null && <AnimatedProgressBar value={completedDays || 0} max={plannedDays || 1} label="Stay progress" className="rent-details-progress" />}
                    <div className="rent-details-progress-caption">
                      {progressPercent === null ? 'Progress unavailable' : `${progressPercent}% completed`}
                      {card.stay_type === 'MONTHLY' && card.current_cycle_start && card.current_cycle_end
                        ? ` · Current billing cycle ${detailDate(card.current_cycle_start)} – ${detailDate(card.current_cycle_end)}`
                        : ''}
                    </div>
                    <DetailRows items={[
                      { label: 'Joining date', value: detailDate(stay.joining_date), icon: <CalendarDays size={16} /> },
                      { label: 'Planned checkout', value: detailDate(stay.planned_checkout), icon: <CalendarDays size={16} /> },
                      { label: 'Completed stay days', value: completedDays ?? 'Not available', icon: <CheckCircle2 size={16} /> },
                      { label: 'Remaining stay days', value: remainingDays ?? 'Not available', icon: <Clock3 size={16} /> },
                      { label: 'Checkout status', value: checkoutMessage, icon: <Clock3 size={16} /> },
                      { label: 'Checkout overdue days', value: card.checkout_overdue_days, icon: <Clock3 size={16} /> },
                    ]} />
                  </AnimatedSection>

                  <AnimatedSection className="rent-details-card rent-details-card-purple">
                    <h2><ReceiptText size={18} />Payment Timeline</h2>
                    <DetailRows items={[
                      { label: 'Original due date', value: detailDate(card.original_due_date || card.oldest_unpaid_due), icon: <CalendarDays size={16} /> },
                      { label: 'Grace days remaining', value: card.grace_days_remaining, icon: <Clock3 size={16} /> },
                      { label: 'Final payment deadline', value: detailDate(card.final_payment_deadline || card.oldest_unpaid_deadline), icon: <CalendarDays size={16} /> },
                      { label: 'Last payment', value: card.last_payment_date ? `${detailDate(card.last_payment_date)}${card.last_payment_amount !== null ? ` · ${formatINR(card.last_payment_amount)}` : ''}` : 'Not yet paid', icon: <Banknote size={16} /> },
                      { label: 'Rent covered until', value: detailDate(card.rent_covered_until), icon: <CalendarDays size={16} /> },
                      { label: 'Deadline status', value: enumLabel(card.deadline_state), icon: <Clock3 size={16} /> },
                    ]} />
                  </AnimatedSection>

                  {card.billing_state && <p className="rent-details-period-notice">Agreed rent {formatINR(card.agreed_rent)} · No issued invoice yet. Unbilled rent is not included in the outstanding balance.</p>}
                  {card.payment_state === 'PAID' && card.unpaid_invoice_ids.length === 0 && card.total_outstanding <= 0
                    ? <button type="button" disabled className="rent-details-paid-button">Paid{card.next_billing_date ? ` · Next billing ${detailDate(card.next_billing_date)}` : ''}</button>
                    : <button type="button" onClick={() => void openCollect()} className="rent-details-primary">Collect Rent</button>}
                  {stay.status === 'ACTIVE' && <button type="button" onClick={() => {
                    const terms: Terms = {
                      bedId: card.bed_id || '', bedLabel: card.bed_label || card.bed_code || 'Not available',
                      roomId: card.room_id || '', roomNumber: card.room_number || 'Not available',
                      floorId: card.floor_id || '', floorName: card.floor_name || 'Not available',
                      sharingId: card.sharing_type_id || '', sharingName: card.sharing_type_name || 'Not available',
                      joiningDate: card.joining_date, stayType: card.stay_type,
                      baseRent: String(card.base_rent), agreedRent: String(card.agreed_rent),
                      discount: String(card.discount), discountPercent: card.base_rent > 0 ? String(Math.round(card.discount / card.base_rent * 10000) / 100) : '0',
                      deposit: card.security_deposit == null ? null : String(card.security_deposit),
                      totalRent: String(card.agreed_rent), plannedCheckout: card.planned_checkout,
                      pricingSource: card.pricing_source,
                    };
                    setRentalAction({
                      action: 'rent', stayId: card.stay_id, propertyId: card.property_id,
                      name: card.tenant_name,
                      property: String(details.property.property_name || details.property.name || 'Property unavailable'),
                      terms,
                    });
                  }} className="rent-details-primary">Edit Rent & Stay Type</button>}
                </div>
              )}

              {tab === 'history' && (
                <section className="rent-details-sections">
                  <div className="rent-details-history-tabs" role="tablist" aria-label="Tenant financial history">
                    <button type="button" role="tab" aria-selected={historySection === 'payments'} onClick={() => setHistorySection('payments')}>Payment History</button>
                    <button type="button" role="tab" aria-selected={historySection === 'invoices'} onClick={() => setHistorySection('invoices')}>Invoices</button>
                  </div>
                  {historySection === 'payments' ? (
                    <div className="rent-details-payment-list">
                      {paymentHistoryLoading && !payments.length && [0, 1].map((item) => <Skeleton key={item} className="h-28" />)}
                      {groupedPayments.map((group) => (
                        <section key={group.month} aria-label={group.label}>
                          <h2 className="rent-details-history-month">{group.label}</h2>
                          {group.items.map((payment) => (
                            <article key={payment.id} className="rent-details-payment-card">
                              <div className="rent-details-payment-heading">
                                <span><strong>{formatINR(Number(payment.amount))}</strong><small>{detailDate(payment.received_date)}</small></span>
                                <span className={`rent-details-status ${payment.correction_status === 'RECORDED' || payment.correction_status === 'CORRECTED' ? 'paid' : 'partial'}`}>{enumLabel(payment.correction_status)}</span>
                              </div>
                              <p>{payment.receipt_number} · {enumLabel(payment.method)}</p>
                              <small>{payment.property_name} · {payment.floor_name || 'Floor not assigned'} · {payment.room_number || 'Room not assigned'} · {payment.bed_label || 'Bed not assigned'}</small>
                              <p className="rent-details-proof-state">Payment proof: {payment.effective_media_id ? 'Available' : 'Not attached'}</p>
                              {payment.reference && <p className="rent-details-reference">Reference: {payment.reference}</p>}
                              {payment.reversal_reason && <p className="rent-details-reversal">{payment.reversal_reason}</p>}
                              <div className="rent-details-payment-actions">
                                <button type="button" onClick={() => setPaymentDetails({ payment, view: 'details' })}><Eye size={15} />View Details</button>
                                <button type="button" onClick={() => setPaymentDetails({ payment, view: 'details', focusHistory: true })}><History size={15} />Edit History</button>
                                <button type="button" onClick={() => setPaymentDetails({ payment, view: 'receipt' })}><ReceiptText size={15} />View Receipt</button>
                                {(payment.correction_status === 'RECORDED' || payment.correction_status === 'CORRECTED') &&
                                  <button type="button" onClick={() => setPaymentToCorrect(payment)}><Pencil size={15} />Edit Payment</button>}
                              </div>
                            </article>
                          ))}
                        </section>
                      ))}
                      {!paymentHistoryLoading && !error && !payments.length && <p className="rent-details-empty">No payment history for this tenant and stay.</p>}
                      {payments.length < paymentTotal && <button type="button" disabled={paymentHistoryLoading} onClick={() => void loadMoreTenantPayments()} className="rent-details-more-button">{paymentHistoryLoading ? 'Loading…' : 'Load 10 more payments'}</button>}
                      {paymentHistoryLoading && payments.length > 0 && <p role="status" className="rent-details-loading-more">Loading payment history…</p>}
                    </div>
                  ) : (
                    <div className="rent-details-payment-list">
                      {invoices.map((invoice) => (
                        <article key={invoice.id} className="rent-details-invoice-card">
                          <div><strong>{invoice.invoice_number}</strong><span className={`rent-details-status ${invoice.payment_state === 'PAID' ? 'paid' : invoice.payment_state === 'PARTIAL' ? 'partial' : 'neutral'}`}>{enumLabel(invoice.payment_state)}</span></div>
                          <p>{detailDate(invoice.period_start)} – {detailDate(invoice.period_end)}</p>
                          <DetailRows items={[
                            { label: 'Invoice amount', value: formatINR(invoice.invoice_amount), icon: <FileText size={16} /> },
                            { label: 'Chargeable days', value: invoice.chargeable_days, icon: <CalendarDays size={16} /> },
                            { label: 'Collection countdown', value: collectionCountdown(invoice.original_due_date, invoice.final_payment_deadline, invoice.payment_state === 'PAID'), icon: <Clock3 size={16} /> },
                            { label: 'Paid', value: formatINR(invoice.paid_amount), icon: <CheckCircle2 size={16} /> },
                            { label: 'Balance', value: formatINR(invoice.balance), icon: <Wallet size={16} /> },
                            { label: 'Original due date', value: detailDate(invoice.original_due_date), icon: <CalendarDays size={16} /> },
                            { label: 'Final deadline', value: detailDate(invoice.final_payment_deadline), icon: <Clock3 size={16} /> },
                          ]} />
                        </article>
                      ))}
                      {invoices.length < invoiceTotal && <button type="button" disabled={paymentHistoryLoading} onClick={() => void loadMoreTenantInvoices()} className="rent-details-more-button">{paymentHistoryLoading ? 'Loading…' : 'Load 10 more invoices'}</button>}
                      {!invoices.length && !paymentHistoryLoading && <p className="rent-details-empty">No invoice history for this tenant and stay.</p>}
                    </div>
                  )}
                </section>
              )}

              {tab === 'stay' && (
                <div className="rent-details-sections">
                  <AnimatedSection className="rent-details-card rent-details-card-green">
                    <h2><Home size={18} />Stay Details</h2>
                    <div className="rent-details-current-rate">
                      <span>Current agreed rent</span>
                      <CurrentRentDisplay baseRent={card.base_rent} agreedRent={card.agreed_rent} stayType={card.stay_type} />
                    </div>
                    <DetailRows items={[
                      { label: 'Property', value: property.property_name || 'Not available', icon: <Building2 size={16} /> },
                      { label: 'Room', value: room?.room_number || 'Not assigned', icon: <Home size={16} /> },
                      { label: 'Bed', value: bed?.label || 'Not assigned', icon: <BedDouble size={16} /> },
                      { label: 'Floor', value: (details.floor as { name?: string } | null)?.name || 'Not assigned', icon: <Layers3 size={16} /> },
                      { label: 'Sharing type', value: (details.sharing as { name?: string } | null)?.name || 'Not assigned', icon: <Layers3 size={16} /> },
                      { label: 'Stay type', value: enumLabel(stay.stay_type), icon: <CalendarDays size={16} /> },
                      { label: 'Joining date', value: detailDate(stay.joining_date), icon: <CalendarDays size={16} /> },
                      { label: 'Planned checkout', value: detailDate(stay.planned_checkout), icon: <CalendarDays size={16} /> },
                      { label: 'Actual checkout', value: detailDate(stay.ended_at), icon: <Clock3 size={16} /> },
                      { label: 'Status', value: enumLabel(stay.status), icon: <CheckCircle2 size={16} /> },
                      { label: 'Security deposit', value: stay.security_deposit !== undefined && stay.security_deposit !== null ? formatINR(stay.security_deposit) : 'Not available', icon: <ShieldCheck size={16} /> },
                    ]} />
                  </AnimatedSection>
                  <AnimatedSection className="rent-details-card rent-details-card-blue">
                    <h2><ReceiptText size={18} />Billing Agreement</h2>
                    {agreement ? (
                      <DetailRows items={[
                        { label: 'Billing model', value: enumLabel(agreement.billing_model), icon: <ReceiptText size={16} /> },
                        { label: 'Billing start date', value: detailDate(agreement.billing_start_date), icon: <CalendarDays size={16} /> },
                        { label: 'Effective date', value: detailDate(agreement.effective_date), icon: <CalendarDays size={16} /> },
                        { label: 'Anchor day', value: dailyBilling ? 'Not applicable' : agreement.anchor_day ?? 'Not available', icon: <CalendarDays size={16} /> },
                        { label: 'Grace days', value: agreement.grace_days ?? 'Not available', icon: <Clock3 size={16} /> },
                        { label: 'Proration method', value: dailyBilling ? 'Not applicable' : enumLabel(agreement.proration_method), icon: <Layers3 size={16} /> },
                        { label: 'Daily deadline policy', value: dailyBilling ? enumLabel(agreement.deadline_policy) : 'Not applicable', icon: <Clock3 size={16} /> },
                        { label: 'Custom deadline', value: dailyBilling && agreement.deadline_policy === 'CUSTOM_DATE' ? detailDate(agreement.deadline_date) : 'Not applicable', icon: <CalendarDays size={16} /> },
                        { label: 'Partial payments', value: details.partial_payments_enabled ? 'Enabled' : 'Disabled', icon: <CreditCard size={16} /> },
                        { label: 'Agreement status', value: enumLabel(agreement.status), icon: <CheckCircle2 size={16} /> },
                      ]} />
                    ) : <p className="rent-details-muted">Billing agreement is not configured.</p>}
                  </AnimatedSection>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
      {billingStart && <BillingCommencementDialog
        propertyId={propertyId}
        card={billingStart}
        periodStart={billingPeriodRange.start}
        periodEnd={billingPeriodRange.end}
        onClose={() => setBillingStart(null)}
        onReady={(latest) => {
          setBillingStart(null);
          setDetails((current) => current ? { ...current, card: latest } : current);
          setRefresh((value) => value + 1);
          onFinancialChange?.();
          if (latest.unpaid_invoice_ids.length && latest.total_outstanding > 0) setCollect(latest);
          else {
            const nextDate = latest.next_billing_date || latest.effective_date || latest.billing_start_date;
            setNotice(nextDate
              ? `Billing is set up. No invoice is collectible yet; the next eligible billing date is ${nextDate}.`
              : 'Billing is set up. There is no collectible invoice for this tenant yet.');
          }
        }}
      />}
      {collect && <CollectDialog card={collect} propertyName={property.property_name || ''} onClose={() => setCollect(null)} onSuccess={(paymentId, receiptNumber, amount, remainingBalance) => {
        setCollect(null);
        setSuccess({ paymentId, receiptNumber, amount, remainingBalance });
        setRefresh((value) => value + 1);
        onFinancialChange?.();
      }} />}
      <OwnerTenantActionSheet
        preview={rentalAction}
        onClose={() => setRentalAction(null)}
        onSuccess={(message) => {
          setNotice(message);
          setRefresh((value) => value + 1);
          onFinancialChange?.();
        }}
      />
      {paymentDetails && <PaymentDetailsDialog
        payment={paymentDetails.payment}
        paymentId={paymentDetails.paymentId}
        initialView={paymentDetails.view}
        focusHistory={paymentDetails.focusHistory}
        onClose={() => setPaymentDetails(null)}
      />}
      {paymentToCorrect && <PaymentCorrectionDialog
        payment={paymentToCorrect}
        onClose={() => setPaymentToCorrect(null)}
        onProofCleanupNotice={setNotice}
        onSaved={(result) => {
          setPaymentToCorrect(null);
          setNotice(`Payment corrected. New receipt ${result.receiptNumber}; balance on affected invoices ${formatINR(Number(result.updatedAffectedInvoiceOutstanding))}.`);
          setRefresh((value) => value + 1);
          onFinancialChange?.();
        }}
      />}
      {success && (
        <div className="fixed inset-0 z-[110] grid place-items-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-center">
            <ShieldCheck className="mx-auto text-[#059669]" size={56} />
            <h2 className="mt-3 text-xl font-bold">Payment Recorded Successfully</h2>
            <p className="mt-2">{formatINR(success.amount)}</p>
            <p className="text-sm text-[#64748B]">Receipt {success.receiptNumber}</p>
            <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm">Remaining balance <b>{formatINR(success.remainingBalance)}</b></p>
            <button onClick={() => {
              setPaymentDetails({ paymentId: success.paymentId, view: 'receipt' });
              setSuccess(null);
            }} className="mt-4 w-full rounded-xl border py-3">View Receipt</button>
            <button onClick={() => setSuccess(null)} className="mt-2 w-full rounded-xl bg-[#047857] py-3 text-white">Back to Tenant Details</button>
          </div>
        </div>
      )}
    </>
  );
}

const indianDate = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());
