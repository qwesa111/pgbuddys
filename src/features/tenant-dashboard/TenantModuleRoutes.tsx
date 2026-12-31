import React, {useEffect,useRef,useState} from 'react';
import {Navigate,useSearchParams} from 'react-router-dom';
import {X} from 'lucide-react';
import {TenantMyPgLivePage} from '../onboarding/OnboardingPages';
import {usePGFinder} from '../../context/PGFinderContext';
import {tenantDashboardApi,tenantRpc} from './tenantDashboardApi';
import {label,LoadState,PageHeading,useLiveData} from './shared';
import {supabase} from '../../lib/supabase';
export const legacyTenantTabs:Record<string,string>={food:'/tenant/food-menu',rent:'/tenant/rent',history:'/tenant/rent?tab=payments',complaints:'/tenant/complaints',notices:'/tenant/notices',parcels:'/tenant/parcels',documents:'/tenant/documents',rules:'/tenant/pg-rules'};
export function TenantRulesPage(){const state=useLiveData(()=>tenantRpc<{stay:{property_name:string}|null;rules:Record<string,unknown>|null;custom_rules:{title:string;description:string}[]}>('tenant_pg_rules_v1'));return <div className="td-live"><PageHeading title="PG Rules" subtitle={state.data?.stay?.property_name} refresh={state.refresh}/><LoadState {...state} retry={state.refresh}/>{state.data&&(!state.data.stay?<p className="tenant-panel">Join a PG to view its approved rules.</p>:<section className="tenant-panel space-y-3">{Object.entries(state.data.rules||{}).filter(([,v])=>v!==null&&typeof v!=='object').map(([k,v])=><p key={k}><strong>{label(k)}: </strong>{typeof v==='boolean'?(v?'Yes':'No'):(/^[A-Z_]+$/.test(String(v))?label(String(v)):String(v))}</p>)}{state.data.custom_rules.map((r,i)=><p key={i}><strong>{r.title}: </strong>{r.description}</p>)}{!state.data.rules&&<p>No approved rules have been published yet.</p>}</section>)}</div>;}
export function TenantMyPgRoute(){const[params]=useSearchParams();const destination=legacyTenantTabs[params.get('tab')||''];return destination?<Navigate to={destination} replace/>:<TenantMyPgLivePage/>;}
export function TenantDocumentsRoute(){const state=useLiveData(tenantDashboardApi.current);return state.data?.onboarding_id?<Navigate to={`/tenant/requests/${state.data.onboarding_id}`} replace/>:<div className="td-live"><LoadState {...state} retry={state.refresh}/>{!state.loading&&!state.error&&<p className="tenant-panel">Join a PG to access your stay documents. Previous request documents remain available in My Requests.</p>}</div>;}
type TenantOwnerNotice = {
  id: string;
  propertyId: string;
  propertyName: string | null;
  title: string;
  description: string;
  category: string;
  priority: string;
  publishedAt: string | null;
  createdAt: string | null;
  status: string;
};

const NOTICE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NOTICE_PAGE_SIZE = 100;

function nullableText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function tenantOwnerNoticeFrom(value: unknown): TenantOwnerNotice | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const id = nullableText(row.id);
  const propertyId = nullableText(row.propertyId ?? row.property_id);
  const title = nullableText(row.title);
  const description = typeof row.description === 'string' ? row.description : null;
  const category = nullableText(row.category);
  const priority = nullableText(row.priority);
  const status = nullableText(row.status);
  if (!id || !propertyId || !title || description === null || !category || !priority || !status) return null;
  return {
    id,
    propertyId,
    propertyName: nullableText(row.propertyName ?? row.property_name),
    title,
    description,
    category,
    priority,
    publishedAt: nullableText(row.publishedAt ?? row.published_at),
    createdAt: nullableText(row.createdAt ?? row.created_at),
    status,
  };
}

function tenantOwnerNoticesFrom(value: unknown): TenantOwnerNotice[] {
  if (!Array.isArray(value)) throw new Error('The authorized notices response was invalid.');
  const mapped = value.map(tenantOwnerNoticeFrom);
  if (mapped.some((notice) => notice === null)) {
    throw new Error('The authorized notices response did not match the notice contract.');
  }
  return mapped.filter((notice): notice is TenantOwnerNotice => notice !== null && notice.status === 'PUBLISHED');
}

function tenantNoticeDate(value: string | null): string {
  if (!value) return 'Date unavailable';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date unavailable';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date).replace(/\b(am|pm)\b/gi, (part) => part.toUpperCase());
}

function noticeSortTimestamp(notice: TenantOwnerNotice): number {
  const value = notice.publishedAt ?? notice.createdAt;
  if (!value) return 0;
  const timestamp = new Date(value).getTime();
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

export function TenantNoticeStream({parcels=false}:{parcels?:boolean}) {
  const context = usePGFinder();
  const [params] = useSearchParams();
  const noticeId = params.get('notice');
  const [notices, setNotices] = useState<TenantOwnerNotice[]>([]);
  const [loading, setLoading] = useState(!parcels);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [loadMoreError, setLoadMoreError] = useState('');
  const [revision, setRevision] = useState(0);
  const [nextOffset, setNextOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [selectedNotice, setSelectedNotice] = useState<TenantOwnerNotice | null>(null);
  const [highlightedNoticeId, setHighlightedNoticeId] = useState('');
  const [deepLinkMessage, setDeepLinkMessage] = useState('');
  const noticeCards = useRef(new Map<string, HTMLElement>());
  const resolvedDeepLink = useRef<string | null>(null);
  const title = parcels ? 'Parcels' : 'Notices';
  const parcelRecords = context.notifications.filter((item) => item.category?.toUpperCase().includes('PARCEL'));
  const refreshNotices = () => {
    resolvedDeepLink.current = null;
    setRevision((value) => value + 1);
  };

  useEffect(() => {
    if (parcels) return undefined;
    let active = true;
    setLoading(true);
    setError('');
    void (async () => {
      const { data, error: loadError } = await supabase.rpc('tenant_owner_notices_v1', {
        p_limit: NOTICE_PAGE_SIZE,
        p_offset: 0,
        p_notice_id: null,
      });
      if (loadError) throw loadError;
      const rows = tenantOwnerNoticesFrom(data);
      rows.sort((first, second) => noticeSortTimestamp(second) - noticeSortTimestamp(first));
      if (!active) return;
      setNotices(rows);
      setNextOffset(rows.length);
      setHasMore(rows.length === NOTICE_PAGE_SIZE);
    })().catch((loadError: unknown) => {
      if (!active) return;
      console.error('Tenant notices could not be loaded.', loadError);
      setError(loadError instanceof Error ? loadError.message : 'Notices could not be loaded.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [parcels, revision]);

  useEffect(() => {
    if (parcels) return undefined;
    const refresh = () => {
      resolvedDeepLink.current = null;
      setRevision((value) => value + 1);
    };
    window.addEventListener('pgbuddy:notifications-refresh', refresh);
    return () => window.removeEventListener('pgbuddy:notifications-refresh', refresh);
  }, [parcels]);

  useEffect(() => {
    if (!selectedNotice) return undefined;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedNotice(null);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [selectedNotice]);

  useEffect(() => {
    if (parcels || loading || error || !noticeId) {
      if (!noticeId) {
        setDeepLinkMessage('');
        setHighlightedNoticeId('');
        resolvedDeepLink.current = null;
      }
      return;
    }
    const record = notices.find((notice) => notice.id === noticeId);
    if (record) {
      setDeepLinkMessage('');
      setHighlightedNoticeId(record.id);
      return;
    }
    if (resolvedDeepLink.current === noticeId) return;
    resolvedDeepLink.current = noticeId;
    if (!NOTICE_ID_PATTERN.test(noticeId)) {
      setDeepLinkMessage('This notice is unavailable or you do not have permission to view it.');
      return;
    }
    void Promise.resolve(supabase.rpc('tenant_owner_notices_v1', {
      p_limit: 1,
      p_offset: 0,
      p_notice_id: noticeId,
    }).then(({ data, error: lookupError }) => {
      if (lookupError) {
        setDeepLinkMessage('This notice is unavailable or you do not have permission to view it.');
        return;
      }
      const authorizedNotice = tenantOwnerNoticesFrom(data)[0];
      if (!authorizedNotice) {
        setDeepLinkMessage('This notice is unavailable or you do not have permission to view it.');
        return;
      }
      setNotices((current) => current.some((notice) => notice.id === authorizedNotice.id)
        ? current
        : [...current, authorizedNotice].sort((first, second) => noticeSortTimestamp(second) - noticeSortTimestamp(first)));
      setDeepLinkMessage('');
      setHighlightedNoticeId(authorizedNotice.id);
    })).catch(() => setDeepLinkMessage('This notice is unavailable or you do not have permission to view it.'));
  }, [error, loading, noticeId, notices, parcels]);

  useEffect(() => {
    if (!highlightedNoticeId) return undefined;
    const frame = window.requestAnimationFrame(() => {
      noticeCards.current.get(highlightedNoticeId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [highlightedNoticeId, notices]);

  const loadMore = async () => {
    setLoadingMore(true);
    setLoadMoreError('');
    try {
      const { data, error: loadError } = await supabase.rpc('tenant_owner_notices_v1', {
        p_limit: NOTICE_PAGE_SIZE,
        p_offset: nextOffset,
        p_notice_id: null,
      });
      if (loadError) throw loadError;
      const rows = tenantOwnerNoticesFrom(data);
      setNextOffset((current) => current + rows.length);
      setNotices((current) => {
        const byId = new Map(current.map((notice) => [notice.id, notice]));
        rows.forEach((notice) => byId.set(notice.id, notice));
        return [...byId.values()].sort((first, second) => noticeSortTimestamp(second) - noticeSortTimestamp(first));
      });
      setHasMore(rows.length === NOTICE_PAGE_SIZE);
    } catch (loadError) {
      setLoadMoreError(loadError instanceof Error ? loadError.message : 'More notices could not be loaded.');
    } finally {
      setLoadingMore(false);
    }
  };

  const publishedAt = selectedNotice?.publishedAt ?? selectedNotice?.createdAt ?? null;

  return (
    <div className="td-live">
      <PageHeading
        title={title}
        subtitle={parcels ? undefined : 'Announcements from your PG'}
        refresh={parcels ? context.refreshNotifications : refreshNotices}
      />
      {parcels ? (
        context.notificationsLoading
          ? <div className="tenant-panel animate-pulse h-32" role="status" aria-label="Loading parcels" />
          : context.notificationsError
            ? <LoadState loading={false} error={context.notificationsError} retry={context.refreshNotifications} />
            : parcelRecords.length
              ? parcelRecords.map((item) => (
                <article className="tenant-panel space-y-2" key={item.id}>
                  <h3>{item.title}</h3>
                  <p>{item.body}</p>
                  <p className="tenant-muted text-xs">{item.createdAt}</p>
                </article>
              ))
              : <p className="tenant-panel">No parcels have been sent to your account.</p>
      ) : (
        <>
          {deepLinkMessage && <p role="status" className="tenant-panel text-sm text-[#64748B] dark:text-[#9CA3AF]">{deepLinkMessage}</p>}
          {loading && (
            <div className="grid gap-3" role="status" aria-label="Loading notices">
              {[0, 1, 2].map((item) => <div key={item} className="tenant-panel h-36 animate-pulse" />)}
            </div>
          )}
          {!loading && error && <LoadState loading={false} error={error} retry={refreshNotices} />}
          {!loading && !error && notices.length === 0 && (
            <p className="tenant-panel">No published notices are available for your account.</p>
          )}
          {!loading && !error && notices.length > 0 && (
            <div className="grid gap-3">
              {notices.map((notice) => (
                <article
                  key={notice.id}
                  ref={(element) => {
                    if (element) noticeCards.current.set(notice.id, element);
                    else noticeCards.current.delete(notice.id);
                  }}
                  className={`tenant-panel space-y-3 transition-shadow ${highlightedNoticeId === notice.id ? 'ring-2 ring-[#7C3AED]' : ''}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-full bg-[#F3E8FF] px-3 py-1 text-xs font-semibold text-[#6D28D9] dark:bg-[#3B2460] dark:text-[#DDD6FE]">
                      {notice.category}
                    </span>
                    {notice.priority.toUpperCase() !== 'NORMAL' && (
                      <span className="rounded-full bg-[#FEF3C7] px-3 py-1 text-xs font-semibold text-[#92400E] dark:bg-[#422D13] dark:text-[#FDE68A]">
                        {label(notice.priority)}
                      </span>
                    )}
                  </div>
                  {notice.propertyName && <p className="text-xs text-[#64748B] dark:text-[#9CA3AF]">{notice.propertyName}</p>}
                  <h3 className="text-base font-semibold text-[#111827] dark:text-white">{notice.title}</h3>
                  <p className="line-clamp-3 whitespace-pre-wrap text-sm text-[#475569] dark:text-[#CBD5E1]">
                    {notice.description}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-3 dark:border-[#374151]">
                    <time className="text-xs text-[#64748B] dark:text-[#9CA3AF]" dateTime={notice.publishedAt || notice.createdAt || undefined}>
                      {tenantNoticeDate(notice.publishedAt ?? notice.createdAt)}
                    </time>
                    <button
                      type="button"
                      onClick={() => setSelectedNotice(notice)}
                      className="min-h-10 rounded-xl bg-[#7C3AED] px-4 text-sm font-semibold text-white hover:bg-[#6D28D9]"
                    >
                      View
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
          {!loading && !error && hasMore && (
            <div className="space-y-2">
              <button type="button" className="tenant-primary w-full" disabled={loadingMore} onClick={() => void loadMore()}>
                {loadingMore ? 'Loading...' : 'Load more notices'}
              </button>
              {loadMoreError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{loadMoreError} <button type="button" className="underline" onClick={() => void loadMore()}>Retry</button></p>}
            </div>
          )}
        </>
      )}
      {!parcels && selectedNotice && (
        <div
          className="fixed inset-0 z-[160] flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelectedNotice(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="tenant-notice-detail-title"
            className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl dark:bg-[#111827] sm:rounded-2xl sm:p-6"
          >
            <header className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-[#111827] dark:text-white">Notice Details</h2>
                {selectedNotice.propertyName && <p className="mt-1 text-sm text-[#64748B] dark:text-[#9CA3AF]">{selectedNotice.propertyName}</p>}
              </div>
              <button type="button" className="rounded-full p-2 text-[#64748B] hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => setSelectedNotice(null)} aria-label="Close notice details">
                <X size={20} />
              </button>
            </header>
            <div className="mt-5 space-y-4">
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="rounded-full bg-[#F3E8FF] px-3 py-1 font-semibold text-[#6D28D9] dark:bg-[#3B2460] dark:text-[#DDD6FE]">{selectedNotice.category}</span>
                <span className="rounded-full bg-[#F1F5F9] px-3 py-1 font-semibold text-[#475569] dark:bg-[#293548] dark:text-[#CBD5E1]">{label(selectedNotice.priority)}</span>
              </div>
              <h3 id="tenant-notice-detail-title" className="text-xl font-semibold text-[#111827] dark:text-white">{selectedNotice.title}</h3>
              <time className="block text-xs text-[#64748B] dark:text-[#9CA3AF]" dateTime={publishedAt || undefined}>
                {tenantNoticeDate(publishedAt)}
              </time>
              <p className="whitespace-pre-wrap break-words text-sm leading-6 text-[#334155] dark:text-[#E2E8F0]">
                {selectedNotice.description}
              </p>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
