import { OnboardingDepositPrompt } from '../security-deposits/OnboardingDepositPrompt';
import { TenantSecurityDepositCard } from '../security-deposits/DepositSummary';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeftRight,
  LayoutGrid,
  Table2,
  Pencil,
  Trash2,
  ShieldCheck,
  BedDouble,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock3,
  FileText,
  Filter,
  MapPin,
  QrCode,
  Search,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { ModalSheet, SafeImage } from '../../components/ui/Primitives';
import { Skeleton, SplitBlurText } from '../../components/ui/AnimationAndSkeleton';
import { HomeEntranceContext, HomeSection, HomeText } from '../../pages/tenant/tenantHomeMotion';
import '../../pages/tenant/tenantHome.css';
import { listOwnerPropertySummaries, getPrivatePhotoUrls } from '../properties/propertyApi';
import type { PropertyRecord } from '../properties/propertyApi';
import { OwnerQrOnboarding } from '../properties/OwnerQrOnboarding';
import { ApprovalPanel } from './OnboardingPages';
import { OnboardingForm } from './OnboardingForm';
import { TermsSummary } from './RoomRentFields';
import { SecureMediaButton } from './TenantMediaFields';
import {
  Draft,
  inr,
  OnboardingDetail,
  OnboardingRow,
  onboardingError,
  onboardingRead,
  onboardingRpc,
  Page,
  Policy,
  refreshOnboarding,
} from './onboardingApi';
import { OwnerTenantActionSheet, TenantActionPreview } from './OwnerTenantActionSheet';
import { OwnerRequestRecords, RequestView } from './OwnerRequestRecords';
import { publicAppUrl } from '../../lib/appUrl';
import './onboarding.css';
import './ownerTenantManagement.css';

type OwnerFilters = Record<string, string>;
type NavigationState = {
  returnTo?: string;
  scrollTop?: number;
  restoreScrollTop?: number;
};

const requestFilterKeys = ['propertyId', 'status', 'search', 'stayType', 'source', 'date'];
const facetFilterKeys = ['propertyId', 'stayType', 'source', 'date'];

function readFilters(search: string): OwnerFilters {
  const params = new URLSearchParams(search);
  return {
    ...Object.fromEntries(requestFilterKeys.map((key) => [key, params.get(key) || ''])),
    status: 'PENDING',
  };
}

function formattedDate(value: string | null | undefined, includeTime = false): string {
  if (!value) return 'Not submitted';
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00+05:30` : value;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return 'Not available';
  return date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(includeTime ? { hour: 'numeric', minute: '2-digit' } : {}),
  });
}

function statusLabel(value: string | null | undefined): string {
  return (value || 'Not available').replaceAll('_', ' ').toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function statusClass(value: string | null | undefined): string {
  return (value || 'unknown').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function initials(value: string): string {
  return value.trim().split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase() || 'PG';
}

function verifiedCoverPhoto(property: PropertyRecord) {
  const photos = Array.isArray(property.photos) ? property.photos : [];
  return photos.find((photo) => photo.isCover && photo.uploadStatus === 'VERIFIED')
    || photos.find((photo) => photo.uploadStatus === 'VERIFIED');
}

function returnState(location: ReturnType<typeof useLocation>): NavigationState {
  return (location.state as NavigationState | null) || {};
}

function navigateBack(
  navigate: ReturnType<typeof useNavigate>,
  location: ReturnType<typeof useLocation>,
  fallback = '/owner/tenant-onboarding',
) {
  const state = returnState(location);
  const destination = state.returnTo || fallback;
  navigate(destination, { state: { restoreScrollTop: state.scrollTop } });
}

function PropertySelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [rows, setRows] = useState<PropertyRecord[]>([]);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void listOwnerPropertySummaries({ limit: 20, offset: page * 20 }).then((result) => {
      if (active) {
        setRows(result.items);
        setTotal(result.totalCount);
      }
    }).catch((reason: unknown) => {
      if (active) setError(onboardingError(reason));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [page, retry]);

  return (
    <label className="owner-onboarding-property-select">
      Property
      <select value={value} disabled={loading || !!error} onChange={(event) => onChange(event.target.value)}>
        <option value="">{loading ? 'Loading properties...' : 'All Properties'}</option>
        {value && !rows.some((row) => row.id === value) && <option value={value}>Selected property</option>}
        {rows.map((row) => <option key={row.id} value={row.id}>{row.propertyName || 'Unnamed property'}</option>)}
      </select>
      {total > 20 && (
        <span className="on-pager">
          <button type="button" disabled={page === 0 || loading} onClick={() => setPage((current) => current - 1)}>Previous</button>
          <span>Page {page + 1} of {Math.ceil(total / 20)}</span>
          <button type="button" disabled={(page + 1) * 20 >= total || loading} onClick={() => setPage((current) => current + 1)}>Next</button>
        </span>
      )}
      {error && <span role="alert">{error} <button type="button" onClick={() => setRetry((current) => current + 1)}>Retry</button></span>}
    </label>
  );
}

export function OwnerTenantManagementPage() {
  const location = useLocation();
  const [params] = useSearchParams();
  const isAdd = location.pathname.endsWith('/add');
  if (isAdd || params.get('manual') === '1') {
    const propertyId = params.get('propertyId');
    return <Navigate
      to={`/owner/tenant-onboarding?tab=qr${propertyId ? `&propertyId=${encodeURIComponent(propertyId)}` : ''}`}
      replace
    />;
  }
  if (params.get('tab') === 'qr') return <OwnerPropertyQrPage />;
  return <OwnerRequestList />;
}

function OwnerPropertyQrPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const enteredAt = useMemo(() => performance.now(), []);
  return (
    <HomeEntranceContext.Provider value={enteredAt}>
      <div className="on-page owner-onboarding-page">
        <HomeSection className="owner-onboarding-qr-panel">
          <p>Permanent QR codes for your approved properties.</p>
          <OwnerQrOnboarding initialPropertyId={params.get('propertyId') || undefined} />
          <button type="button" className="owner-onboarding-secondary" onClick={() => navigateBack(navigate, location)}>
            Back to Joining Requests
          </button>
        </HomeSection>
      </div>
    </HomeEntranceContext.Provider>
  );
}

function OwnerRequestList() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const filters = useMemo(() => readFilters(location.search), [location.search]);
  const [sheetFilters, setSheetFilters] = useState<OwnerFilters>(filters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [view, setView] = useState<RequestView>('cards');
  const [actionPreview, setActionPreview] = useState<TenantActionPreview | null>(null);
  const [notice, setNotice] = useState('');
  const [refreshError, setRefreshError] = useState('');
  const backgroundRefresh = useRef(false);
  const page = Math.max(0, Math.trunc(Number(searchParams.get('page')) || 0));
  const setPage = (update: React.SetStateAction<number>) => {
    const value = typeof update === 'function' ? update(page) : update;
    const next = new URLSearchParams(location.search);
    if (value > 0) next.set('page', String(value)); else next.delete('page');
    navigate(`${location.pathname}?${next}`, { replace: true, state: location.state });
  };
  const setFilters = (update: React.SetStateAction<OwnerFilters>) => {
    const value = typeof update === 'function' ? update(filters) : update;
    const next = new URLSearchParams(location.search);
    requestFilterKeys.forEach(key => { if (value[key]) next.set(key, value[key]); else next.delete(key); });
    next.delete('page');
    navigate(`${location.pathname}?${next}`, { replace: true, state: location.state });
  };
  const [result, setResult] = useState<Page<OnboardingRow>>({ items: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [enteredAt, setEnteredAt] = useState(() => performance.now());
  const key = JSON.stringify(filters);
  const returnTo = `${location.pathname}${location.search}`;
  const appliedFacetCount = facetFilterKeys.filter((filterKey) => !!filters[filterKey]).length;

  const refreshRecords = () => {
    setError('');
    void refreshOnboarding()
      .then(() => setRefresh((current) => current + 1))
      .catch((reason: unknown) => setError(onboardingError(reason)));
  };

  useEffect(() => {
    const restored = returnState(location).restoreScrollTop;
    if (typeof restored !== 'number' || loading) return;
    requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('.owner-main-scroll')?.scrollTo(0, restored);
    });
    navigate(returnTo, { replace: true, state: null });
  }, [location.key, loading]);

  useEffect(() => {
    let active = true;
    const background = backgroundRefresh.current;
    backgroundRefresh.current = false;
    if (!background) setLoading(true);
    setError('');
    setRefreshError('');
    const timer = window.setTimeout(() => {
      void onboardingRead<Page<OnboardingRow>>('tenant_onboarding_list_v1', {
        p_mode: 'REQUESTS',
        p_filters: JSON.parse(key),
        p_offset: page * 20,
        p_limit: 20,
      }).then((value) => {
        if (active) {
          const lastPage = Math.max(0, Math.ceil(value.total / 20) - 1);
          if (page > lastPage) {
            backgroundRefresh.current = true;
            setPage(lastPage);
          } else setResult(value);
          if (!background) setEnteredAt(performance.now());
        }
      }).catch((reason: unknown) => {
        if (active) { if (background) setRefreshError('The list could not be refreshed. Please retry.'); else setError(onboardingError(reason)); }
      }).finally(() => {
        if (active) setLoading(false);
      });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [key, page, refresh]);

  const openTenantAction = (action: 'rent' | 'transfer', row: OnboardingRow) => {
    if (!row.stayId || row.stayStatus !== 'ACTIVE') return;
    setActionPreview({
      action,
      stayId: row.stayId,
      propertyId: row.propertyId,
      name: row.fullName,
      property: row.propertyName,
      terms: row.terms,
    });
  };

  const updateFilter = (name: string, value: string) => setFilters((current) => ({ ...current, [name]: value }));
  const clearFacetFilters = () => setFilters((current) => ({
    ...current,
    propertyId: '',
    stayType: '',
    source: '',
    date: '',
  }));
  const openFilters = () => {
    setSheetFilters(filters);
    setFiltersOpen(true);
  };
  const applyFilters = () => {
    setFilters((current) => ({ ...current, ...sheetFilters }));
    setFiltersOpen(false);
  };
  const handleListNavigation = (event: React.MouseEvent<HTMLAnchorElement>, destination: string) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const scrollTop = document.querySelector<HTMLElement>('.owner-main-scroll')?.scrollTop ?? 0;
    navigate(destination, { state: { returnTo, scrollTop } });
  };
  const filterTabs: Array<{ value: string; label: string; count: number | null | undefined }> = [
    { value: 'PENDING', label: 'Pending', count: result.counts?.pending },
  ];

  return (
    <HomeEntranceContext.Provider value={enteredAt}>
      <div className="on-page owner-onboarding-page owner-onboarding-list">
        <HomeSection className="owner-onboarding-toolbar">
          <div className="owner-onboarding-toolbar-actions">
            <Link
              to="/owner/tenant-onboarding?tab=qr"
              className="owner-onboarding-secondary"
              onClick={(event) => handleListNavigation(event, '/owner/tenant-onboarding?tab=qr')}
            >
              <QrCode size={18} /> View Property QR
            </Link>
          </div>
        </HomeSection>

        <HomeSection className="owner-onboarding-list-controls">
          <nav className="owner-onboarding-status-tabs" aria-label="Joining request status">
            {filterTabs.map((tab, index) => (
              <button
                type="button"
                key={tab.value || 'all'}
                style={{ '--tile-delay': `${index * 65}ms` } as React.CSSProperties}
                aria-pressed={filters.status === tab.value}
                onClick={() => updateFilter('status', tab.value)}
              >
                {tab.label}
                <span className="owner-onboarding-count">
                  {loading ? <Skeleton className="h-3 w-3 rounded-full" /> : error ? '—' : tab.count ?? '—'}
                </span>
              </button>
            ))}
          </nav>
          <div className="owner-onboarding-search-row">
            <label className="owner-onboarding-search">
              <Search size={18} aria-hidden="true" />
              <span className="sr-only">Search tenant name or mobile</span>
              <input
                type="search"
                maxLength={100}
                placeholder="Tenant name or mobile"
                value={filters.search || ''}
                onChange={(event) => updateFilter('search', event.target.value)}
              />
            </label>
            <button type="button" className="owner-onboarding-filter-button" aria-label="Filters" onClick={openFilters}>
              <Filter size={18} aria-hidden="true" /><span className="sr-only">Filters</span>
              {appliedFacetCount > 0 && <span className="owner-filter-dot" aria-label={`${appliedFacetCount} active filters`}>{appliedFacetCount}</span>}
            </button>
            <button type="button" className="owner-view-toggle" aria-label={view === 'cards' ? 'Switch to table view' : 'Switch to card view'} onClick={() => setView(current => current === 'cards' ? 'table' : 'cards')}>
              {view === 'cards' ? <Table2 size={19} /> : <LayoutGrid size={19} />}
            </button>
          </div>
          {appliedFacetCount > 0 && (
            <div className="owner-onboarding-active-filters">
              {filters.propertyId && <span>Property selected</span>}
              {filters.stayType && <span>{statusLabel(filters.stayType)}</span>}
              {filters.source && <span>{statusLabel(filters.source)}</span>}
              {filters.date && <span>Joining {formattedDate(filters.date)}</span>}
              <button type="button" onClick={clearFacetFilters}>Clear filters</button>
            </div>
          )}
        </HomeSection>

        {notice && <p className="on-notice" role="status">{notice}</p>}
        {refreshError && <p className="on-error" role="alert">{refreshError}<button type="button" onClick={refreshRecords}>Retry</button></p>}
        {loading ? (
          <div className="owner-onboarding-card-grid" role="status" aria-label="Loading joining requests">
            {[0, 1, 2].map((item) => <Skeleton key={item} className="owner-request-skeleton" />)}
          </div>
        ) : error ? (
          <div className="on-error owner-onboarding-error" role="alert">
            <p>{error}</p>
            <button type="button" onClick={refreshRecords}>Retry</button>
          </div>
        ) : result.items.length === 0 && result.total === 0 ? (
          <HomeSection className="owner-onboarding-empty">
            <Users size={30} aria-hidden="true" />
            <h2>{filters.search || appliedFacetCount ? 'No matching joining requests' : 'No pending joining requests'}</h2>
            <p>
              {filters.search || appliedFacetCount
                ? 'Try adjusting your search or filters.'
                : 'New joining requests will appear here after a tenant submits one.'}
            </p>
          </HomeSection>
        ) : (
          <>
            <OwnerRequestRecords
              rows={result.items}
              view={view}
              onEditRent={(row) => openTenantAction('rent', row)}
              onTransfer={(row) => openTenantAction('transfer', row)}
              onNavigate={handleListNavigation}
            />
            <nav className="owner-onboarding-pagination" aria-label="Tenant records pagination">
              <button type="button" disabled={page === 0 || loading} onClick={() => setPage((current) => current - 1)}>Previous</button>
              <span>{result.total} records · Page {page + 1} of {Math.max(1, Math.ceil(result.total / 20))}</span>
              <button
                type="button"
                disabled={(page + 1) * 20 >= result.total || loading}
                onClick={() => setPage((current) => current + 1)}
              >
                Next
              </button>
            </nav>
          </>
        )}

        <OwnerTenantActionSheet
          preview={actionPreview}
          onClose={() => setActionPreview(null)}
          onSuccess={(message) => {
            setNotice(message);
            setRefresh((current) => current + 1);
          }}
        />
        {createPortal(<ModalSheet
          open={filtersOpen}
          onClose={() => setFiltersOpen(false)}
          title="Filter joining requests"
          subtitle="Choose property, stay type, source, and joining date."
          maxWidth="max-w-xl"
        >
          <div className="owner-onboarding-filter-sheet">
            <PropertySelect value={sheetFilters.propertyId || ''} onChange={(value) => setSheetFilters((current) => ({ ...current, propertyId: value }))} />
            <label>
              Stay Type
              <select value={sheetFilters.stayType || ''} onChange={(event) => setSheetFilters((current) => ({ ...current, stayType: event.target.value }))}>
                <option value="">All stay types</option>
                <option value="MONTHLY">Monthly</option>
                <option value="DAILY">Daily</option>
              </select>
            </label>
            <label>
              Source
              <select value={sheetFilters.source || ''} onChange={(event) => setSheetFilters((current) => ({ ...current, source: event.target.value }))}>
                <option value="">All sources</option>
                <option value="QR">QR</option>
                <option value="MANUAL">Manual</option>
              </select>
            </label>
            <label>
              Joining Date
              <input type="date" value={sheetFilters.date || ''} onChange={(event) => setSheetFilters((current) => ({ ...current, date: event.target.value }))} />
            </label>
            <div className="owner-onboarding-filter-actions">
              <button type="button" onClick={() => setSheetFilters((current) => ({ ...current, propertyId: '', stayType: '', source: '', date: '' }))}>
                Clear all
              </button>
              <button type="button" className="owner-onboarding-primary" onClick={applyFilters}>Apply filters</button>
            </div>
          </div>
        </ModalSheet>, document.body)}
      </div>
    </HomeEntranceContext.Provider>
  );
}

function EligiblePropertyCard({
  property,
  selected,
  photoUrl,
  onSelect,
}: {
  property: PropertyRecord;
  selected: boolean;
  photoUrl?: string;
  onSelect: () => void;
}) {
  const locality = [property.location?.locality, property.location?.city].filter(Boolean).join(', ');
  return (
    <button
      type="button"
      className={`owner-property-choice ${selected ? 'is-selected' : ''}`}
      aria-pressed={selected}
      onClick={onSelect}
    >
      <SafeImage
        src={photoUrl}
        alt={`${property.propertyName || 'Property'} photograph`}
        fallbackTitle={property.propertyName || 'Property photograph unavailable'}
        className="owner-property-choice-image"
      />
      <span className="owner-property-choice-copy">
        <strong>{property.propertyName || 'Unnamed property'}</strong>
        <span>{locality || 'Location not provided'}</span>
        <span>{property.propertyCategory || 'PG'}</span>
        <span className="owner-property-choice-status">{property.approvalStatus === 'APPROVED' ? 'Approved property' : statusLabel(property.approvalStatus)}</span>
      </span>
      <span className="owner-property-choice-check" aria-hidden="true">{selected ? <CheckCircle2 size={20} /> : 'Choose'}</span>
    </button>
  );
}

function OwnerManualTenantPage() {
  const location = useLocation();
  const [params] = useSearchParams();
  const [page, setPage] = useState(0);
  const [properties, setProperties] = useState<PropertyRecord[]>([]);
  const [selectedProperty, setSelectedProperty] = useState<PropertyRecord | null>(null);
  const [propertyId, setPropertyId] = useState(params.get('propertyId') || '');
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedPropertyError, setSelectedPropertyError] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [requestKey] = useState(() => crypto.randomUUID());
  const enteredAt = useMemo(() => performance.now(), []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void listOwnerPropertySummaries({ limit: 20, offset: page * 20, status: 'APPROVED' }).then((result) => {
      if (!active) return;
      const approved = result.items.filter((property) => property.approvalStatus === 'APPROVED');
      setProperties(approved);
      setTotal(result.totalCount);
      if (propertyId) {
        const selected = approved.find((property) => property.id === propertyId);
        if (selected) setSelectedProperty(selected);
      }
    }).catch((reason: unknown) => {
      if (active) setError(onboardingError(reason));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [page, retry]);

  useEffect(() => {
    let active = true;
    setSelectedPropertyError('');
    if (!propertyId || properties.some((property) => property.id === propertyId)) return () => { active = false; };
    void listOwnerPropertySummaries({ limit: 1, offset: 0, status: 'APPROVED', propertyId }).then((result) => {
      if (!active) return;
      const selected = result.items.find((property) => property.id === propertyId && property.approvalStatus === 'APPROVED');
      if (selected) setSelectedProperty(selected);
      else {
        setSelectedProperty(null);
        setSelectedPropertyError('The preselected property is not available for onboarding. Choose an approved property below.');
      }
    }).catch((reason: unknown) => {
      if (active) setSelectedPropertyError(onboardingError(reason));
    });
    return () => { active = false; };
  }, [propertyId, properties]);

  const visibleProperties = useMemo(() => {
    if (!selectedProperty || selectedProperty.id === propertyId && properties.some((property) => property.id === propertyId)) return properties;
    return [selectedProperty, ...properties];
  }, [properties, selectedProperty, propertyId]);

  const selectedPropertyLoaded = !!propertyId && (
    selectedProperty?.id === propertyId || properties.some((property) => property.id === propertyId)
  );
  const visibleKey = visibleProperties.map((property) => property.id).join(':');
  useEffect(() => {
    let active = true;
    setPhotoError('');
    const ids = visibleProperties.flatMap((property) => {
      const cover = verifiedCoverPhoto(property);
      return cover && !cover.mediaUrl ? [cover.id] : [];
    });
    if (!ids.length) {
      setPhotoUrls({});
      return () => { active = false; };
    }
    void getPrivatePhotoUrls(ids).then((resolved) => {
      if (active) {
        setPhotoUrls(Object.fromEntries(Object.entries(resolved).flatMap(([id, value]) => value.url ? [[id, value.url]] : [])));
        const failed = Object.values(resolved).find((value) => value.error);
        if (failed?.error) setPhotoError(failed.error);
      }
    }).catch((reason: unknown) => {
      if (active) setPhotoError(onboardingError(reason));
    });
    return () => { active = false; };
  }, [visibleKey, retry]);

  if (draft) return <div className="owner-onboarding-page owner-onboarding-wizard"><OnboardingForm key={draft.id} draft={draft} owner /></div>;

  const handleDraft = async () => {
    if (!propertyId || !selectedPropertyLoaded || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await onboardingRpc<Draft>('tenant_onboarding_draft_v1', {
        p_request_key: requestKey,
        p_property_id: propertyId,
      });
      await refreshOnboarding();
      setDraft(result);
    } catch (reason) {
      setError(onboardingError(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <HomeEntranceContext.Provider value={enteredAt}>
      <div className="on-page owner-onboarding-page owner-onboarding-property-picker">
        <HomeSection className="owner-property-picker-intro">
          <div>
            <p className="owner-onboarding-eyebrow">Manual tenant onboarding</p>
            <h1><HomeText>Add a tenant</HomeText></h1>
            <p>Choose the property where your tenant will stay.</p>
          </div>
          <span className="owner-property-picker-count">{loading ? 'Loading' : total} approved {total === 1 ? 'property' : 'properties'}</span>
        </HomeSection>
        {error && <div className="on-error" role="alert">{error}<button type="button" onClick={() => setRetry((current) => current + 1)}>Retry</button></div>}
        {selectedPropertyError && <p className="on-error" role="alert">{selectedPropertyError}</p>}
        {photoError && <p className="owner-onboarding-photo-note" role="status">Some property photographs could not be loaded. {photoError}</p>}
        {loading ? (
          <div className="owner-property-choice-grid" role="status" aria-label="Loading approved properties">
            {[0, 1, 2].map((item) => <Skeleton className="owner-property-skeleton" key={item} />)}
          </div>
        ) : properties.length === 0 && !selectedProperty ? (
          <HomeSection className="owner-onboarding-empty">
            <Building2 size={30} aria-hidden="true" />
            <h2>No approved properties available</h2>
            <p>Only properties approved for your owner account can be used to start a tenant draft.</p>
            <button type="button" onClick={() => setRetry((current) => current + 1)}>Retry</button>
          </HomeSection>
        ) : (
          <div className="owner-property-choice-grid">
            {visibleProperties.map((property, index) => {
              const cover = verifiedCoverPhoto(property);
              return (
                <HomeSection key={property.id} delay={Math.min(index, 7) * 65} className="owner-property-choice-reveal">
                  <EligiblePropertyCard
                    property={property}
                    selected={propertyId === property.id}
                    photoUrl={cover?.mediaUrl || (cover ? photoUrls[cover.id] : undefined)}
                    onSelect={() => {
                      setPropertyId(property.id);
                      setSelectedProperty(property);
                    }}
                  />
                </HomeSection>
              );
            })}
          </div>
        )}
        {total > 20 && (
          <nav className="owner-onboarding-pagination" aria-label="Property selection pagination">
            <button type="button" disabled={page === 0 || loading} onClick={() => setPage((current) => current - 1)}>Previous</button>
            <span>Page {page + 1} of {Math.ceil(total / 20)}</span>
            <button type="button" disabled={(page + 1) * 20 >= total || loading} onClick={() => setPage((current) => current + 1)}>Next</button>
          </nav>
        )}
        <HomeSection className="owner-property-picker-footer">
          <p>Next: tenant details, room & rent, government ID, photograph, and review.</p>
          <button type="button" className="owner-onboarding-primary" disabled={!propertyId || !selectedPropertyLoaded || busy || loading} onClick={() => void handleDraft()}>
            {busy ? 'Opening secure draft...' : 'Continue'}
            <ChevronRight size={17} />
          </button>
        </HomeSection>
      </div>
    </HomeEntranceContext.Provider>
  );
}

export function OwnerTenantDetailPage() {
  const [depositPrompt,setDepositPrompt]=useState(false);
  const { onboardingId = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<OnboardingDetail | null>(null);
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [claimCode, setClaimCode] = useState('');
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [actionPreview, setActionPreview] = useState<TenantActionPreview | null>(null);
  const enteredAt = useMemo(() => performance.now(), []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void Promise.all([
      onboardingRpc<OnboardingDetail>('tenant_onboarding_detail_v1', { p_id: onboardingId }),
      onboardingRpc<Policy>('tenant_onboarding_policy_v1'),
    ]).then(([record, limits]) => {
      if (active) {
        setDetail(record);
        setPolicy(limits);
      }
    }).catch((reason: unknown) => {
      if (active) setError(onboardingError(reason));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [onboardingId, refresh]);

  const run = async (action: () => Promise<unknown>, message: string) => {
    setBusy(true);
    setError('');
    try {
      await action();
      await refreshOnboarding();
      setNotice(message);
      setRefresh((current) => current + 1);
    } catch (reason) {
      setError(onboardingError(reason));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="on-page owner-onboarding-page"><div role="status" aria-label="Loading tenant details"><Skeleton className="owner-detail-skeleton" /></div></div>;
  }
  if (!detail) {
    return (
      <div className="on-page owner-onboarding-page">
        <div className="on-error" role="alert">{error || 'Tenant details are unavailable.'}<button type="button" onClick={() => setRefresh((current) => current + 1)}>Retry</button></div>
        <button type="button" className="owner-onboarding-secondary" onClick={() => navigateBack(navigate, location)}>Back to Joining Requests</button>
      </div>
    );
  }
  if (detail.status === 'DRAFT') return <Navigate to="/owner/tenant-onboarding?tab=qr" replace />;

  const terms = detail.stay?.terms || detail.requested_terms;
  const latestHistory = [...detail.history].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const visibleHistory = showAllHistory ? latestHistory : latestHistory.slice(0, 5);
  const activeStay = detail.status === 'APPROVED' && detail.stay?.status === 'ACTIVE';

  return (
    <HomeEntranceContext.Provider value={enteredAt}>
      <div className="on-page owner-onboarding-page owner-onboarding-detail">
        {error && <p className="on-error" role="alert">{error}</p>}
        {notice && <p className="on-notice" role="status">{notice}</p>}

        <HomeSection className="on-panel owner-detail-identity">
          <span className="owner-detail-avatar">{initials(detail.full_name)}</span>
          <div className="owner-detail-identity-copy">
            <p className="owner-onboarding-eyebrow">{detail.propertyName || 'Property unavailable'}</p>
            <SplitBlurText as="h1" text={detail.full_name || 'Tenant details'} className="owner-detail-title" />
            <p className="owner-detail-status-line">
              <span className={`on-status on-status-${statusClass(detail.status)}`}>{statusLabel(detail.status)}</span>
              {detail.stay && <span className={`owner-tenant-stay-status ${statusClass(detail.stay.status)}`}>{statusLabel(detail.stay.status)}</span>}
            </p>
          </div>
          <div className="owner-detail-contact">
            <a href={`tel:${detail.mobile}`}>{detail.mobile || 'Mobile number unavailable'}</a>
            <a href={`mailto:${detail.email}`}>{detail.email || 'Email unavailable'}</a>
            {detail.alternate_mobile && <span>Alternate: {detail.alternate_mobile}</span>}
          </div>
          <div className="owner-detail-quick-facts">
            <span><CalendarDays size={15} /><small>Joining Date</small><strong>{detail.joining_date ? formattedDate(detail.joining_date) : 'Not selected'}</strong></span>
            <span><BedDouble size={15} /><small>Stay Status</small><strong>{detail.stay ? statusLabel(detail.stay.status) : 'Not allocated'}</strong></span>
            <span><Users size={15} /><small>Account Status</small><strong>{detail.user_id ? 'Associated' : 'Unclaimed'}</strong></span>
          </div>
        </HomeSection>

        <HomeSection className="on-panel owner-detail-panel owner-detail-overview">
          <div className="owner-detail-panel-heading">
            <h2><Users size={18} />Overview</h2>
            <span>{detail.media.filter((media) => media.category === 'PHOTO').length} record(s)</span>
          </div>
          {detail.media.filter((media) => media.category === 'PHOTO').length
            ? <div className="owner-media-grid">{detail.media.filter((media) => media.category === 'PHOTO').map((media) => <SecureMediaButton key={media.id} media={media} portrait />)}</div>
            : <p>No retained tenant photograph is available.</p>}
        </HomeSection>


        <div className="owner-detail-grid">
          <HomeSection className="on-panel owner-detail-panel owner-detail-rent">
            <div className="owner-detail-panel-heading"><h2><BedDouble size={18} />Room & Rent Details</h2></div>
            {terms ? <TermsSummary terms={terms} detailed /> : <p>Room and rent terms are not available.</p>}
            <p className="on-notice">Onboarding records show agreed terms only. They do not confirm a rent or security-deposit payment.</p>
            {activeStay && <button type="button" className="owner-action-rent" onClick={() => setActionPreview({ action: 'rent', stayId: detail.stay?.id || null, propertyId: detail.property_id, name: detail.full_name, property: detail.propertyName, terms })}><Pencil size={16} />Edit Rent & Stay Type</button>}
          </HomeSection>

          <HomeSection className="on-panel owner-detail-panel owner-detail-transfer">
            <div className="owner-detail-panel-heading"><h2><ArrowLeftRight size={18} />Account & Transfer</h2></div>
            <dl className="owner-detail-facts">
              <div><dt>Property</dt><dd>{detail.propertyName || 'Not available'}</dd></div>
              <div><dt>Stay status</dt><dd>{detail.stay ? statusLabel(detail.stay.status) : 'No allocated stay'}</dd></div>
              <div><dt>Account</dt><dd>{detail.user_id ? 'Associated' : 'Unclaimed'}</dd></div>
              <div><dt>Floor</dt><dd>{terms?.floorName || 'Not allocated'}</dd></div>
              <div><dt>Room / Bed</dt><dd>{terms ? `${terms.roomNumber} / ${terms.bedLabel}` : 'Not allocated'}</dd></div>
              <div><dt>Source</dt><dd>{detail.source === 'QR' ? 'QR onboarding' : 'Manual onboarding'}</dd></div>
            </dl>
            {activeStay && <button type="button" className="owner-action-transfer" onClick={() => setActionPreview({ action: 'transfer', stayId: detail.stay?.id || null, propertyId: detail.property_id, name: detail.full_name, property: detail.propertyName, terms })}><ArrowLeftRight size={16} />Transfer Tenant</button>}
          </HomeSection>
        </div>


        <HomeSection className="on-panel owner-detail-panel owner-detail-documents">
          <div className="owner-detail-panel-heading">
            <h2><ShieldCheck size={18} />Government ID Documents</h2>
            <span>{detail.media.filter((media) => media.category === 'DOCUMENT').length} record(s)</span>
          </div>
          {detail.media.filter((media) => media.category === 'DOCUMENT').length
            ? <div className="owner-media-grid">{detail.media.filter((media) => media.category === 'DOCUMENT').map((media) => <SecureMediaButton key={media.id} media={media} />)}</div>
            : <p>No retained government ID document is available.</p>}
        </HomeSection>

        {detail.status === 'REJECTED' && (
          <HomeSection className="on-error owner-rejection-reason">
            <strong>Request rejected</strong>
            <p>{detail.rejection_reason || 'No rejection reason was provided.'}</p>
          </HomeSection>
        )}

        {detail.proposed_terms && detail.status === 'AWAITING_CONFIRMATION' && (
          <HomeSection className="on-panel owner-detail-panel">
            <h2>Changed terms</h2>
            <p>Compare the tenant's original request and the proposed terms. The bed is not allocated until the tenant accepts and the owner completes the allocation.</p>
            <TermsSummary terms={detail.proposed_terms} />
            {detail.accepted_version === detail.proposal_version
              ? <p className="on-notice">Tenant accepted these terms. Recheck availability before allocation.</p>
              : <p className="on-notice">Waiting for the tenant to accept the proposed terms.</p>}
          </HomeSection>
        )}

        {['PENDING', 'AWAITING_CONFIRMATION'].includes(detail.status) && (
          <>
            <HomeSection className="owner-detail-approval">
              <ApprovalPanel
                key={`${detail.id}:${detail.proposal_version}`}
                detail={detail}
                onDone={(status) => {
                  if(status==='APPROVED')setDepositPrompt(true);
                  setNotice(status === 'APPROVED'
                    ? 'Tenant approved and bed allocated.'
                    : 'Changed terms sent to the tenant. No bed has been allocated.');
                  setRefresh((current) => current + 1);
                }}
              />
            </HomeSection>
            <HomeSection className="on-panel owner-detail-panel">
              {rejectOpen ? (
                <>
                  <h2>Reject joining request?</h2>
                  <label>
                    Reason (optional)
                    <textarea maxLength={2000} value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} />
                  </label>
                  <div className="owner-onboarding-action-row">
                    <button
                      type="button"
                      disabled={busy}
                      className="owner-onboarding-danger"
                      onClick={() => void run(
                        () => onboardingRpc('tenant_onboarding_review_v1', { p_id: detail.id, p_action: 'REJECT', p_reason: rejectReason }),
                        'Request rejected.',
                      )}
                    >
                      Confirm rejection
                    </button>
                    <button type="button" disabled={busy} onClick={() => setRejectOpen(false)}>Keep request</button>
                  </div>
                </>
              ) : (
                <button type="button" className="owner-onboarding-danger" disabled={busy} onClick={() => setRejectOpen(true)}>
                  Reject request
                </button>
              )}
            </HomeSection>
          </>
        )}

        {detail.source === 'MANUAL' && !detail.user_id && detail.status === 'APPROVED' && (
          <HomeSection className="on-panel owner-detail-panel">
            <h2>Tenant account association</h2>
            <p>Issue a short-lived invitation and share it privately. The tenant must sign in with the verified email on this record. No account lookup is exposed.</p>
            <button
              type="button"
              disabled={busy}
              className="owner-onboarding-secondary"
              onClick={() => void run(async () => {
                setClaimCode(await onboardingRpc<string>('tenant_issue_claim_v1', { p_id: detail.id }));
              }, 'Invitation created. It expires in 48 hours.')}
            >
              Create or replace invitation
            </button>
            {claimCode && (
              <div className="on-notice owner-claim-invitation">
                <p>Invitation code: <code>{claimCode}</code></p>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard.writeText(publicAppUrl(`/tenant/claim-stay?code=${encodeURIComponent(claimCode)}`))
                    .then(() => setNotice('Invitation link copied.'))
                    .catch(() => setError('Clipboard unavailable. Copy the invitation code manually.'))}
                >
                  Copy private invitation link
                </button>
              </div>
            )}
          </HomeSection>
        )}

        {depositPrompt&&<OnboardingDepositPrompt onboardingId={onboardingId} onClose={()=>setDepositPrompt(false)}/>}
        {detail.stay&&<TenantSecurityDepositCard stayId={detail.stay.id} owner/>}
        <OwnerTenantActionSheet
          preview={actionPreview}
          onClose={() => setActionPreview(null)}
          onSuccess={(message) => setNotice(message)}
        />
        <HomeSection className="on-panel owner-detail-panel owner-detail-history">
            <div className="owner-detail-panel-heading">
              <h2><Clock3 size={18} />Activity History</h2>
              <span>{detail.history.length} event(s) returned</span>
            </div>
            <p>Newest first. Up to 100 recent events are available.</p>
            {visibleHistory.length > 0 ? (
              <ol className="owner-history-timeline">
                {visibleHistory.map((event, index) => (
                  <li key={`${event.event}-${event.created_at}-${index}`}><HomeSection delay={Math.min(index, 7) * 65} className="owner-history-event">
                    <span className="owner-history-marker"><Clock3 size={13} /></span>
                    <div>
                      <strong><HomeText>{statusLabel(event.event)}</HomeText></strong>
                      <time>{formattedDate(event.created_at, true)}</time>
                    </div>
                  </HomeSection></li>
                ))}
              </ol>
            ) : <p>No history events are available.</p>}
            {detail.history.length > 5 && (
              <button type="button" className="owner-onboarding-secondary" onClick={() => setShowAllHistory((current) => !current)}>
                {showAllHistory ? 'Show recent events' : `View All History (${detail.history.length})`}
              </button>
            )}
        </HomeSection>
      </div>
    </HomeEntranceContext.Provider>
  );
}
