import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom';
import { ArrowLeft, CalendarDays, CheckCircle2, CheckCircle, ChevronRight, Clock3, Info, Package, Plus, RefreshCw, ScanLine, UserRound, Users } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { useOwnerDashboard } from '../../pages/owner/useOwnerDashboard';
import { tenantDashboardApi, type Stay } from '../tenant-dashboard/tenantDashboardApi';
import { displayDate, displayTime, istDate, istInputNow, pvApi, stateOf, uploadVisitorPhoto, visitorMedia, type ModuleKind, type ServicePage, type ServiceRecord, type TenantOption } from './api';
import { VisitorScanner } from './VisitorScanner';
import { VisitorPass } from './VisitorPass';
import './ParcelsVisitors.css';

function useRevision() {
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((v) => v + 1), []);
  useEffect(() => {
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener('focus', visible); window.addEventListener('pgbuddy:notifications-refresh', refresh);
    window.addEventListener('tenant-allocation-updated', refresh); document.addEventListener('visibilitychange', visible);
    return () => { window.removeEventListener('focus', visible); window.removeEventListener('pgbuddy:notifications-refresh', refresh); window.removeEventListener('tenant-allocation-updated', refresh); document.removeEventListener('visibilitychange', visible); };
  }, [refresh]);
  return { revision, refresh };
}
export function TenantParcelsPage() { return <TenantServices kind="PARCEL" />; }
export function TenantVisitorsPage() { return <TenantServices kind="VISITOR" />; }
export function OwnerParcelsPage() { return <OwnerServices kind="PARCEL" />; }
export function OwnerVisitorsPage() { return <OwnerServices kind="VISITOR" />; }
function TenantServices({ kind }: { kind: ModuleKind }) {
  const { revision, refresh } = useRevision(); const { user } = useAuth();
  const [stay, setStay] = useState<Stay | null>(null); const [error, setError] = useState(''); const [loading, setLoading] = useState(true);
  useEffect(() => { let active = true; setLoading(true); setError(''); setStay(null);
    void tenantDashboardApi.current().then((value) => { if (active) setStay(value); }).catch((failure: unknown) => { if (active) setError(failure instanceof Error ? failure.message : 'Unable to load active stay.'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [revision, user?.id]);
  return <ServicesPage key={`${user?.id}:${kind}`} kind={kind} owner={false} stay={stay} propertyId={null} propertyName={stay?.property_name || ''} scopeLoading={loading} scopeError={error} revision={revision} refresh={refresh} />;
}
function OwnerServices({ kind }: { kind: ModuleKind }) {
  const dashboard = useOwnerDashboard(true, true); const { revision, refresh } = useRevision(); const { user } = useAuth();
  const id = dashboard.selected?.id || null;
  return <ServicesPage key={`${user?.id}:${kind}`} kind={kind} owner stay={null} propertyId={id} propertyName={dashboard.selected?.name || ''} scopeLoading={dashboard.loading} scopeError={dashboard.error} revision={revision} refresh={refresh}
    selector={<div className="pv-toolbar"><label>Property<select value={id || ''} onChange={(e) => dashboard.select(e.target.value)}><option value="" disabled>Select property</option>{dashboard.approved.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      {dashboard.total > 20 && <Pager page={dashboard.page} total={dashboard.total} loading={dashboard.loading} change={dashboard.setPage} />}
      {dashboard.error && <button className="pv-secondary" onClick={dashboard.retry}>Retry properties</button>}
    </div>} />;
}
function Pager({ page, total, loading, change }: { page: number; total: number; loading: boolean; change: (page: number) => void }) {
  return <div className="pv-pagination"><button type="button" className="pv-secondary" disabled={loading || page === 0} onClick={() => change(page - 1)}>Previous</button><span>{page + 1}</span><button type="button" className="pv-secondary" disabled={loading || (page + 1) * 20 >= total} onClick={() => change(page + 1)}>Next</button></div>;
}
function statusLabel(status: string) {
  return ({
    ALL: 'All',
    PENDING: 'Pending Approval',
    APPROVED: 'Approved',
    REJECTED: 'Rejected',
    CHECKED_IN: 'Inside PG',
    CHECKED_OUT: 'Exited',
    EXPIRED: 'Expired',
    CANCELLED: 'Cancelled',
    REVOKED: 'Revoked',
  } as Record<string, string>)[status] || status.replaceAll('_', ' ');
}
function Badge({ record }: { record: ServiceRecord }) { const state = stateOf(record); return <span className={`pv-status ${state}`}>{statusLabel(state)}</span>; }
function heading(kind: ModuleKind, owner: boolean) { return kind === 'PARCEL' ? owner ? 'Parcels Management' : 'My Parcels' : owner ? 'Visitor Management' : 'My Visitors'; }
function visitorVerificationError(failure: unknown) {
  const message = failure instanceof Error ? failure.message : 'Unknown verification error.';
  const normalized = message.toLowerCase();
  if (normalized.includes('invalid visitor qr') || normalized.includes('invalid credential') || normalized.includes('signature') || normalized.includes('qr does not match')) {
    return 'Invalid visitor QR code. Please scan a valid PGBuddy visitor pass.';
  }
  if (normalized.includes('another property') || normalized.includes('belongs to a different property')) {
    return 'This visitor pass belongs to another PG.';
  }
  if (normalized.includes('visit window') || normalized.includes('not yet valid')) {
    return 'This visitor pass is not yet valid. Please check the approved visit timings.';
  }
  if (normalized.includes('expired, revoked, cancelled') || normalized.includes('already used')) {
    return 'This visitor pass is no longer valid. It may have expired, been rejected, already been used, cancelled, revoked, or the host tenant may no longer be staying at this PG.';
  }
  if (normalized.includes('owner required') || normalized.includes('unauthorized') || normalized.includes('not authorized')) {
    return 'You are not authorized to verify visitor passes for the selected PG.';
  }
  if (normalized.includes('failed to fetch') || normalized.includes('network') || normalized.includes('fetch')) {
    return 'Network error while verifying the visitor pass. Check your connection and try again.';
  }
  return `Visitor pass verification failed: ${message}`;
}
function ServicesPage({ kind, owner, stay, propertyId, propertyName, scopeLoading, scopeError, selector, revision, refresh }: {
  kind: ModuleKind; owner: boolean; stay: Stay | null; propertyId: string | null; propertyName: string; scopeLoading: boolean; scopeError: string; selector?: React.ReactNode; revision: number; refresh: () => void;
}) {
  const { recordId } = useParams(); const location = useLocation(); const navigate = useNavigate();
  const base = `/${owner ? 'owner' : 'tenant'}/${kind === 'PARCEL' ? 'parcels' : 'visitors'}`;
  const [status, setStatus] = useState('ALL'); const [search, setSearch] = useState(''); const [query, setQuery] = useState(''); const [date, setDate] = useState(''); const [page, setPage] = useState(0);
  const [data, setData] = useState<ServicePage | null>(null); const [record, setRecord] = useState<ServiceRecord | null>(null);
  const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [message, setMessage] = useState('');
  const [form, setForm] = useState(false); const [scan, setScan] = useState(false); const [verified, setVerified] = useState<{record: ServiceRecord; credential: string} | null>(null); const [verifying, setVerifying] = useState(false);
  const isPass = !owner && kind === 'VISITOR' && location.pathname.endsWith('/pass');
  useEffect(() => { const timer = setTimeout(() => { setQuery(search.trim()); setPage(0); }, 300); return () => clearTimeout(timer); }, [search]);
  useEffect(() => { setPage(0); setVerified(null); setScan(false); setError(''); setMessage(''); }, [propertyId]);
  useEffect(() => {
    let active = true; setLoading(true); setError(''); setRecord(null);
    if (!recordId && owner && !propertyId) { setData(null); setLoading(false); return; }
    const work = recordId ? pvApi.detail(kind, recordId).then((value) => { if (active) setRecord(value); }) : pvApi.list(kind, owner ? propertyId : null, status, query, date, page).then((value) => { if (active) setData(value); });
    void work.catch((failure: unknown) => { if (active) { setData(null); setError(failure instanceof Error ? failure.message : 'Unable to load records.'); } }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [kind, owner, propertyId, recordId, status, query, date, page, revision]);
  const open = (item: ServiceRecord, pass = false) => { setMessage(''); setForm(false); navigate(`${base}/${item.id}${pass ? '/pass' : ''}`); };
  const updated = (item: ServiceRecord) => {
    setRecord(item);
    setVerified((current) => current?.record.id === item.id ? { ...current, record: item, credential: item.status === 'CHECKED_IN' || item.status === 'CHECKED_OUT' ? '' : current.credential } : null);
    setMessage(item.status === 'CHECKED_IN'
      ? 'Visitor entry recorded successfully.'
      : item.status === 'CHECKED_OUT'
        ? 'Visitor exit recorded successfully.'
        : 'Saved successfully.');
    refresh();
  };
  async function verify(credential: string) {
    if (!credential.startsWith('pgbuddy-visitor:v1:')) {
      setError('Invalid visitor QR code. Please scan a valid PGBuddy visitor pass.');
      return;
    }
    if (!propertyId || verifying) return;
    setVerifying(true); setError(''); setVerified(null);
    try { const item = await pvApi.verify(propertyId, credential); setVerified({ record: item, credential }); }
    catch (failure) { setError(visitorVerificationError(failure)); }
    finally { setVerifying(false); }
  }
  const filters = kind === 'PARCEL' ? owner ? ['ALL','EXPECTED','RECEIVED','COLLECTED','CANCELLED'] : ['ALL','EXPECTED','RECEIVED','HISTORY'] : owner ? ['ALL','PENDING','APPROVED','REJECTED','CHECKED_IN','CHECKED_OUT','EXPIRED','CANCELLED','REVOKED'] : ['ALL','PENDING','APPROVED','HISTORY'];
  const summary = kind === 'PARCEL' ? owner ? [['EXPECTED','Expected'],['RECEIVED','Received'],['RECEIVED','Awaiting Collection'],['COLLECTED','Collected']] : [['EXPECTED','Expected'],['RECEIVED','Received'],['COLLECTED','Collected']] : owner ? [['PENDING','Pending Approval'],['APPROVED','Approved'],['CHECKED_IN','Inside PG'],['CHECKED_OUT','Exited']] : [['PENDING','Pending'],['APPROVED','Approved'],['REJECTED','Rejected']];
  const title = scan ? verified ? 'Visitor Verification' : 'Scan Visitor QR' : form ? kind === 'PARCEL' ? owner ? 'Add Received Parcel' : 'New Parcel Request' : 'Request Visitor Pass' : recordId ? isPass ? 'Visitor Entry Pass' : kind === 'PARCEL' ? 'Parcel Details' : 'Visitor Details' : heading(kind, owner);
  return <section className="pv-page">
    <header className="pv-header"><div><span className="pv-brand">PG BUDDY</span><h1>{title}</h1><p>{kind === 'PARCEL' ? 'Manage parcel deliveries with your PG.' : 'Request and manage visitor entry passes.'}</p></div>{kind === 'PARCEL' ? <Package size={38} /> : <Users size={38} />}</header>
    <div className="pv-content">
      {(form || recordId || scan) && <button className="pv-secondary justify-self-start" onClick={() => { setForm(false); setScan(false); setVerified(null); navigate(base); }}><ArrowLeft size={17} />Back</button>}
      {message && <p role="status" className="pv-info">{message}</p>}
      {(error || scopeError) && <div role="alert" className="pv-error">{error || scopeError}<button className="ml-3 underline" onClick={refresh}>Retry</button></div>}
      {form ? <RequestForm kind={kind} owner={owner} stay={stay} propertyId={propertyId} propertyName={propertyName} onCancel={() => setForm(false)} onSaved={(item) => { setMessage('Request saved successfully.'); refresh(); open(item); }} />
        : scan ? <div className="pv-detail">
          {!propertyId ? <div className="pv-info"><strong>Select a property first.</strong><p>Go back and select one of your eligible PG properties before scanning a visitor pass.</p></div>
            : verified ? <>
              {stateOf(verified.record) === 'APPROVED'
                ? <p className="pv-valid-pass"><CheckCircle size={21} /> Valid Visitor Pass · Verify the visitor's identity before entry.</p>
                : <p className="pv-info"><CheckCircle size={21} className="inline mr-2 text-green-600" />{stateOf(verified.record) === 'CHECKED_IN' ? 'Visitor is inside the PG.' : 'Visitor visit completed.'}</p>}
              <RecordDetails record={verified.record} kind="VISITOR" owner onUpdated={updated} credential={verified.credential} onPass={() => undefined} />
              <button type="button" className="pv-secondary justify-self-start" onClick={() => { setVerified(null); setError(''); setMessage(''); }}>
                Cancel / Scan Again
              </button>
            </> : <>
              <VisitorScanner busy={verifying} onScan={(value) => void verify(value)} />
            </>}
        </div>
        : recordId ? loading ? <div className="pv-loading" role="status" aria-label="Loading details" /> : record ? isPass ? <VisitorPass id={record.id} revision={revision} /> : <RecordDetails record={record} kind={kind} owner={owner} onUpdated={updated} onPass={() => open(record, true)} /> : null
        : <>
          {owner && selector}
          <div className="pv-toolbar">
            {(kind === 'PARCEL' || !owner) && <button className="pv-primary" disabled={scopeLoading || (owner ? !propertyId : !stay)} onClick={() => setForm(true)}><Plus size={20} />{kind === 'PARCEL' ? owner ? 'Add Received Parcel' : 'New Parcel Request' : 'Request Visitor Pass'}</button>}
            {kind === 'VISITOR' && owner && <button className="pv-primary" disabled={scopeLoading} onClick={() => {
              if (!propertyId) { setError('Select an eligible property before scanning a visitor pass.'); return; }
              setError(''); setMessage(''); setVerified(null); setScan(true);
            }}><ScanLine size={20} />Scan Visitor QR</button>}
            <button className="pv-secondary" disabled={loading} onClick={refresh}><RefreshCw size={17} />Refresh</button>
          </div>
          {!owner && !scopeLoading && !stay && !scopeError && <p className="pv-info">An active PG stay is required for new requests. Your previous records remain available.</p>}
          <div className={`pv-summary ${owner ? 'is-owner' : ''}`}>{summary.map(([key, label], index) => <article key={`${key}-${index}`}><CheckCircle2 size={21} className="text-green-600" /><strong>{loading ? '—' : data?.summary[key] ?? 0}</strong><span>{label}</span></article>)}</div>
          <div className="pv-toolbar"><label>Search<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={kind === 'PARCEL' ? 'Platform, parcel or tenant' : 'Visitor or tenant name'} maxLength={120} /></label>{owner && kind === 'VISITOR' && <label>Visit date (IST)<input type="date" value={date} onChange={(e) => { setDate(e.target.value); setPage(0); }} /></label>}</div>
          <div className="pv-tabs" aria-label="Status filters">{filters.map((value) => <button key={value} aria-pressed={status === value} onClick={() => { setStatus(value); setPage(0); }}>{statusLabel(value)}</button>)}</div>
          {loading ? <div className="pv-grid">{[1,2,3].map((n) => <div key={n} className="pv-loading" role="status" aria-label="Loading records" />)}</div> : !data?.items.length ? <div className="pv-empty">{owner && !propertyId ? 'Select a property to view records.' : 'No records match these filters.'}</div> : <>
            <div className={`pv-grid ${owner ? 'pv-mobile-only' : ''}`}>{data.items.map((item) => <ServiceCard key={item.id} record={item} kind={kind} owner={owner} onOpen={() => open(item)} onPass={() => open(item, true)} />)}</div>
            {owner && <div className="pv-table-wrap pv-desktop-only"><table className="pv-desktop-table"><thead><tr><th>{kind === 'PARCEL' ? 'Parcel' : 'Visitor'}</th><th>Tenant / Room</th><th>Timing</th><th>Status</th><th>Action</th></tr></thead><tbody>{data.items.map((item) => <tr key={item.id}><td><strong>{kind === 'PARCEL' ? item.custom_platform || item.platform : item.visitor_name}</strong><p>{kind === 'PARCEL' ? item.description : item.relationship}</p><small>{item.reference}</small></td><td>{item.tenant_name}<p>Room {item.room_number || '—'}</p><p>{item.property_name}</p></td><td>{kind === 'PARCEL' ? item.received_at ? displayTime(item.received_at) : displayDate(item.expected_date) : <>{displayTime(item.arrival_at)}<br />to {displayTime(item.departure_at)}</>}</td><td><Badge record={item} />{item.overstay && <p className="pv-error">Overstay</p>}</td><td><button className="pv-secondary" onClick={() => open(item)}>View details</button></td></tr>)}</tbody></table></div>}
            <Pager page={page} total={data.totalCount} loading={loading} change={setPage} />
          </>}
        </>}
    </div>
  </section>;
}
function ServiceCard({ record: r, kind, owner, onOpen, onPass }: {record: ServiceRecord; kind: ModuleKind; owner: boolean; onOpen: () => void; onPass: () => void}) {
  return <article className="pv-card"><div className="pv-card-top"><span className="pv-avatar">{kind === 'PARCEL' ? <Package size={24} /> : r.visitor_name?.split(' ').map((n) => n[0]).slice(0,2).join('')}</span><div><h2>{kind === 'PARCEL' ? r.custom_platform || r.platform : r.visitor_name}</h2><p>{kind === 'PARCEL' ? r.description : r.relationship}</p></div><Badge record={r} /></div>
    {owner && <p>{r.tenant_name} · Room {r.room_number || '—'} · {r.property_name}</p>}
    <p className="flex items-center gap-2"><CalendarDays size={15} />{kind === 'PARCEL' ? r.collected_at ? displayTime(r.collected_at) : r.received_at ? displayTime(r.received_at) : displayDate(r.expected_date) : displayTime(r.arrival_at)}</p>
    {kind === 'VISITOR' && <p><Clock3 size={15} className="inline mr-2" />Until {displayTime(r.departure_at)} IST</p>}
    {r.tracking_id && <p className="pv-muted">Tracking: {r.tracking_id}</p>}{r.purpose && <p>{r.purpose}</p>}
    {r.rejection_reason ? <p className="pv-error">Rejection reason: {r.rejection_reason}</p> : r.overstay ? <p className="pv-error">Overstay · Visitor remains checked in.</p> : <p className="pv-info">{r.owner_note || (kind === 'PARCEL' ? r.status === 'RECEIVED' ? 'Received by PG owner. Ready for collection.' : r.status === 'EXPECTED' ? 'Owner has been informed.' : r.status === 'COLLECTED' ? 'Parcel handed over successfully.' : 'Request cancelled.' : stateOf(r) === 'PENDING' ? 'Waiting for PG owner approval.' : `Pass status: ${statusLabel(stateOf(r))}`)}</p>}
    <div className="pv-actions"><button className="pv-secondary" onClick={onOpen}>View Details<ChevronRight size={17} /></button>{!owner && kind === 'VISITOR' && stateOf(r) === 'APPROVED' && <button className="pv-primary" onClick={onPass}>View QR Pass</button>}</div>
  </article>;
}


function VisitorRules({ rules }: { rules?: Record<string, unknown> }) {
  const timing = rules?.timing && typeof rules.timing === 'object' ? rules.timing as Record<string, unknown> : null;
  const mode = timing?.timing_mode;
  const schedule = timing?.schedule && typeof timing.schedule === 'object' ? timing.schedule as Record<string, unknown> : {};
  const custom = Array.isArray(rules?.customRules) ? rules.customRules : [];
  return <div className="pv-info"><strong>Property visitor rules</strong>
    <p>{String(rules?.visitorPolicy || 'No explicit visitor policy recorded. Owner approval is required.').replaceAll('_',' ')}</p>
    <p>Overnight: {String(rules?.overnightPolicy || 'Not configured').replaceAll('_',' ')}</p>
    {mode === 'FIXED_HOURS' ? <p>Visiting hours: {String(timing?.start_time).slice(0,5)} to {String(timing?.end_time).slice(0,5)} IST</p>
      : mode === 'AVAILABLE_24_HOURS' ? <p>Visitor timings: 24 hours, subject to owner approval.</p>
      : mode === 'CUSTOM' ? <ul>{Object.entries(schedule).map(([day,value]) => {
        const slot = value as {available?: boolean; start?: string; end?: string};
        return <li key={day}>{day.toUpperCase()}: {slot.available ? `${slot.start || 'Unconfigured'} to ${slot.end || 'Unconfigured'}` : 'Unavailable'}</li>;
      })}</ul> : <p>Visitor timings are not configured. Review the property rules before approving.</p>}
    {custom.map((rule,index) => <p key={index}>{typeof rule === 'string' ? rule : String((rule as Record<string, unknown>)?.description || (rule as Record<string, unknown>)?.text || '')}</p>)}
  </div>;
}

function VisitorHistory({ events }: { events: ServiceRecord['events'] }) {
  const labels: Record<string, string> = {
    REQUEST_CREATED: 'Request submitted',
    REQUEST_APPROVED: 'Pass approved',
    REQUEST_REJECTED: 'Request rejected',
    CHECKED_IN: 'Visitor checked in',
    CHECKED_OUT: 'Visitor checked out',
    REQUEST_CANCELLED: 'Request cancelled',
    PASS_REVOKED: 'Pass revoked',
    HOST_STAY_ENDED: 'Host stay ended',
  };
  return <section className="pv-card">
    <h3 className="mb-5">Visitor History</h3>
    {events.length ? <ol className="pv-timeline">{events.map((event) => {
      const reason = event.detail.reason;
      return <li className="done" key={event.id}>
        <strong>{labels[event.event] || event.event.replaceAll('_', ' ')}</strong>
        <p>{displayTime(event.occurred_at)} IST</p>
        {typeof reason === 'string' && reason && <p>{reason}</p>}
      </li>;
    })}</ol> : <p className="pv-muted">No visitor history is available.</p>}
  </section>;
}

function VisitorPortrait({ id, name }: { id?: string; name?: string }) {
  const [url, setUrl] = useState(''); const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setUrl(''); setError('');
    if (id) void visitorMedia<{url: string}>('read', { mediaId: id })
      .then((r) => { if (active) setUrl(r.url); })
      .catch(() => { if (active) setError('Private photo is unavailable.'); });
    return () => { active = false; };
  }, [id]);
  const initials = name?.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('');
  return url
    ? <img className="pv-photo" src={url} alt={`${name || 'Visitor'} private photo`} onError={() => { setUrl(''); setError('Private photo link expired.'); }} />
    : <div className="pv-photo-fallback"><span className="pv-avatar" aria-label="Default visitor avatar">{initials || <UserRound size={25} />}</span><div><strong>{name || 'Visitor'}</strong><p className="pv-muted">{error || (id ? 'Loading private photo…' : 'No visitor photo provided.')}</p></div></div>;
}
function RecordDetails({ record: r, kind, owner, onUpdated, onPass, credential }: { record: ServiceRecord; kind: ModuleKind; owner: boolean; onUpdated: (record: ServiceRecord) => void; onPass: () => void; credential?: string }) {
  const [action, setAction] = useState(''); const [note, setNote] = useState(''); const [receivedAt, setReceivedAt] = useState(istInputNow()); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const key = useRef(crypto.randomUUID()); const lock = useRef(false);
  useEffect(() => { setAction(''); setNote(''); setError(''); key.current = crypto.randomUUID(); }, [r.id, r.updated_at]);
  const actions = kind === 'PARCEL' ? owner ? r.status === 'EXPECTED' ? [['RECEIVE','Mark as Received']] : r.status === 'RECEIVED' ? [['COLLECT','Mark as Collected']] : [] : r.status === 'EXPECTED' && r.source === 'TENANT' ? [['CANCEL','Cancel Request']] : []
    : owner ? stateOf(r) === 'PENDING' ? [['APPROVE','Approve'],['REJECT','Reject']] : stateOf(r) === 'APPROVED' ? [...(credential ? [['CHECK_IN','Confirm Entry']] : []),['REVOKE','Revoke Pass']] : r.status === 'CHECKED_IN' ? [['CHECK_OUT','Confirm Exit']] : [] : r.status === 'PENDING' ? [['CANCEL','Cancel Request']] : [];
  const actionTitle = action === 'CHECK_IN' ? 'Confirm Entry' : action === 'CHECK_OUT' ? 'Confirm Exit' : action.replaceAll('_', ' ').toLowerCase();
  async function submit() {
    if (lock.current) return; lock.current = true; setBusy(true); setError('');
    try { const item = await pvApi.transition(kind, r.id, action, key.current, note, action === 'RECEIVE' ? `${receivedAt}:00+05:30` : undefined, credential); setAction(''); onUpdated(item); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Unable to save status.'); }
    finally { setBusy(false); lock.current = false; }
  }
  const fields = kind === 'PARCEL' ? { 'Parcel ID': r.reference, Platform: r.custom_platform || r.platform, Description: r.description, 'Expected delivery': displayDate(r.expected_date), 'Tracking ID': r.tracking_id, 'Received (IST)': displayTime(r.received_at), 'Received by': r.received_by_name, 'Collected (IST)': displayTime(r.collected_at) }
    : { 'Visitor pass number': r.reference, Visitor: r.visitor_name, Mobile: r.visitor_mobile, Relationship: r.relationship, 'Visit date': displayDate(r.arrival_at?.slice(0, 10)), 'Approved arrival (IST)': displayTime(r.arrival_at), 'Approved departure (IST)': displayTime(r.departure_at), Purpose: r.purpose, Status: statusLabel(stateOf(r)), 'Approved at (IST)': displayTime(r.approved_at), ...(r.approved_by_name ? { 'Approved by': r.approved_by_name } : {}), 'Actual entry time (IST)': displayTime(r.checked_in_at), 'Actual exit time (IST)': displayTime(r.checked_out_at) };
  return <div className="pv-detail"><div className="pv-card"><div className="flex items-center justify-between gap-3"><h2>{kind === 'PARCEL' ? r.custom_platform || r.platform : r.visitor_name}</h2><Badge record={r} /></div>{kind === 'VISITOR' && <VisitorPortrait id={r.photo_id} name={r.visitor_name} />}<dl className="pv-details">{Object.entries({ ...fields, 'Host tenant': r.tenant_name, Property: r.property_name, ...(kind === 'VISITOR' ? { Floor: r.floor_name || 'Unavailable in visitor details', 'Sharing type': r.sharing_type || 'Unavailable in visitor details' } : {}), Room: r.room_number }).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value || '—'}</dd></div>)}</dl></div>
    {r.rejection_reason && <p className="pv-error">Rejection reason: {r.rejection_reason}</p>}{r.revocation_reason && <p className="pv-info">Revocation: {r.revocation_reason.replaceAll('_',' ')}</p>}{r.overstay && <p className="pv-error">Overstay · Record the visitor's actual departure when they leave.</p>}
    {kind === 'VISITOR' && owner && <VisitorRules rules={r.rules} />}
    {kind === 'VISITOR' && <VisitorHistory events={r.events} />}
    {kind === 'PARCEL' && <div className="pv-card"><h3 className="mb-5">Parcel Status</h3><ol className="pv-timeline">{(r.source === 'TENANT' ? [['Request Sent',r.created_at],['Parcel Received',r.received_at],['Collected',r.collected_at]] : [['Parcel Received',r.received_at],['Collected',r.collected_at]]).map(([label, time]) => <li className={time ? 'done' : ''} key={label}><strong>{label}</strong><p>{time ? `${displayTime(time)} IST` : r.status === 'CANCELLED' ? 'Cancelled' : 'Pending'}</p></li>)}</ol></div>}
    {r.owner_note && <p className="pv-info"><strong>Owner Note</strong><br />{r.owner_note}</p>}{r.instructions && <p className="pv-info"><strong>Tenant Instructions</strong><br />{r.instructions}</p>}{r.handover_note && <p className="pv-info"><strong>Handover Note</strong><br />{r.handover_note}</p>}
    {!owner && kind === 'VISITOR' && stateOf(r) === 'APPROVED' && <button className="pv-primary" onClick={onPass}>View QR Pass</button>}
    {owner && kind === 'VISITOR' && stateOf(r) === 'APPROVED' && !credential && <p className="pv-info">Use Scan Visitor QR from the Visitors page to verify the credential before check-in.</p>}
    {!action && <div className="pv-actions">{actions.map(([value,label]) => <button key={value} className={value === 'REJECT' || value === 'CANCEL' || value === 'REVOKE' ? 'pv-secondary' : 'pv-primary'} onClick={() => { key.current = crypto.randomUUID(); setReceivedAt(istInputNow()); setAction(value); }}>{label}</button>)}</div>}
    {action && <form className="pv-confirm" onSubmit={(e) => { e.preventDefault(); void submit(); }}><strong>{actionTitle}</strong><p>{r.tenant_name} · {r.reference}</p>
      {action === 'RECEIVE' && <label>Receipt date and time (IST)<input required type="datetime-local" value={receivedAt} onChange={(e) => setReceivedAt(e.target.value)} disabled={busy} /></label>}
      {['REJECT','REVOKE','RECEIVE','COLLECT'].includes(action) && <label>{['REJECT','REVOKE'].includes(action) ? 'Reason *' : 'Owner note (optional)'}<textarea value={note} minLength={['REJECT','REVOKE'].includes(action) ? 3 : undefined} required={['REJECT','REVOKE'].includes(action)} maxLength={2000} disabled={busy} onChange={(e) => setNote(e.target.value)} /></label>}
      {error && <p className="pv-error" role="alert">{error}</p>}<div className="pv-actions"><button type="button" className="pv-secondary" disabled={busy} onClick={() => setAction('')}>Back</button><button className="pv-primary" disabled={busy}>{busy ? action === 'CHECK_IN' ? 'Recording entry...' : action === 'CHECK_OUT' ? 'Recording exit...' : 'Saving...' : 'Confirm'}</button></div></form>}
  </div>;
}

function RequestForm({ kind, owner, stay, propertyId, propertyName, onCancel, onSaved }: { kind: ModuleKind; owner: boolean; stay: Stay | null; propertyId: string | null; propertyName: string; onCancel: () => void; onSaved: (record: ServiceRecord) => void }) {
  const [values, setValues] = useState<Record<string,string>>({ platform:'Amazon',relationship:'Friend',expected_date:istDate(),visit_date:istDate(),arrival:'10:00',departure:'12:00',received_at:istInputNow() });
  const [tenantId, setTenantId] = useState(''); const [tenantSearch, setTenantSearch] = useState(''); const [tenantPage, setTenantPage] = useState(0); const [tenants, setTenants] = useState<{items: TenantOption[]; totalCount: number}>({items:[],totalCount:0}); const [tenantLoading, setTenantLoading] = useState(false);
  const [busy, setBusy] = useState(false); const [photoBusy, setPhotoBusy] = useState(false); const [error, setError] = useState(''); const [photoId, setPhotoId] = useState(''); const [photoName, setPhotoName] = useState('');
  const key = useRef(crypto.randomUUID()); const lock = useRef(false); const photoReserved = useRef('');
  useEffect(() => {
    if (!owner || !propertyId) return;
    let active = true; setTenantLoading(true);
    const timer = setTimeout(() => { void pvApi.tenants(propertyId,tenantSearch,tenantPage).then((result) => { if (active) setTenants(result); }).catch((failure: unknown) => { if (active) setError(failure instanceof Error ? failure.message : 'Unable to load tenants.'); }).finally(() => { if (active) setTenantLoading(false); }); },250);
    return () => { active = false; clearTimeout(timer); };
  },[owner,propertyId,tenantSearch,tenantPage]);
  const change = (name: string, value: string) => setValues((old) => ({...old,[name]:value}));
  const field = (name: string, label: string, type='text', required=false, maxLength=150) => <label>{label}{required && ' *'}<input name={name} type={type} required={required} maxLength={maxLength} disabled={busy || photoBusy} value={values[name] || ''} onChange={(e) => change(name,e.target.value)} /></label>;
  async function pick(file?: File) {
    if (!file || photoBusy) return;
    setPhotoBusy(true); setError('');
    try {
      if (photoReserved.current) await visitorMedia('remove',{mediaId:photoReserved.current});
      setPhotoId(''); photoReserved.current='';
      const id=await uploadVisitorPhoto(file,crypto.randomUUID(),(id) => {photoReserved.current=id;});
      setPhotoId(id); setPhotoName(file.name);
    } catch(failure) { setError(failure instanceof Error?failure.message:'Photo upload failed.'); }
    finally { setPhotoBusy(false); }
  }
  async function cancel() {
    if (photoReserved.current) { try { await visitorMedia('remove',{mediaId:photoReserved.current}); } catch { /* Configured orphan cleanup handles interrupted drafts. */ } }
    onCancel();
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault(); if(lock.current || photoBusy)return; lock.current=true;setBusy(true);setError('');
    try {
      let data: Record<string,unknown>;
      if(kind==='PARCEL') data={platform:values.platform,custom_platform:values.platform==='Other'?values.custom_platform:null,description:values.description,expected_date:owner?null:values.expected_date,tracking_id:values.tracking_id||null,instructions:owner?null:values.instructions||null,owner_note:owner?values.owner_note||null:null,...(owner?{received_at:`${values.received_at}:00+05:30`}:{})};
      else {
        if(values.departure<=values.arrival)throw new Error('Departure must be later than arrival.');
        const mobile=(values.visitor_mobile||'').replace(/[\s()-]/g,'');
        data={visitor_name:values.visitor_name,visitor_mobile:mobile.startsWith('+91')?mobile:`+91${mobile}`,relationship:values.relationship,purpose:values.purpose,arrival_at:`${values.visit_date}T${values.arrival}:00+05:30`,departure_at:`${values.visit_date}T${values.departure}:00+05:30`,photo_id:photoId||null};
      }
      const item=await pvApi.create(kind,data,key.current,owner?tenantId:undefined); photoReserved.current=''; onSaved(item);
    }catch(failure){setError(failure instanceof Error?failure.message:'Unable to submit.');}finally{setBusy(false);lock.current=false;}
  }
  return <form className="pv-form" onSubmit={(event)=>void submit(event)}>
    <div className="pv-info"><Info size={18} className="inline mr-2" />{kind==='PARCEL'?owner?'Record a parcel received for an active tenant.':'Inform your PG owner about an upcoming delivery when you are unavailable to receive it.':'Submit visitor details. A QR pass will be available only after owner approval and timing validation.'}</div>
    {owner&&<><label>Find active tenant<input value={tenantSearch} onChange={(e)=>{setTenantSearch(e.target.value);setTenantPage(0);}} maxLength={120} /></label><label>Tenant *<select required value={tenantId} disabled={tenantLoading||busy} onChange={(e)=>setTenantId(e.target.value)}><option value="">Select tenant</option>{tenants.items.map((t)=><option key={t.id} value={t.id}>{t.full_name} · Room {t.room_number||'—'}</option>)}</select></label>{tenantLoading&&<p role="status">Loading tenants...</p>}{tenants.totalCount>20&&<Pager page={tenantPage} total={tenants.totalCount} loading={tenantLoading} change={setTenantPage}/>}</>}
    {kind==='PARCEL'?<><label>Delivery Platform *<select required disabled={busy} value={values.platform} onChange={(e)=>change('platform',e.target.value)}>{['Amazon','Flipkart','Meesho','Myntra','Ajio','Courier','Other'].map((p)=><option key={p}>{p}</option>)}</select></label>{values.platform==='Other'&&field('custom_platform','Custom platform','text',true,80)}
      {field('description','Parcel Description','text',true,500)}{owner?field('received_at','Received date and time (IST)','datetime-local',true):field('expected_date','Expected Delivery Date','date',true)}{field('tracking_id','Tracking / Order ID (Optional)')}
      <label>{owner?'Owner Note':'Instructions for PG Owner'}<textarea disabled={busy} maxLength={2000} value={values[owner?'owner_note':'instructions']||''} onChange={(e)=>change(owner?'owner_note':'instructions',e.target.value)} /></label>
    </>:<>{field('visitor_name','Visitor Full Name','text',true,120)}{field('visitor_mobile','Phone Number','tel',true,20)}<label>Relationship *<select required disabled={busy} value={values.relationship} onChange={(e)=>change('relationship',e.target.value)}>{['Friend','Father','Mother','Brother','Sister','Relative','Colleague','Other'].map((v)=><option key={v}>{v}</option>)}</select></label>
      {field('visit_date','Visit Date','date',true)}<div className="pv-two">{field('arrival','Arrival Time (IST)','time',true)}{field('departure','Departure Time (IST)','time',true)}</div><label>Purpose of Visit *<textarea required minLength={2} maxLength={2000} disabled={busy} value={values.purpose||''} onChange={(e)=>change('purpose',e.target.value)}/></label>
      <div className="pv-upload"><strong>Visitor Photo (Optional)</strong><label>Capture photo<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={photoBusy||busy} onChange={(e)=>void pick(e.target.files?.[0])}/></label><label>Upload from device<input type="file" accept="image/jpeg,image/png,image/webp" disabled={photoBusy||busy} onChange={(e)=>void pick(e.target.files?.[0])}/></label><p className="pv-muted">Private JPEG, PNG or WebP · Up to 5 MB · Original file retained</p>{photoBusy?<p role="status">Uploading and verifying photo...</p>:photoId&&<p className="pv-info">Verified: {photoName}</p>}</div>
    </>}
    <div className="pv-info"><strong>Current PG</strong><p>{propertyName||stay?.property_name}</p><p>Room {owner?tenants.items.find((t)=>t.id===tenantId)?.room_number||'—':stay?.room_number||'—'}</p></div>
    {error&&<p role="alert" className="pv-error">{error}</p>}
    <footer className="pv-form-footer"><button type="button" className="pv-secondary" disabled={busy||photoBusy} onClick={()=>void cancel()}>Cancel</button><button className="pv-primary" disabled={busy||photoBusy||(owner?!tenantId:!stay)}>{busy?'Saving...':kind==='PARCEL'?owner?'Save Received Parcel':'Send Request to Owner':'Submit Visitor Request'}</button></footer>
  </form>;
}
