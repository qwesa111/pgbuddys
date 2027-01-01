import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  House,
  Users,
  ChartNoAxesColumnIncreasing,
  Sun,
  Moon,
  ArrowRight,
  BedDouble,
  Building2,
  CalendarDays,
  ChevronRight,
  Coffee,
  Edit3,
  LayoutGrid,
  MapPin,
  QrCode,
  Utensils,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { ModalSheet } from '../../components/ui/Primitives';
import { CurrentRentDisplay } from '../../components/ui/CurrentRentDisplay';
import { TenantAvatar } from '../../features/rent/TenantAvatar';
import {
  getExpenseSummary,
  istToday,
} from '../../features/expenses/expenseApi';
import {
  getPublicProperty,
} from '../../features/properties/propertyApi';
import {
  onboardingRead,
  type OnboardingDetail,
  type OnboardingRow,
  type Page as OnboardingPage,
} from '../../features/onboarding/onboardingApi';
import {
  tenantDashboardApi,
  type Bill,
  type FoodResult,
} from '../../features/tenant-dashboard/tenantDashboardApi';
import { indiaClock, resolveMeal } from '../../features/tenant-dashboard/foodModel';
import { usePGFinder } from '../../context/PGFinderContext';
import { getTenantServiceRegistry } from '../../data/serviceRegistry';
import { tenantServices } from '../../data/tenantServices';
import { formatPaiseToINR } from '../../utils/formatters';
import { useTenantLanguage } from '../../utils/tenantI18n';
import { HomeEntranceContext, HomeSection, HomeText } from './tenantHomeMotion';
import { TenantHomeHeaderTop } from './TenantHomeHeaderTop';
import './tenantHome.css';

interface LiveQueryState<T> {
  key: string | null;
  data: T | null;
  loading: boolean;
  error: string;
}

function useLiveQuery<T>(key: string | null, query: () => Promise<T>) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<LiveQueryState<T>>({
    key: null,
    data: null,
    loading: false,
    error: '',
  });

  useEffect(() => {
    if (!key) {
      setState({ key: null, data: null, loading: false, error: '' });
      return;
    }

    let active = true;
    setState((current) => current.key === key
      ? { ...current, loading: true, error: '' }
      : { key, data: null, loading: true, error: '' });

    void query()
      .then((data) => {
        if (active) setState({ key, data, loading: false, error: '' });
      })
      .catch((failure: unknown) => {
        if (active) {
          setState({
            key,
            data: null,
            loading: false,
            error: failure instanceof Error ? failure.message : 'The requested information could not be loaded.',
          });
        }
      });

    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') setRevision((value) => value + 1);
    };
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    window.addEventListener('tenant-allocation-updated', refreshWhenVisible);

    return () => {
      active = false;
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      window.removeEventListener('tenant-allocation-updated', refreshWhenVisible);
    };
  }, [key, query, revision]);

  const matchesKey = Boolean(key) && state.key === key;
  return {
    data: matchesKey ? state.data : null,
    loading: Boolean(key) && (!matchesKey || state.loading),
    error: matchesKey ? state.error : '',
    refresh: () => setRevision((value) => value + 1),
  };
}

function formatRupees(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
}

function formatDateOnly(value: string | null | undefined): string {
  if (!value) return 'Date unavailable';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

function formatMealTime(value: string): string {
  const [hour, minute] = value.split(':');
  const hours = Number(hour);
  return `${hours % 12 || 12}:${minute} ${hours >= 12 ? 'PM' : 'AM'}`;
}

function formatBillingStatus(bill: Bill | undefined): string {
  if (!bill) return 'Due date unavailable';
  const dueDate = formatDateOnly(bill.original_due_date);
  const deadline = formatDateOnly(bill.final_payment_deadline);
  const status = bill.deadline_state;

  if (status === 'OVERDUE') return `Overdue · final deadline ${deadline}`;
  if (status === 'DUE_TODAY') return 'Due today';
  if (status === 'DEADLINE_TODAY') return 'Final payment deadline today';
  if (status === 'DUE_SOON') return `Due soon · ${dueDate}`;
  if (status === 'WITHIN_GRACE_PERIOD') return `Grace period until ${deadline}`;
  return `Due ${dueDate}`;
}

function readSavedActions(key: string): string[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(key) || '[]');
    return Array.isArray(saved) ? saved.filter((value): value is string => typeof value === 'string') : [];
  } catch {
    return [];
  }
}

function InlineError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="tenant-home-error" role="alert">
      <p>{message}</p>
      <button type="button" onClick={onRetry}>Retry</button>
    </div>
  );
}

function LoadingCard({ label }: { label: string }) {
  return (
    <div className="tenant-home-loading" role="status" aria-label={label}>
      <span />
      <span />
      <span />
    </div>
  );
}

export function TenantHomePage() {
  const context = usePGFinder();
  const [enteredAt] = useState(() => performance.now());
  const [failedPropertyPhoto, setFailedPropertyPhoto] = useState('');
  const { t } = useTenantLanguage();
  const { user, profile, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [customize, setCustomize] = useState(params.get('customize') === '1');
  const [failedProfilePhoto, setFailedProfilePhoto] = useState('');
  const [selectedActions, setSelectedActions] = useState<string[]>([]);
  const [preferenceError, setPreferenceError] = useState('');

  useEffect(() => {
    const refreshVisibleProfile = () => {
      if (document.visibilityState === 'visible') void refreshProfile();
    };
    void refreshProfile();
    window.addEventListener('focus', refreshVisibleProfile);
    document.addEventListener('visibilitychange', refreshVisibleProfile);
    window.addEventListener('tenant-allocation-updated', refreshVisibleProfile);
    return () => {
      window.removeEventListener('focus', refreshVisibleProfile);
      document.removeEventListener('visibilitychange', refreshVisibleProfile);
      window.removeEventListener('tenant-allocation-updated', refreshVisibleProfile);
    };
  }, [refreshProfile]);

  const preferenceKey = `pgfinder-mobile-tenant-${user?.id || 'guest'}`;
  useEffect(() => {
    setSelectedActions(readSavedActions(preferenceKey));
    setPreferenceError('');
  }, [preferenceKey]);

  const currentStayQuery = useCallback(() => tenantDashboardApi.current(), []);
  const currentStayResource = useLiveQuery(user?.id || null, currentStayQuery);
  const stay = currentStayResource.data;
  const today = istToday();

  const expenseQuery = useCallback(() => {
    if (!user?.id) throw new Error('Sign in to load your expenses.');
    const monthStart = `${today.slice(0, 7)}-01`;
    return getExpenseSummary('TENANT_PERSONAL', null, monthStart, today);
  }, [today, user?.id]);
  const expenseResource = useLiveQuery(user?.id ? `expenses:${user.id}:${today.slice(0, 7)}` : null, expenseQuery);

  const stayId = stay?.id || null;
  const rentQuery = useCallback(async () => {
    if (!stayId) throw new Error('An active stay is required to load rent.');
    const [summary, bills] = await Promise.all([
      tenantDashboardApi.summary(stayId),
      tenantDashboardApi.bills(stayId),
    ]);
    return { summary, bills };
  }, [stayId]);
  const rentResource = useLiveQuery(stayId, rentQuery);

  const foodQuery = useCallback(() => tenantDashboardApi.food(), []);
  const foodResource = useLiveQuery(stayId, foodQuery);

  const propertyId = stay?.property_id || null;
  const propertyQuery = useCallback(() => {
    if (!propertyId) throw new Error('An active stay is required to load PG details.');
    return getPublicProperty(propertyId);
  }, [propertyId]);
  const propertyResource = useLiveQuery(propertyId, propertyQuery);

  const requestQuery = useCallback(() => onboardingRead<OnboardingPage<OnboardingRow>>(
    'tenant_onboarding_list_v1',
    { p_mode: 'REQUESTS', p_filters: { status: '' }, p_offset: 0, p_limit: 20 },
  ), []);
  const requestKey = user?.id && !currentStayResource.loading && !currentStayResource.error && !stay
    ? `requests:${user.id}`
    : null;
  const requestResource = useLiveQuery(requestKey, requestQuery);
  const latestRequest = useMemo(
    () => requestResource.data?.items.slice().sort((first, second) => second.createdAt.localeCompare(first.createdAt))[0] || null,
    [requestResource.data],
  );

  const onboardingId = stay?.onboarding_id || latestRequest?.id || null;
  const onboardingQuery = useCallback(() => {
    if (!onboardingId) throw new Error('A joining request is required to load its verified profile photo.');
    return onboardingRead<OnboardingDetail>('tenant_onboarding_detail_v1', { p_id: onboardingId });
  }, [onboardingId]);
  const onboardingResource = useLiveQuery(onboardingId, onboardingQuery);

  const registeredServices = useMemo(() => getTenantServiceRegistry({ savedPgs: context.savedPropertyIds.length }), [context.savedPropertyIds.length]);
  const activeOnlyIds = useMemo(
    () => new Set<string>(tenantServices.filter((service) => service.requiresStay).map((service) => service.id)),
    [],
  );
  const defaultActionIds = useMemo(() => stay
    ? ['pay-rent', 'expense-tracker', 'roommate-splits', 'raise-complaint', 'notices', 'parcels', 'startup-events']
    : ['find-pg', 'expense-tracker', 'saved-pgs', 'scan-qr', 'joining-requests', 'startup-events', 'refer-save'], [stay]);
  const availableServiceIds = useMemo(
    () => new Set<string>(registeredServices.map((service) => service.id)),
    [registeredServices],
  );
  const noActiveStay = !currentStayResource.loading && !currentStayResource.error && !stay;
  const quickActionIds = useMemo(() => [...new Set([...selectedActions, ...defaultActionIds])]
    .filter((id) => availableServiceIds.has(id) && (!noActiveStay || !activeOnlyIds.has(id)))
    .slice(0, 7), [activeOnlyIds, availableServiceIds, defaultActionIds, noActiveStay, selectedActions]);

  const displayName = profile?.full_name?.trim()
    || (typeof user?.user_metadata?.full_name === 'string' ? user.user_metadata.full_name.trim() : '')
    || 'Tenant';
  const verifiedPhotoId = onboardingResource.data?.status === 'APPROVED'
    ? onboardingResource.data.media.find(
      (item) => item.category === 'PHOTO' && item.status === 'VERIFIED',
    )?.id || null
    : null;
  const profilePhotoId = profile?.avatar_media_id || verifiedPhotoId;
  const profilePhotoUrl = profile?.avatar_url?.startsWith('https://') ? profile.avatar_url : '';
  const currentTerms = onboardingResource.data?.stay?.terms;
  const property = propertyResource.data;
  const propertyPhoto = property?.photos.find((photo) => photo.mediaUrl && photo.isCover)?.mediaUrl
    || property?.photos.find((photo) => photo.mediaUrl)?.mediaUrl
    || '';
  const city = [
    stay?.locality,
    stay?.city,
    property?.location.locality,
    property?.location.city,
  ]
    .filter((value): value is string => Boolean(value))
    .filter((value, index, values) => values.indexOf(value) === index)
    .join(', ');
  const rentData = rentResource.data;
  const outstandingBill = rentData?.bills.items
    .filter((bill) => bill.lifecycle_status === 'ISSUED' && bill.balance > 0)
    .sort((first, second) => first.original_due_date.localeCompare(second.original_due_date))[0];
  const foodData: FoodResult | null = foodResource.data;
  const now = foodData?.server_time ? new Date(foodData.server_time) : new Date();
  const clock = indiaClock(Number.isNaN(now.getTime()) ? new Date() : now);
  const meals = foodData?.food
    ? [
        { id: 'BREAKFAST', label: 'Breakfast', Icon: Sun },
        { id: 'LUNCH', label: 'Lunch', Icon: Utensils },
        { id: 'SNACKS', label: 'Evening snacks', Icon: Coffee },
        { id: 'DINNER', label: 'Dinner', Icon: Moon },
      ].map((meal) => ({
        ...meal,
        entry: resolveMeal(foodData.menu, foodData.food?.menu_configuration_mode || '', clock.weekday, meal.id),
      }))
    : [];
  const publishedMeals = meals.filter((meal) => meal.entry?.is_available);
  const menuEntriesToday = meals.filter((meal) => meal.entry);
  const saveActions = (next: string[]) => {
    setSelectedActions(next);
    try {
      window.localStorage.setItem(preferenceKey, JSON.stringify(next));
      setPreferenceError('');
    } catch {
      setPreferenceError('Quick links changed for this session, but your preference could not be saved.');
    }
  };
  const restoreActions = () => {
    setSelectedActions([]);
    try {
      window.localStorage.removeItem(preferenceKey);
      setPreferenceError('');
    } catch {
      setPreferenceError('Default quick links were restored for this session, but your preference could not be saved.');
    }
  };

  const renderQuickAction = (id: string) => {
    const service = registeredServices.find((item) => item.id === id);
    if (!service) return null;
    const legacyService = tenantServices.find((item) => item.id === id);
    const label = legacyService ? t(legacyService.key) : service.label;
    const content = (
      <>
        <span className="tenant-home-action-icon">
          {service.icon}
        </span>
        <span className="tenant-home-action-label">{label}</span>
        {service.count ? <span className="tenant-home-action-count">{service.count}</span> : null}
      </>
    );
    if (service.action === 'qr') {
      return (
        <button key={id} type="button" className="tenant-home-action" onClick={() => navigate('/tenant/join')}>
          {content}
        </button>
      );
    }
    if (!service.to) return null;
    return (
      <Link key={id} to={service.to} className="tenant-home-action">
        {content}
      </Link>
    );
  };

  const renderFoodContent = () => {
    if (foodResource.loading) return <LoadingCard label="Loading today's food menu" />;
    if (foodResource.error) {
      return <InlineError message={foodResource.error} onRetry={foodResource.refresh} />;
    }
    if (!foodData?.food) {
      return <p className="tenant-home-muted">Food settings have not been configured for this PG.</p>;
    }
    if (!foodData.food.food_available) {
      return <p className="tenant-home-muted">Food is currently unavailable at this PG.</p>;
    }
    if (foodData.food.menu_configuration_mode === 'NOT_CONFIGURED' || !menuEntriesToday.length) {
      return <p className="tenant-home-muted">Today's menu has not been published.</p>;
    }
    if (!publishedMeals.length) {
      return <p className="tenant-home-muted">No meals are scheduled for today.</p>;
    }
    return (
      <div className="tenant-home-meals">
        {publishedMeals.map(({ id, label, Icon, entry }) => (
          <div className="tenant-home-meal" key={id}>
            <Icon size={18} aria-hidden="true" />
            <div>
              <strong>{label}</strong>
              <span>
                {entry?.start_time && entry.end_time
                  ? `${formatMealTime(entry.start_time)} – ${formatMealTime(entry.end_time)}`
                  : 'Timing not available'}
              </span>
            </div>
            <div className="tenant-home-meal-items">
              {entry?.dishes.length ? <p>{entry.dishes.join(', ')}</p> : null}
              {entry?.description ? <p>{entry.description}</p> : null}
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <HomeEntranceContext.Provider value={enteredAt}>
    <div className="tenant-home-page">
      <header className="tenant-home-header">
        <TenantHomeHeaderTop />
        <div className="tenant-home-profile-row">
          {profilePhotoId
            ? <TenantAvatar mediaId={profilePhotoId} name={displayName} size={48} />
            : profilePhotoUrl && failedProfilePhoto !== profilePhotoUrl
              ? <span className="tenant-home-profile-photo"><img src={profilePhotoUrl} alt="" onError={() => setFailedProfilePhoto(profilePhotoUrl)} /></span>
              : <TenantAvatar mediaId={null} name={displayName} size={48} />}
          <div className="tenant-home-profile-copy">
            <strong><HomeText>{`Hi, ${displayName}`}</HomeText></strong>
            {stay?.property_name ? <span><HomeText>{stay.property_name}</HomeText></span> : null}
          </div>
          <Link to="/tenant/profile" className="tenant-home-profile-link" aria-label="Open your profile">
            <ChevronRight size={18} />
          </Link>
        </div>
      </header>

      <div className="tenant-home-content">
        <HomeSection delay={650} className="tenant-home-section tenant-home-stay-section" aria-label="Current stay">
          {currentStayResource.loading ? <LoadingCard label="Loading your current stay" /> : null}
          {currentStayResource.error
            ? <InlineError message={currentStayResource.error} onRetry={currentStayResource.refresh} />
            : null}
          {!currentStayResource.loading && !currentStayResource.error && stay
            ? (
            <div className="tenant-home-property-wrap">
              <Link to="/tenant/my-pg" className="tenant-home-property-card">
                <div className="tenant-home-property-image">
                  {propertyResource.loading
                    ? <span className="tenant-home-image-placeholder" aria-label="Loading PG photo" />
                    : propertyPhoto && failedPropertyPhoto !== propertyPhoto
                      ? <img src={propertyPhoto} alt={`${stay.property_name} property`} onError={() => setFailedPropertyPhoto(propertyPhoto)} />
                      : <span className="tenant-home-image-placeholder"><Building2 size={26} /></span>}
                </div>
                <div className="tenant-home-property-details">
                  <h2><HomeText>{stay.property_name}</HomeText></h2>
                  <p className="tenant-home-location">
                    <MapPin size={14} />
                    {city || 'Location unavailable'}
                  </p>
                </div>
                <ChevronRight className="tenant-home-property-chevron" size={20} />
              </Link>
              <div className="tenant-home-stay-summary">
                <div><BedDouble /><span>My Room</span><strong>{stay.room_number || 'Unavailable'}</strong></div>
                <div><Users /><span>Sharing</span><strong>{currentTerms?.sharingName || 'Unavailable'}</strong></div>
                <div><CalendarDays /><span>Joined On</span><strong>{formatDateOnly(stay.joining_date)}</strong></div>
              </div>
              {propertyResource.error
                ? <InlineError message={`Property details: ${propertyResource.error}`} onRetry={propertyResource.refresh} />
                : null}
              {onboardingResource.error
                ? <InlineError message={`Joining details: ${onboardingResource.error}`} onRetry={onboardingResource.refresh} />
                : null}
            </div>
            )
            : null}
        </HomeSection>

        <HomeSection delay={900} className="tenant-home-section" aria-label="Financial overview">
          <div className={`tenant-home-finance-grid${stay?.stay_type === 'DAILY' ? ' has-daily-rent' : ''}`}>
            <article className="tenant-home-finance-card tenant-home-expense-card">
              <div className="tenant-home-finance-title">
                <span className="tenant-home-finance-icon"><ChartNoAxesColumnIncreasing size={22} /></span>
                <span>Expenses This Month</span>
              </div>
              {expenseResource.loading
                ? <LoadingCard label="Loading monthly expenses" />
                : expenseResource.error
                  ? (
                    <div className="tenant-home-finance-error">
                      <strong>—</strong>
                      <InlineError message={expenseResource.error} onRetry={expenseResource.refresh} />
                    </div>
                  )
                  : expenseResource.data
                    ? (
                      <>
                        <strong className="tenant-home-finance-amount">
                          {formatPaiseToINR(expenseResource.data.totalExpensePaise)}
                        </strong>
                        <span className="tenant-home-finance-caption">
                          {expenseResource.data.transactionCount === 0
                            ? 'No expenses recorded this month'
                            : `${expenseResource.data.transactionCount} ${expenseResource.data.transactionCount === 1 ? 'transaction' : 'transactions'}`}
                        </span>
                      </>
                    )
                    : null}
              <Link to="/tenant/expenses" className="tenant-home-card-link" aria-label="View expenses">
                <ChevronRight size={20} />
              </Link>
            </article>

            {stay
              ? (
                <article className="tenant-home-finance-card tenant-home-rent-card">
                  <div className="tenant-home-finance-title">
                    <span className="tenant-home-finance-icon"><Wallet size={18} /></span>
                    <span>{outstandingBill
                      ? stay.stay_type === 'DAILY'
                        ? `${formatDateOnly(outstandingBill.period_start)} – ${formatDateOnly(outstandingBill.period_end)}`
                        : `${new Date(`${outstandingBill.period_start}T12:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })} Rent`
                      : 'Current Rent'}</span>
                  </div>
                  <div className="tenant-home-current-rent">
                    <span>Current agreed rent</span>
                    <CurrentRentDisplay baseRent={stay.base_rent} agreedRent={stay.agreed_rent} stayType={stay.stay_type} />
                  </div>
                  {rentResource.loading
                    ? <LoadingCard label="Loading rent balance" />
                    : rentResource.error
                      ? (
                        <div className="tenant-home-finance-error">
                          <strong>—</strong>
                          <InlineError message={rentResource.error} onRetry={rentResource.refresh} />
                        </div>
                      )
                      : rentData
                        ? (
                          <>
                            <div className="tenant-home-outstanding">
                              <span>Outstanding balance</span>
                              <strong className="tenant-home-outstanding-amount">
                              {formatRupees(rentData.summary.outstanding)}
                              </strong>
                            </div>
                            <span className="tenant-home-finance-caption">
                              {!rentData.summary.billing_initialized
                                ? 'Billing not started'
                                : rentData.summary.invoice_count === 0
                                  ? 'No rent bills have been issued'
                                  : rentData.summary.outstanding <= 0
                                    ? 'Paid'
                                    : outstandingBill?.payment_state === 'PARTIAL'
                                      ? `Partially paid · ${formatBillingStatus(outstandingBill)}`
                                      : formatBillingStatus(outstandingBill)}
                            </span>
                          </>
                        )
                        : null}
                  <Link to="/tenant/rent" className="tenant-home-card-link">
                    {rentData && rentData.summary.outstanding > 0 ? 'Pay Rent' : 'View Rent'}
                    <ChevronRight size={16} />
                  </Link>
                </article>
              )
              : noActiveStay ? (
                <article className="tenant-home-finance-card tenant-home-discovery-card">
                  <strong className="tenant-home-discovery-copy">You are not staying in any PG.</strong>
                  <Link to="/tenant/explore" className="tenant-home-card-link">Explore PGs <ArrowRight size={16} /></Link>
                </article>
              ) : currentStayResource.loading ? <LoadingCard label="Loading stay overview" /> : null}
          </div>
        </HomeSection>

        {!currentStayResource.loading && !currentStayResource.error ? (
        <HomeSection delay={1200} className="tenant-home-section" aria-labelledby="tenant-home-actions-heading">
          <div className="tenant-home-section-heading">
            <div>
              <h2 id="tenant-home-actions-heading"><HomeText>{t('quickLinks')}</HomeText></h2>
            </div>
            <button type="button" className="tenant-home-edit-button" onClick={() => setCustomize(true)}>
              Edit <Edit3 size={15} />
            </button>
          </div>
          <div className="tenant-home-actions-grid">
            {quickActionIds.map(renderQuickAction)}
            <Link to="/tenant/more" className="tenant-home-action tenant-home-more-action">
              <span className="tenant-home-action-icon"><LayoutGrid size={21} /></span>
              <span className="tenant-home-action-label">{t('more')}</span>
            </Link>
          </div>
        </HomeSection>
        ) : currentStayResource.loading ? <LoadingCard label="Loading quick links" /> : null}
        {stay ? (
          <HomeSection delay={1400} className="tenant-home-section tenant-home-food-card" aria-labelledby="tenant-home-food-heading">
            <div className="tenant-home-food-heading">
              <span className="tenant-home-food-icon"><Utensils size={19} /></span>
              <h2 id="tenant-home-food-heading"><HomeText>Today's Food</HomeText></h2>
              <Link to="/tenant/food-menu" className="tenant-home-subtle-link">View Menu <ArrowRight size={16} /></Link>
            </div>
            {renderFoodContent()}
          </HomeSection>
        ) : null}
        {noActiveStay && (latestRequest || requestResource.loading || requestResource.error) ? (
          <HomeSection delay={1400} className="tenant-home-no-stay" aria-label="Joining request status">
            <div className="tenant-home-no-stay-icon"><QrCode size={22} /></div>
            <div className="tenant-home-no-stay-copy">
              <h2>Joining request</h2>
              {requestResource.loading ? <LoadingCard label="Loading joining requests" /> : null}
              {latestRequest ? <><p>{latestRequest.status.replace(/_/g, ' ')}</p><Link to="/tenant/requests" className="tenant-home-subtle-link">View request <ChevronRight size={16} /></Link></> : null}
              {requestResource.error ? <InlineError message={requestResource.error} onRetry={requestResource.refresh} /> : null}
            </div>
          </HomeSection>
        ) : null}
      </div>

      <ModalSheet
        open={customize}
        onClose={() => setCustomize(false)}
        title="Customize Quick Links"
        subtitle="Choose up to 7 shortcuts. More always remains available."
      >
        <div className="tenant-home-preferences">
          {registeredServices.filter((service) => service.customizable && (!noActiveStay || !activeOnlyIds.has(service.id))).map((service) => (
            <label key={service.id}>
              <input
                type="checkbox"
                checked={selectedActions.includes(service.id)}
                disabled={!selectedActions.includes(service.id) && selectedActions.length >= 7}
                onChange={(event) => {
                  const next = event.target.checked
                    ? [...selectedActions, service.id]
                    : selectedActions.filter((id) => id !== service.id);
                  saveActions(next);
                }}
              />
              <span>{service.label}</span>
            </label>
          ))}
        </div>
        {preferenceError ? <p className="tenant-home-preference-error" role="alert">{preferenceError}</p> : null}
        <button type="button" className="tenant-primary mt-4" onClick={restoreActions}>Restore approved defaults</button>
      </ModalSheet>
    </div>
    </HomeEntranceContext.Provider>
  );
}
