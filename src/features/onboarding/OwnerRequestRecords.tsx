import React from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowLeftRight, BedDouble, Building2, CalendarDays, ChevronRight, Eye, MoreHorizontal, Pencil, Wallet } from 'lucide-react';
import { ANIMATION_TIMING } from '../../components/ui/AnimationAndSkeleton';
import { CurrentRentDisplay } from '../../components/ui/CurrentRentDisplay';
import { HomeSection, HomeText } from '../../pages/tenant/tenantHomeMotion';
import { currentStayTerms, inr, OnboardingRow } from './onboardingApi';

export type RequestView = 'cards' | 'table';
type Props = {
  rows: OnboardingRow[];
  view: RequestView;
  onEditRent: (row: OnboardingRow) => void;
  onTransfer: (row: OnboardingRow) => void;
  onNavigate: (event: React.MouseEvent<HTMLAnchorElement>, destination: string) => void;
};
const label = (value: string | null | undefined) => value ? value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) : '—';
const initials = (name: string) => name.trim().split(/\s+/).map(word => word[0]).join('').slice(0, 2).toUpperCase() || 'PG';
const date = (value: string) => value ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00+05:30` : value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : 'Not selected';
const href = (row: OnboardingRow) => `/owner/tenant-onboarding/${row.id}`;
const badge = (row: OnboardingRow) => <span className={`on-status on-status-${row.status.toLowerCase().replaceAll('_', '-')}`}>{label(row.status)}</span>;
const currentTerms = (row: OnboardingRow) => currentStayTerms(row.terms, row.stayId ? {
  baseRent: row.baseRent ?? null,
  agreedRent: row.agreedRent ?? null,
  stayType: row.currentStayType ?? null,
} : null);
const rentDisplay = (row: OnboardingRow) => row.stayId
  ? <CurrentRentDisplay baseRent={row.baseRent} agreedRent={row.agreedRent} stayType={row.currentStayType} />
  : row.terms ? inr(row.terms.agreedRent) : '—';

export function OwnerRequestRecords({ rows, view, onEditRent, onTransfer, onNavigate }: Props) {
  const reduced = useReducedMotion();
  const duration = reduced ? 0 : ANIMATION_TIMING.card / 1000;
  const viewLink = (row: OnboardingRow, iconOnly = false) => <Link to={href(row)} onClick={event => onNavigate(event, href(row))}
    className="owner-record-view" aria-label={iconOnly ? `View details: ${row.fullName || 'Tenant'}` : undefined}>
    {iconOnly ? <Eye size={17} /> : <>View<ChevronRight size={15} /></>}
  </Link>;
  const review = (row: OnboardingRow) => <Link className="owner-record-review" to={`${href(row)}?review=1`} aria-label={`Review request: ${row.fullName || 'Tenant'}`} onClick={event => onNavigate(event, `${href(row)}?review=1`)}>Review</Link>;

  return <motion.div className="owner-request-view" key={view} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration }}>
    {view === 'cards' ? <div className="owner-onboarding-card-grid">
      <AnimatePresence initial={false}>
        {rows.map((row, index) => <motion.div key={row.id} layout="position" className="owner-request-record-wrap" exit={{ opacity: 0, height: 0 }} transition={{ duration }}>
          <HomeSection delay={Math.min(index, 7) * 65} className={`on-panel owner-tenant-card is-${row.status.toLowerCase()} ${row.stayStatus === 'ENDED' ? 'is-ended' : ''}`} style={{ '--slide-x': index % 2 ? '10px' : '-10px' } as React.CSSProperties}>
            <div className="owner-tenant-card-heading">
              <span className="on-avatar" aria-hidden="true">{initials(row.fullName)}</span>
              <div className="owner-tenant-card-name"><h2><HomeText>{row.fullName || 'Tenant'}</HomeText></h2>{row.mobile && <p>{row.mobile}</p>}{badge(row)}</div>
            </div>
            <p className="owner-tenant-property"><Building2 size={15} />{row.propertyName || 'Property unavailable'}</p>
            <div className="owner-tenant-facts">
              <span><CalendarDays size={14} />{row.joiningDate ? date(row.joiningDate) : 'Joining date not selected'}</span>
              <span><BedDouble size={14} />{row.terms?.sharingName || 'Sharing not selected'} · {label(row.stayType)}</span>
              {row.terms && <span><BedDouble size={14} />{row.terms.floorName} · Room {row.terms.roomNumber} · Bed {row.terms.bedLabel}</span>}
            </div>
            <div className="owner-tenant-meta"><span>{row.source === 'QR' ? 'QR' : 'Manual'} onboarding</span><span>{row.submittedAt ? `Submitted ${date(row.submittedAt)}` : 'Not submitted'}</span></div>
            {row.status === 'APPROVED' && <div className="owner-tenant-stay-summary">
              <span><Wallet size={15} />Agreed rent: {rentDisplay(row)}</span>
              <span>{label(row.stayStatus)} · {row.accountStatus ? `Account ${row.accountStatus.toLowerCase()}` : 'Account status unavailable'}</span>
            </div>}
            <div className="owner-tenant-card-actions">
              {viewLink(row)}
              {['PENDING', 'AWAITING_CONFIRMATION'].includes(row.status) && review(row)}
              {row.status === 'APPROVED' && row.stayStatus === 'ACTIVE' && <>
                <button type="button" className="owner-action-rent" onClick={() => onEditRent({ ...row, terms: currentTerms(row) })}><Pencil size={14} />Edit Rent & Stay Type</button>
                <button type="button" className="owner-action-transfer" onClick={() => onTransfer({ ...row, terms: currentTerms(row) })}><ArrowLeftRight size={14} />Transfer</button>
              </>}
            </div>
          </HomeSection>
        </motion.div>)}
      </AnimatePresence>
    </div> : <div className="owner-request-table-scroll" tabIndex={0} role="region" aria-label="Joining requests table">
      <table className="owner-request-table">
        <caption className="sr-only">Joining requests. Open tenant details for complete information.</caption>
        <thead><tr><th className="record-tenant">Tenant</th><th className="record-secondary">PG</th><th className="record-desktop">Sharing</th><th className="record-secondary record-stay">Stay</th><th className="record-desktop">Joining</th><th className="record-desktop">Room / Bed</th><th className="record-desktop">Rent</th><th className="record-status">Status</th><th className="record-desktop">Stay Status</th><th className="record-desktop">Account</th><th className="record-actions">Actions</th></tr></thead>
        <tbody><AnimatePresence initial={false}>
          {rows.map((row, index) => <motion.tr key={row.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration, delay: reduced ? 0 : Math.min(index, 7) * .065 }}>
            <td className="record-tenant"><div className="owner-table-tenant"><span className="on-avatar" aria-hidden="true">{initials(row.fullName)}</span><span><strong>{row.fullName || 'Tenant'}</strong>{row.mobile && <small>{row.mobile}</small>}</span></div>
              <details className="owner-table-row-details"><summary>More info</summary><dl><dt>PG</dt><dd>{row.propertyName || 'Not available'}</dd><dt>Stay</dt><dd>{label(row.stayType)}</dd><dt>Sharing</dt><dd>{row.terms?.sharingName || 'Not configured'}</dd><dt>Joining</dt><dd>{date(row.joiningDate)}</dd>{row.stayStatus && <><dt>Stay Status</dt><dd>{label(row.stayStatus)}</dd></>}</dl>{viewLink(row)}</details>
            </td>
            <td className="record-secondary">{row.propertyName || '—'}</td><td className="record-desktop">{row.terms?.sharingName || '—'}</td><td className="record-secondary record-stay">{label(row.stayId ? row.currentStayType : row.stayType)}</td><td className="record-desktop">{date(row.joiningDate)}</td><td className="record-desktop">{row.terms ? `${row.terms.floorName} / ${row.terms.roomNumber} / ${row.terms.bedLabel}` : '—'}</td><td className="record-desktop">{rentDisplay(row)}</td>
            <td className="record-status">{badge(row)}{row.stayStatus === 'ENDED' && <small>Ended stay</small>}</td><td className="record-desktop">{label(row.stayStatus)}</td><td className="record-desktop">{row.accountStatus || '—'}</td>
            <td className="record-actions"><div className="owner-table-actions">{viewLink(row, true)}{['PENDING', 'AWAITING_CONFIRMATION'].includes(row.status) && review(row)}
              {row.status === 'APPROVED' && row.stayStatus === 'ACTIVE' && <details className="owner-table-menu"><summary aria-label={`More actions: ${row.fullName}`}><MoreHorizontal size={18} /></summary><div><button type="button" onClick={() => onEditRent({ ...row, terms: currentTerms(row) })}>Edit Rent & Stay Type</button><button type="button" onClick={() => onTransfer({ ...row, terms: currentTerms(row) })}>Transfer Tenant</button></div></details>}
            </div></td>
          </motion.tr>)}
        </AnimatePresence></tbody>
      </table>
    </div>}
  </motion.div>;
}
