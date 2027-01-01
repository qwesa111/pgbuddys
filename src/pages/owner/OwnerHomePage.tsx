import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { BedDouble, Building2, ChevronRight, Coins, LayoutGrid, Plus, Settings2, Users, Wallet } from 'lucide-react';
import { usePGFinder } from '../../context/PGFinderContext';
import { inventorySummary, type InventorySummary } from '../../features/properties/inventoryApi';
import { getPrivatePhotoUrls, listOwnerProperties, type PropertyRecord } from '../../features/properties/propertyApi';
import { formatINR, formatPaiseToINR } from '../../utils/formatters';
import { getExpenseSummary, istToday } from '../../features/expenses/expenseApi';
import type { ExpenseSummary } from '../../features/expenses/expenseApi';
import { rentSummaryV2, type RentSummaryV2 } from '../../features/rent/rentApi';
import { HomeEntranceContext, HomeSection, HomeText } from '../tenant/tenantHomeMotion';
import '../tenant/tenantHome.css';
import { AnimatedProgressBar, Skeleton } from '../../components/ui/AnimationAndSkeleton';
import { LoadState, PropertyPicker, QuickLinks, scopedRoute, type PropertyPickerInfo } from './OwnerDashboardShared';
import { readSelection } from './dashboardPreferences';
import { useOwnerDashboard } from './useOwnerDashboard';
import { getOwnerIdentity } from '../../features/onboarding/ownerIdentityApi';
import { ModalSheet } from '../../components/ui/Primitives';

type PropertyInfoState = PropertyPickerInfo & { loading: boolean };

export const OwnerDashboardPage: React.FC = () => {
  const data = useOwnerDashboard();
  const context = usePGFinder();
  const location = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [enteredAt] = useState(() => performance.now());
  const [ids, setIds] = useState<string[]>([]);
  const [summary, setSummary] = useState<InventorySummary | null>(null);
  const [inventoryError, setInventoryError] = useState('');
  const [inventoryErrorPropertyId, setInventoryErrorPropertyId] = useState('');
  const [retry, setRetry] = useState(0);
  const [summaryPropertyId, setSummaryPropertyId] = useState('');
  const [saved, setSaved] = useState(Boolean(location.state?.dashboardSaved));
  const [rentSummary, setRentSummary] = useState<RentSummaryV2 | null>(null);
  const [rentSummaryPropertyId, setRentSummaryPropertyId] = useState('');
  const [rentSummaryError, setRentSummaryError] = useState('');
  const [rentErrorPropertyId, setRentErrorPropertyId] = useState('');
  const [rentRetry, setRentRetry] = useState(0);
  const [expenseSummary, setExpenseSummary] = useState<ExpenseSummary | null>(null);
  const [expenseSummaryPropertyId, setExpenseSummaryPropertyId] = useState('');
  const [expenseSummaryError, setExpenseSummaryError] = useState('');
  const [expenseErrorPropertyId, setExpenseErrorPropertyId] = useState('');
  const [expenseRetry, setExpenseRetry] = useState(0);
  const [propertyInfo, setPropertyInfo] = useState<PropertyInfoState | null>(null);
  const [propertyInfoRetry, setPropertyInfoRetry] = useState(0);
  const propertyId = data.selected?.id;
  const [identityPopup, setIdentityPopup] = useState(false);
  const identityPopupChecked = useRef(false);

  useEffect(() => {
    if (identityPopupChecked.current || data.loading || data.demo || !data.ownerId) return;
    identityPopupChecked.current = true;
    void getOwnerIdentity().then((identity) => {
      if (identity.effectiveApprovedVerification?.status !== 'APPROVED') setIdentityPopup(true);
    }).catch(() => undefined);
  }, [data.demo, data.loading, data.ownerId]);

  const continueIdentity = () => {
    setIdentityPopup(false);
    navigate('/owner/profile');
  };

  useEffect(() => {
    const refresh = () => {
      setRetry((value) => value + 1);
      setRentRetry((value) => value + 1);
    };
    window.addEventListener('tenant-allocation-updated', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('tenant-allocation-updated', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  useEffect(() => {
    if (params.get('customize') === '1') navigate('/owner/customize-dashboard', { replace: true });
  }, [params, navigate]);

  useEffect(() => {
    const update = () => setIds(readSelection(data.ownerId, !!propertyId));
    update();
    window.addEventListener('storage', update);
    window.addEventListener('owner-dashboard-preferences', update);
    return () => {
      window.removeEventListener('storage', update);
      window.removeEventListener('owner-dashboard-preferences', update);
    };
  }, [data.ownerId, propertyId]);

  useEffect(() => {
    if (!saved) return;
    navigate(location.pathname, { replace: true, state: null });
    const timer = window.setTimeout(() => setSaved(false), 6000);
    return () => window.clearTimeout(timer);
  }, [saved, navigate, location.pathname]);

  useEffect(() => {
    let active = true;
    setSummary(null);
    setSummaryPropertyId('');
    setInventoryError('');
    setInventoryErrorPropertyId('');
    if (!propertyId || data.demo) return;
    void inventorySummary(propertyId)
      .then((value) => {
        if (active) {
          setSummary(value);
          setSummaryPropertyId(propertyId);
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setInventoryError(reason instanceof Error ? reason.message : 'Inventory could not be loaded.');
          setInventoryErrorPropertyId(propertyId);
        }
      });
    return () => { active = false; };
  }, [propertyId, data.demo, retry]);

  useEffect(() => {
    if (!propertyId || data.demo) {
      setRentSummary(null);
      setRentSummaryPropertyId('');
      setRentSummaryError('');
      setRentErrorPropertyId('');
      return;
    }

    let active = true;
    setRentSummaryPropertyId('');
    setRentSummaryError('');
    setRentErrorPropertyId('');
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const periodStart = `${month}-01`;
    const periodEnd = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 1)).toISOString().slice(0, 10);
    void rentSummaryV2(propertyId, periodStart, periodEnd, false)
      .then((value) => {
        if (active) {
          setRentSummary(value);
          setRentSummaryPropertyId(propertyId);
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setRentSummaryError(reason instanceof Error ? reason.message : 'Rent summary could not be loaded.');
          setRentErrorPropertyId(propertyId);
        }
      });
    return () => { active = false; };
  }, [propertyId, data.demo, rentRetry]);

  useEffect(() => {
    if (!propertyId || data.demo) {
      setExpenseSummary(null);
      setExpenseSummaryPropertyId('');
      setExpenseSummaryError('');
      setExpenseErrorPropertyId('');
      return;
    }

    let active = true;
    setExpenseSummaryPropertyId('');
    setExpenseSummaryError('');
    setExpenseErrorPropertyId('');
    const today = istToday();
    const monthStart = `${today.slice(0, 7)}-01`;
    void getExpenseSummary('OWNER_BUSINESS', propertyId, monthStart, today)
      .then((value) => {
        if (active) {
          setExpenseSummary(value);
          setExpenseSummaryPropertyId(propertyId);
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setExpenseSummaryError(reason instanceof Error ? reason.message : 'Expense summary could not be loaded.');
          setExpenseErrorPropertyId(propertyId);
        }
      });
    return () => { active = false; };
  }, [propertyId, data.demo, expenseRetry]);

  useEffect(() => {
    if (!propertyId) {
      setPropertyInfo(null);
      return;
    }

    let active = true;
    setPropertyInfo({ propertyId, city: null, locality: null, loading: true });

    const loadPropertyInfo = async () => {
      if (data.demo) {
        const property = context.properties.find((item) => item.id === propertyId);
        if (!property) throw new Error('The selected property details could not be found.');
        const coverPhoto = property.images.find((image) => image.isCover) || property.images[0];
        if (active) {
          setPropertyInfo({
            propertyId,
            city: property.city || null,
            locality: property.locality || null,
            photoUrl: coverPhoto?.url,
            loading: false,
          });
        }
        return;
      }

      const result = await listOwnerProperties(1, 0, propertyId);
      const property: PropertyRecord | undefined = result.items.find((item) => item.id === propertyId);
      if (!property) throw new Error('Property details could not be loaded for the selected property.');

      const coverPhoto = property.photos.find((photo) => photo.isCover && photo.uploadStatus === 'VERIFIED')
        || property.photos.find((photo) => photo.uploadStatus === 'VERIFIED');
      const resolvedPhoto = coverPhoto?.mediaUrl
        ? undefined
        : coverPhoto
          ? (await getPrivatePhotoUrls([coverPhoto.id]))[coverPhoto.id]
          : undefined;
      if (active) {
        setPropertyInfo({
          propertyId,
          city: property.location?.city || null,
          locality: property.location?.locality || null,
          photoUrl: coverPhoto?.mediaUrl || resolvedPhoto?.url,
          loading: false,
          error: resolvedPhoto?.error,
          onRetry: () => setPropertyInfoRetry((value) => value + 1),
        });
      }
    };

    void loadPropertyInfo().catch((reason: unknown) => {
      if (active) {
        setPropertyInfo({
          propertyId,
          city: null,
          locality: null,
          loading: false,
          error: reason instanceof Error ? reason.message : 'Property details could not be loaded.',
          onRetry: () => setPropertyInfoRetry((value) => value + 1),
        });
      }
    });
    return () => { active = false; };
  }, [propertyId, data.demo, context.properties, propertyInfoRetry]);

  const inventory = summaryPropertyId === propertyId ? summary : null;
  const currentRentSummary = rentSummaryPropertyId === propertyId ? rentSummary : null;
  const currentRentError = rentErrorPropertyId === propertyId ? rentSummaryError : '';
  const currentExpenseSummary = expenseSummaryPropertyId === propertyId ? expenseSummary : null;
  const currentExpenseError = expenseErrorPropertyId === propertyId ? expenseSummaryError : '';
  const currentInventoryError = inventoryErrorPropertyId === propertyId ? inventoryError : '';
  const currentPropertyInfo = propertyInfo?.propertyId === propertyId ? propertyInfo : null;

  return (
    <HomeEntranceContext.Provider value={enteredAt}>
      <ModalSheet open={identityPopup} onClose={() => setIdentityPopup(false)} title="Complete Your Profile"
        subtitle="Complete your identity verification to start adding and managing your PG properties on PGBuddy."
        maxWidth="max-w-md">
        <div className="space-y-4 text-sm">
          <ul className="space-y-2">
            <li>• Complete personal information</li>
            <li>• Upload your photograph</li>
            <li>• Upload government ID</li>
            <li>• Get verified by our team</li>
          </ul>
          <div className="flex gap-2">
            <button type="button" onClick={continueIdentity} className="min-h-11 flex-1 rounded-xl bg-[#047857] px-4 font-semibold text-white">Continue</button>
            <button type="button" onClick={() => setIdentityPopup(false)} className="min-h-11 flex-1 rounded-xl border border-[#D1D5DB] px-4 font-semibold">Not Now</button>
          </div>
        </div>
      </ModalSheet>
      <div className="od-page od-home-page">
        {saved && <div role="status" className="od-toast"><strong>Dashboard updated successfully!</strong><p>Your quick links have been saved.</p></div>}
        {data.loading ? <div role="status" aria-label="Loading dashboard" className="od-dashboard-loading">
          <Skeleton className="h-[60px] w-full" />
          <div className="od-financial-grid"><Skeleton className="h-[178px] w-full" /><Skeleton className="h-[178px] w-full" /></div>
          <Skeleton className="h-[94px] w-full" />
        </div> : <LoadState data={data} />}
        {!data.loading && !data.error && <>
          {propertyId ? <>
            <HomeSection delay={450}>
              <PropertyPicker data={data} info={currentPropertyInfo} />
            </HomeSection>
            <div key={propertyId} className="od-financial-grid">
              <HomeSection delay={900} className="od-financial-reveal od-from-left">
                <Link to={scopedRoute('/owner/finance?tab=rent', propertyId)} className="od-rent-card">
                  <div className="od-card-heading">
                    <span className="od-icon"><Wallet aria-hidden="true" /></span>
                    <span><strong><HomeText>Rent Collection</HomeText></strong><small><HomeText>This Month</HomeText></small></span>
                    <ChevronRight size={14} aria-hidden="true" />
                  </div>
                  {currentRentError || data.demo ? <p role="alert" className="od-card-error">{currentRentError || 'Sign in to view live rent data.'}</p> : currentRentSummary ? <div className="od-live-values">
                    <div className="od-amount-row"><strong className="od-amount"><HomeText>{formatINR(currentRentSummary.expected_rent)}</HomeText></strong><span className="od-percentage"><HomeText>{`${currentRentSummary.collection_percentage}%`}</HomeText></span></div>
                    <AnimatedProgressBar value={currentRentSummary.collection_percentage} label="Rent collection" className="od-rent-progress" />
                    <div className="od-rent-split">
                      <div><small><HomeText>Allocated</HomeText></small><strong><HomeText>{formatINR(currentRentSummary.allocated_rent)}</HomeText></strong></div>
                      <div><small><HomeText>Pending</HomeText></small><strong><HomeText>{formatINR(currentRentSummary.total_outstanding)}</HomeText></strong></div>
                    </div>
                    {typeof currentRentSummary.current_monthly_agreed_rent === 'number'
                      && typeof currentRentSummary.current_daily_agreed_rent === 'number' && (
                      <div className="od-current-rates">
                        <small><HomeText>Current agreed rent</HomeText></small>
                        <div>
                          <span><small><HomeText>Monthly</HomeText></small><strong><HomeText>{formatINR(currentRentSummary.current_monthly_agreed_rent)}</HomeText></strong></span>
                          <span><small><HomeText>Daily</HomeText></small><strong><HomeText>{formatINR(currentRentSummary.current_daily_agreed_rent)}</HomeText></strong></span>
                        </div>
                      </div>
                    )}
                  </div> : <div role="status" aria-label="Loading rent summary" className="od-finance-loading"><Skeleton className="h-7 w-4/5" /><Skeleton className="h-1 w-full" /><div><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" /></div></div>}
                </Link>
                {currentRentError && <button className="od-summary-retry" type="button" onClick={() => setRentRetry((value) => value + 1)}>Retry rent summary</button>}
              </HomeSection>
              <HomeSection delay={900} className="od-financial-reveal od-from-right">
                <Link to={scopedRoute('/owner/expenses', propertyId)} className="od-expenses-card">
                  <div className="od-card-heading">
                    <span className="od-icon"><Coins aria-hidden="true" /></span>
                    <span><strong><HomeText>Expenses</HomeText></strong><small><HomeText>This Month</HomeText></small></span>
                    <ChevronRight size={14} aria-hidden="true" />
                  </div>
                  {currentExpenseError || data.demo ? <p role="alert" className="od-card-error">{currentExpenseError || 'Sign in to view live expenses.'}</p> : currentExpenseSummary ? <div className="od-live-values">
                    <div className="od-amount"><HomeText>{formatPaiseToINR(currentExpenseSummary.totalExpensePaise)}</HomeText></div>
                    <small><HomeText>{`${currentExpenseSummary.transactionCount} recorded ${currentExpenseSummary.transactionCount === 1 ? 'expense' : 'expenses'}`}</HomeText></small>
                  </div> : <div role="status" aria-label="Loading expense summary" className="od-finance-loading"><Skeleton className="h-7 w-4/5" /><Skeleton className="h-3 w-3/4" /></div>}
                </Link>
                {currentExpenseError && <button className="od-summary-retry" type="button" onClick={() => setExpenseRetry((value) => value + 1)}>Retry expense summary</button>}
              </HomeSection>
            </div>
            <Link className="od-outline" to={scopedRoute('/owner/security-deposits', propertyId)}>Security Deposits</Link>
            <HomeSection key={`inventory-${propertyId}`} delay={1050}>
              {currentInventoryError || data.demo
                ? <div role="alert" className="od-panel">{currentInventoryError || 'Sign in to view live occupancy.'} {!data.demo && <button type="button" onClick={() => setRetry((value) => value + 1)}>Retry</button>}</div>
                : !inventory
                  ? <div className="od-inventory" role="status" aria-label="Loading occupancy">{[0, 1, 2, 3].map((item) => <div className="od-stat" key={item}><Skeleton className="h-10 w-10" /><Skeleton className="h-3 w-12" /></div>)}</div>
                  : <div className="od-inventory">
                    {[
                      { label: 'Total Beds', value: inventory.totalBeds, icon: <BedDouble aria-hidden="true" /> },
                      { label: 'Occupied', value: inventory.occupiedBeds, icon: <Users aria-hidden="true" /> },
                      { label: 'Available', value: inventory.availableBeds, icon: <BedDouble aria-hidden="true" /> },
                    ].map((stat, index) => <HomeSection delay={1050 + index * 35} key={stat.label} className="od-stat"><span>{stat.icon}</span><strong><HomeText>{String(stat.value)}</HomeText></strong><small><HomeText>{stat.label}</HomeText></small></HomeSection>)}
                    <HomeSection delay={1155} className="od-stat">
                      <div className="od-occupancy-ring">
                        <svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="19" fill="none" stroke="currentColor" strokeOpacity=".15" strokeWidth="3" /><circle className="od-ring-fill" cx="22" cy="22" r="19" fill="none" stroke="currentColor" strokeWidth="3" pathLength="100" strokeDasharray="100" style={{ '--ring-offset': 100 - Math.min(100, Math.max(0, Number(inventory.occupancyPercent))) } as React.CSSProperties} transform="rotate(-90 22 22)" /></svg>
                        <strong><HomeText>{`${Number(inventory.occupancyPercent).toFixed(0)}%`}</HomeText></strong>
                      </div>
                      <small><HomeText>Occupancy</HomeText></small>
                    </HomeSection>
                  </div>}
            </HomeSection>
          </> : data.total === 0
            ? <section className="od-panel od-onboarding"><span className="od-icon od-more"><Building2 /></span><h2>Add Your First PG</h2><p>Start managing your property, rooms, tenants and rent in one place.</p><Link className="od-primary" to="/owner/properties?wizard=1"><Plus size={18} /> Add Your PG</Link></section>
            : <section className="od-panel"><h2>Your properties</h2><p className="od-muted">Complete approval to start managing your PG business.</p>{data.records.map((property) => <div key={property.id} className="od-status-row"><div><strong>{property.name}</strong><small>{property.status.replaceAll('_', ' ').toLowerCase()}</small></div><Link className="od-outline" to={property.status === 'DRAFT' ? `/owner/properties?edit=${property.id}` : `/owner/properties/${property.id}`}>{['DRAFT', 'CORRECTIONS_REQUIRED', 'REJECTED'].includes(property.status) ? 'Review & edit' : 'View status'}</Link></div>)}{data.total > 20 && <div className="od-pager"><button disabled={!data.page} onClick={() => data.setPage(data.page - 1)}>Previous</button><button disabled={(data.page + 1) * 20 >= data.total} onClick={() => data.setPage(data.page + 1)}>Next</button></div>}</section>}
        </>}
        <HomeSection delay={1200}>
          <section>
            <div className="od-section-title"><h2><LayoutGrid size={17} aria-hidden="true" /><HomeText>Quick Links</HomeText></h2><Link to="/owner/customize-dashboard"><Settings2 size={15} /><HomeText>Customize</HomeText></Link></div>
            <QuickLinks animated ids={ids} operational={!data.loading && !data.error && !!propertyId} propertyId={propertyId} />
          </section>
        </HomeSection>
      </div>
    </HomeEntranceContext.Provider>
  );
};
