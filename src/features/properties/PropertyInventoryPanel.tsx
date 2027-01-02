import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  BedDouble, CheckCircle2, Lock, Wrench, CirclePause,
  Plus, ChevronDown, AlertTriangle, DoorOpen, Layers3, Pencil, Eye, Archive,
} from 'lucide-react';
import { AnimatedCounter, AnimatedSection, Skeleton, SkeletonCard } from '../../components/ui/AnimationAndSkeleton';
import { FullScreenActionPage } from '../../components/ui/FullScreenActionPage';
import {
  inventoryPage, inventorySummary, inventoryWrite,
  moneyDisplay, moneyDisplayFull, friendlyInventoryError,
} from './inventoryApi';
import type { InventoryKind, InventoryRow, InventorySummary } from './inventoryApi';
import { InventoryEditor } from './InventoryEditor';
import type { InventoryEditKind } from './InventoryEditor';
import { InventoryPicker } from './InventoryPicker';
import { PropertyDialog, propertyDialogButton } from './PropertyDialog';
import './PropertyInventoryPanel.css';
import { BedAvailability } from './BedAvailability';
import { useAvailabilityRefresh } from './availability';
import { OverviewSharingVisualization } from './OverviewSharingVisualization';

// ─── status helpers ───────────────────────────────────────────────────────────
const STATUS_META = {
  AVAILABLE: { color: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200', icon: CheckCircle2 },
  OCCUPIED:  { color: 'bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200', icon: BedDouble },
  RESERVED:  { color: 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200', icon: Lock },
  MAINTENANCE:{ color: 'bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-200', icon: Wrench },
  INACTIVE:  { color: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200', icon: CirclePause },
} as const;

function statusMeta(s: string) {
  return STATUS_META[s as keyof typeof STATUS_META] ?? STATUS_META.INACTIVE;
}

function InventoryLoadingCards({ count = 3 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading inventory" className="inventory-loading-grid">
      {Array.from({ length: count }, (_, index) => (
        <SkeletonCard key={index} className="h-36" />
      ))}
      <span className="sr-only">Loading inventory…</span>
    </div>
  );
}

// ─── tab type ─────────────────────────────────────────────────────────────────
type Tab = 'overview' | 'inventory' | 'rent';
type InventorySection = InventoryKind;

function AnimatedOccupancyRing({ value }: { value: number }) {
  const [display, setDisplay] = useState(0);
  const displayRef = useRef(0);
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setDisplay(value);
      displayRef.current = value;
      return;
    }
    const start = displayRef.current;
    const startedAt = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / 1100);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = start + (value - start) * eased;
      displayRef.current = next;
      setDisplay(next);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return (
    <div className="inventory-overview-ring"
      style={{ background: `conic-gradient(#087f23 ${display * 3.6}deg,#e2e8f0 0)` }}>
      <span><strong>{display.toFixed(2)}%</strong></span>
    </div>
  );
}

// ─── OverviewTab ──────────────────────────────────────────────────────────────
function OverviewTab({
  summary, visualization,
}: {
  summary: InventorySummary | null;
  visualization?: React.ReactNode;
}) {
  const cards: { label: string; value: number; tone: string; icon: React.ReactNode }[] = summary ? [
    { label: 'Floors', value: summary.totalFloors, tone: 'mint', icon: <Layers3 /> },
    { label: 'Rooms', value: summary.totalRooms, tone: 'mint', icon: <DoorOpen /> },
    { label: 'Total Beds', value: summary.totalBeds, tone: 'mint', icon: <BedDouble /> },
    { label: 'Available Beds', value: summary.availableBeds, tone: 'green', icon: <BedDouble /> },
    { label: 'Occupied Beds', value: summary.occupiedBeds, tone: 'rose', icon: <BedDouble /> },
  ] : [];

  return (
    <div className="space-y-4">
      {summary && (
        <>
          <AnimatedSection delay={160} className="inventory-overview-row">
            {cards.slice(0,3).map((c) => (
              <div key={c.label} className={`inventory-overview-card tone-${c.tone}`}>
                <span className="inventory-overview-icon">{c.icon}</span>
                <div><p>{c.label}</p><strong><AnimatedCounter value={c.value} /></strong></div>
              </div>
            ))}
          </AnimatedSection>
          <AnimatedSection delay={240} className="inventory-overview-row">
            {cards.slice(3).map((c) => (
              <div key={c.label} className={`inventory-overview-card tone-${c.tone}`}>
                <span className="inventory-overview-icon">{c.icon}</span>
                <div><p>{c.label}</p><strong><AnimatedCounter value={c.value} /></strong></div>
              </div>
            ))}
            <div className="inventory-overview-card inventory-overview-occupancy tone-mint" aria-label="Bed occupancy">
              <AnimatedOccupancyRing value={Number(summary.occupancyPercent)} />
              <div><p>Occupancy</p></div>
            </div>
          </AnimatedSection>
        </>
      )}

      {visualization}

    </div>
  );
}

function SetupStep({
  done, label, action, onAction, hint, retry = false, onRetry,
}: {
  done: boolean; label: string; action: string; onAction: () => void; hint: string;
  retry?: boolean; onRetry?: () => void;
}) {
  return (
    <div className={`inventory-setup-step flex items-start gap-3 rounded-xl border p-3 ${done ? 'border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/20' : 'border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/20'}`}>
      <span className={`mt-0.5 text-lg ${done ? 'text-emerald-600' : 'text-amber-600'}`}>
        {done ? '✓' : '○'}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{label}</p>
        {!done && <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{hint}</p>}
      </div>
      {!done && (
        <div className="flex shrink-0 flex-col gap-1">
          {retry && onRetry && (
            <button type="button" onClick={onRetry} className="min-h-9 rounded-lg border border-amber-400 px-3 text-xs font-semibold text-amber-800 dark:text-amber-200">
              Retry
            </button>
          )}
          <button type="button" onClick={onAction} className="min-h-9 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white">
            {action}
          </button>
        </div>
      )}
    </div>
  );
}

// ─── FloorsTab ────────────────────────────────────────────────────────────────
function FloorsTab({
  propertyId, readOnly, refresh, onEdit, onArchive, onViewRooms, onAddRoom,
}: {
  propertyId: string; readOnly: boolean; refresh: number;
  onEdit: (row: InventoryRow) => void;
  onArchive: (row: InventoryRow) => void;
  onViewRooms: (floorId: string) => void;
  onAddRoom: (floorId: string) => void;
}) {
  const [rows, setRows] = useState<InventoryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    void inventoryPage(propertyId, 'floors', page * 24, {}, 24)
      .then((r) => { if (active) { setRows(r.items); setTotal(r.totalCount); setError(''); } })
      .catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'Failed to load floors'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [propertyId, page, refresh]);

  if (loading) return (
    <div className="floor-card-grid" role="status" aria-label="Loading floors">
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="floor-management-card floor-card-skeleton">
          <Skeleton className="h-5 w-2/5" /><Skeleton className="mt-2 h-3 w-1/3" />
          <div className="mt-4 grid grid-cols-2 gap-4">
            <div className="space-y-3"><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-full" /></div>
            <div className="space-y-3"><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-full" /></div>
          </div>
          <div className="mt-4 grid grid-cols-4 gap-3"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
        </div>
      ))}
    </div>
  );
  if (error) return <p role="alert" className="text-red-600">{error}</p>;

  const sortedRows = [...rows].sort((a, b) => {
    const orderA = a.display_order ?? Number.MAX_SAFE_INTEGER;
    const orderB = b.display_order ?? Number.MAX_SAFE_INTEGER;
    if (orderA !== orderB) return orderA - orderB;
    const floorA = a.floor_number ?? Number.MAX_SAFE_INTEGER;
    const floorB = b.floor_number ?? Number.MAX_SAFE_INTEGER;
    if (floorA !== floorB) return floorA - floorB;
    return String(a.name ?? '').localeCompare(String(b.name ?? ''), undefined, { numeric: true })
      || String(a.id).localeCompare(String(b.id));
  });

  return (
    <div className="space-y-3">
      {!rows.length && (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-slate-500">
          No floors configured yet. Add a floor to get started.
        </p>
      )}
      <div className="floor-card-grid">
        {sortedRows.map((row, index) => {
          const status = row.archived_at ? 'Archived' : row.active ? 'Active' : 'Inactive';
          return (
            <article key={row.id} className="floor-management-card" style={{ animationDelay: `${index * 90}ms` }}>
              <header className="floor-management-header">
                <div>
                  <h3>{row.name}</h3>
                  <p>Floor {row.floor_number ?? '—'} · Order {row.display_order ?? '—'}</p>
                </div>
                <span className={`floor-status floor-status-${status.toLowerCase()}`}>{status}</span>
              </header>
              <div className="floor-stat-grid">
                <div className="floor-stat-column">
                  <div className="floor-stat-line floor-stat-rooms">
                    <DoorOpen aria-hidden="true" /><span>Rooms</span><strong><AnimatedCounter value={row.totalRooms ?? 0} /></strong>
                  </div>
                  <div className="floor-stat-line floor-stat-beds">
                    <BedDouble aria-hidden="true" /><span>Total Beds</span><strong><AnimatedCounter value={row.totalBeds ?? 0} /></strong>
                  </div>
                </div>
                <div className="floor-stat-column">
                  <div className="floor-stat-line floor-stat-available">
                    <BedDouble aria-hidden="true" /><span>Available</span><strong><AnimatedCounter value={row.availableBeds ?? 0} /></strong>
                  </div>
                  <div className="floor-stat-line floor-stat-occupied">
                    <BedDouble aria-hidden="true" /><span>Occupied</span><strong><AnimatedCounter value={row.occupiedBeds ?? 0} /></strong>
                  </div>
                </div>
              </div>
              <div className="floor-action-row">
                {!readOnly && (
                  <button type="button" aria-label={`Edit ${row.name}`} title="Edit" onClick={() => onEdit(row)} className="floor-action floor-action-edit">
                    <span><Pencil aria-hidden="true" /></span><small>Edit</small>
                  </button>
                )}
                {!readOnly && (
                  <button type="button" aria-label={`Add Room to ${row.name}`} title="Add Room" onClick={() => onAddRoom(row.id)} className="floor-action floor-action-add">
                    <span><Plus aria-hidden="true" /></span><small>Add Room</small>
                  </button>
                )}
                <button type="button" aria-label={`View Rooms on ${row.name}`} title="View Rooms" onClick={() => onViewRooms(row.id)} className="floor-action floor-action-view">
                  <span><Eye aria-hidden="true" /></span><small>View Rooms</small>
                </button>
                {!readOnly && (
                  <button type="button" aria-label={`Archive ${row.name}`} title="Archive" onClick={() => onArchive(row)} className="floor-action floor-action-archive">
                    <span><Archive aria-hidden="true" /></span><small>Archive</small>
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {total > 24 && (
        <nav className="flex justify-between">
          <button disabled={!page} type="button" onClick={() => setPage((v) => v - 1)} className={propertyDialogButton}>Previous</button>
          <span className="text-xs">{total} floors · Page {page + 1}</span>
          <button disabled={(page + 1) * 24 >= total} type="button" onClick={() => setPage((v) => v + 1)} className={propertyDialogButton}>Next</button>
        </nav>
      )}
    </div>
  );
}

// ─── SharingTab ───────────────────────────────────────────────────────────────
function SharingTab({
  propertyId, readOnly, refresh, onEdit, onArchive,
}: {
  propertyId: string; readOnly: boolean; refresh: number;
  onEdit: (row: InventoryRow) => void;
  onArchive: (row: InventoryRow) => void;
}) {
  const [rows, setRows] = useState<InventoryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    void inventoryPage(propertyId, 'sharing', page * 24, {}, 24)
      .then((r) => { if (active) { setRows(r.items); setTotal(r.totalCount); setError(''); } })
      .catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'Failed to load sharing types'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [propertyId, page, refresh]);

  if (loading) return <InventoryLoadingCards count={3} />;
  if (error) return <p role="alert" className="text-red-600">{error}</p>;

  return (
    <div className="space-y-3">
      {!rows.length && (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-slate-500">
          No sharing types configured yet. Add a sharing type to enable room creation.
        </p>
      )}
      {rows.map((row) => (
        <article key={row.id} className="inventory-record-card rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="font-semibold">{row.name}</h3>
              <p className="text-xs text-slate-500">Capacity: {row.capacity} beds per room</p>
            </div>
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${row.active ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
              {row.active ? 'Active' : 'Inactive'}
            </span>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-1 text-xs text-slate-600 dark:text-slate-400">
            <span>Monthly: {moneyDisplay(row.monthly_rent)}</span>
            <span>Daily: {moneyDisplay(row.daily_rent)}</span>
            <span>Deposit: {moneyDisplay(row.security_deposit)}</span>
          </div>
          {!readOnly && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => onEdit(row)} className={propertyDialogButton}>Edit</button>
              <button
                type="button"
                onClick={() => onArchive(row)}
                className={`${propertyDialogButton} text-red-700 dark:text-red-300`}
              >
                Archive
              </button>
            </div>
          )}
        </article>
      ))}
      {total > 24 && (
        <nav className="flex justify-between">
          <button disabled={!page} type="button" onClick={() => setPage((v) => v - 1)} className={propertyDialogButton}>Previous</button>
          <span className="text-xs">{total} sharing types · Page {page + 1}</span>
          <button disabled={(page + 1) * 24 >= total} type="button" onClick={() => setPage((v) => v + 1)} className={propertyDialogButton}>Next</button>
        </nav>
      )}
    </div>
  );
}

// ─── RoomsTab ─────────────────────────────────────────────────────────────────
function RoomsTab({
  propertyId, readOnly, refresh, initialFloorId,
  onEdit, onArchive, onViewBeds, onAddBeds,
}: {
  propertyId: string; readOnly: boolean; refresh: number; initialFloorId?: string;
  onEdit: (row: InventoryRow) => void;
  onArchive: (row: InventoryRow) => void;
  onViewBeds: (roomId: string, floorId: string) => void;
  onAddBeds: (roomId: string) => void;
}) {
  const [rows, setRows] = useState<InventoryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [floorFilter, setFloorFilter] = useState(initialFloorId ?? '');
  const [sharingFilter, setSharingFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(Boolean(initialFloorId));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    const filters: Record<string, string> = {};
    if (floorFilter) filters.floorId = floorFilter;
    if (sharingFilter) filters.sharingId = sharingFilter;
    if (statusFilter) filters.status = statusFilter;
    void inventoryPage(propertyId, 'rooms', page * 24, filters, 24)
      .then((r) => { if (active) { setRows(r.items); setTotal(r.totalCount); setError(''); } })
      .catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'Failed to load rooms'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [propertyId, page, refresh, floorFilter, sharingFilter, statusFilter]);

  return (
    <div className="space-y-3">
      <button type="button" className="inventory-filter-toggle" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((open) => !open)}>
        Filters <ChevronDown size={16} aria-hidden="true" />
      </button>
      {filtersOpen && <div className="grid gap-2 sm:grid-cols-3">
          <InventoryPicker propertyId={propertyId} kind="floors" label="Filter by floor" value={floorFilter} onChange={(id) => { setFloorFilter(id); setPage(0); }} />
          <InventoryPicker propertyId={propertyId} kind="sharing" label="Filter by sharing" value={sharingFilter} onChange={(id) => { setSharingFilter(id); setPage(0); }} />
          <label className="text-sm font-medium">
            Filter by status
            <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(0); }} className="mt-1 min-h-11 w-full rounded-lg border bg-white px-2 dark:bg-slate-900">
              <option value="">All statuses</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="INACTIVE">INACTIVE</option>
              <option value="MAINTENANCE">MAINTENANCE</option>
            </select>
          </label>
        </div>}
      {loading && <InventoryLoadingCards count={3} />}
      {error && <p role="alert" className="text-red-600">{error}</p>}
      {!loading && !error && !rows.length && (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-slate-500">
          No rooms found. Add a room after configuring floors and sharing types.
        </p>
      )}
      {!loading && rows.map((row) => (
        <article key={row.id} className="inventory-record-card rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="font-semibold">{row.room_number}{row.name ? ` — ${row.name}` : ''}</h3>
              <p className="text-xs text-slate-500">
                {row.floor_name} · {row.sharing_name} · {row.ac ? 'AC' : 'Non-AC'} · Capacity {row.capacity}
              </p>
            </div>
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${row.status === 'ACTIVE' ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200' : row.status === 'MAINTENANCE' ? 'bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-200' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
              {row.status}
            </span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-1 text-xs text-slate-600 dark:text-slate-400 sm:grid-cols-4">
            <span>Beds: {row.totalBeds ?? 0}</span>
            <span>Available: {row.availableBeds ?? 0}</span>
            <span>Occupied: {row.occupiedBeds ?? 0}</span>
            <span>Maintenance: {row.maintenanceBeds ?? 0}</span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Monthly: {moneyDisplay(row.effective_monthly_rent)}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => onViewBeds(row.id, row.floor_id ?? '')} className={propertyDialogButton}>
              {readOnly ? 'View Beds' : 'Manage Beds'}
            </button>
            {!readOnly && (
              <>
                <button type="button" onClick={() => onAddBeds(row.id)} className={propertyDialogButton}>Add Beds</button>
                <button type="button" onClick={() => onEdit(row)} className={propertyDialogButton}>Edit</button>
                <button type="button" onClick={() => onArchive(row)} className={`${propertyDialogButton} text-red-700 dark:text-red-300`}>Archive</button>
              </>
            )}
          </div>
        </article>
      ))}
      {total > 24 && (
        <nav className="flex justify-between">
          <button disabled={!page} type="button" onClick={() => setPage((v) => v - 1)} className={propertyDialogButton}>Previous</button>
          <span className="text-xs">{total} rooms · Page {page + 1}</span>
          <button disabled={(page + 1) * 24 >= total} type="button" onClick={() => setPage((v) => v + 1)} className={propertyDialogButton}>Next</button>
        </nav>
      )}
    </div>
  );
}

// ─── BedsTab ──────────────────────────────────────────────────────────────────
function BedsTab({
  propertyId, readOnly, refresh, initialRoomId, initialFloorId,
  onEdit, onArchive,
}: {
  propertyId: string; readOnly: boolean; refresh: number;
  initialRoomId?: string; initialFloorId?: string;
  onEdit: (row: InventoryRow) => void;
  onArchive: (row: InventoryRow) => void;
}) {
  const [rows, setRows] = useState<InventoryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [floorFilter, setFloorFilter] = useState(initialFloorId ?? '');
  const [roomFilter, setRoomFilter] = useState(initialRoomId ?? '');
  const [statusFilter, setStatusFilter] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(Boolean(initialRoomId || initialFloorId));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    const filters: Record<string, string> = {};
    if (floorFilter) filters.floorId = floorFilter;
    if (roomFilter) filters.roomId = roomFilter;
    if (statusFilter) filters.status = statusFilter;
    void inventoryPage(propertyId, 'beds', page * 24, filters, 24)
      .then((r) => { if (active) { setRows(r.items); setTotal(r.totalCount); setError(''); } })
      .catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'Failed to load beds'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [propertyId, page, refresh, floorFilter, roomFilter, statusFilter]);

  return (
    <div className="space-y-3">
      <button type="button" className="inventory-filter-toggle" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((open) => !open)}>
        Filters <ChevronDown size={16} aria-hidden="true" />
      </button>
      {filtersOpen && <div className="grid gap-2 sm:grid-cols-3">
          <InventoryPicker propertyId={propertyId} kind="floors" label="Filter by floor" value={floorFilter} onChange={(id) => { setFloorFilter(id); setRoomFilter(''); setPage(0); }} />
          <InventoryPicker propertyId={propertyId} kind="rooms" label="Filter by room" value={roomFilter} floorId={floorFilter} onChange={(id) => { setRoomFilter(id); setPage(0); }} />
          <label className="text-sm font-medium">
            Filter by status
            <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(0); }} className="mt-1 min-h-11 w-full rounded-lg border bg-white px-2 dark:bg-slate-900">
              <option value="">All statuses</option>
              <option value="AVAILABLE">AVAILABLE</option>
              <option value="OCCUPIED">OCCUPIED</option><option value="RESERVED">RESERVED</option>
              <option value="MAINTENANCE">MAINTENANCE</option>
              <option value="INACTIVE">INACTIVE</option>
            </select>
          </label>
        </div>}
      {loading && <InventoryLoadingCards count={3} />}
      {error && <p role="alert" className="text-red-600">{error}</p>}
      {!loading && !error && !rows.length && (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-slate-500">
          No beds found. Add beds to a room to get started.
        </p>
      )}
      {!loading && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((row) => {
            const effStatus = (row.occupancy_status ?? row.effective_status ?? row.status ?? 'INACTIVE') as string;
            const meta = statusMeta(effStatus);
            const Icon = meta.icon;
            return (
              <article key={row.id} className="inventory-record-card rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold">{row.label}</h3>
                  <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs ${meta.color}`}>
                    <Icon size={12} />{effStatus}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {row.room_number} · {row.floor_name} · {row.sharing_name}
                </p>
                <p className="text-xs text-slate-500">Code: {row.code}</p>
                <BedAvailability bed={row} />
                <div className="mt-2 space-y-0.5 text-xs">
                  <p>Monthly: {moneyDisplayFull(row.effective_monthly_rent, row.monthly_source)}</p>
                  <p>Daily: {moneyDisplayFull(row.effective_daily_rent, row.daily_source)}</p>
                  <p>Deposit: {moneyDisplayFull(row.effective_security_deposit, row.deposit_source)}</p>
                </div>
                {row.notes && <p className="mt-1 break-words text-xs text-slate-500">Notes: {row.notes}</p>}
                {!readOnly && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" onClick={() => onEdit(row)} className={propertyDialogButton}>Edit</button>
                    <button type="button" onClick={() => onArchive(row)} className={`${propertyDialogButton} text-red-700 dark:text-red-300`}>Archive</button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      {total > 24 && (
        <nav className="flex justify-between">
          <button disabled={!page} type="button" onClick={() => setPage((v) => v - 1)} className={propertyDialogButton}>Previous</button>
          <span className="text-xs">{total} beds · Page {page + 1}</span>
          <button disabled={(page + 1) * 24 >= total} type="button" onClick={() => setPage((v) => v + 1)} className={propertyDialogButton}>Next</button>
        </nav>
      )}
    </div>
  );
}

// ─── RentTab ──────────────────────────────────────────────────────────────────
function RentTab({
  propertyId, summary, readOnly, onEdit,
}: {
  propertyId: string; summary: InventorySummary | null; readOnly: boolean;
  onEdit: () => void;
}) {
  const rs = summary?.rentSettings;
  const rentSettingDisplay = (value: unknown) =>
    value == null || value === '' ? 'Not configured' : moneyDisplay(value);
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
        <h3 className="font-semibold">Property-level rent defaults</h3>
        <p className="mt-1 text-xs text-slate-500">
          These are the base defaults. Sharing types, rooms and individual beds can override them.
          A blank value means "not configured" — beds will show "Not configured" until a value is set at some level.
        </p>
        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-slate-500">Monthly rent per bed</dt>
            <dd className="font-semibold">{rentSettingDisplay(rs?.monthly_rent)}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Daily rent per bed</dt>
            <dd className="font-semibold">{rentSettingDisplay(rs?.daily_rent)}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Security deposit</dt>
            <dd className="font-semibold">{rentSettingDisplay(rs?.security_deposit)}</dd>
          </div>
        </dl>
        {!readOnly && (
          <button type="button" onClick={onEdit} className="mt-3 min-h-11 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white">
            {rs ? 'Edit Rent Defaults' : 'Configure Rent Defaults'}
          </button>
        )}
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
        <h3 className="font-semibold">Rent inheritance</h3>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Effective rent for each bed is resolved in this order:
        </p>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-400">
          <li>Bed-level override (highest priority)</li>
          <li>Room-level override</li>
          <li>Sharing type override</li>
          <li>Property default (lowest priority)</li>
        </ol>
        <p className="mt-2 text-xs text-slate-500">
          A null value means inherit. A zero value is an explicit ₹0 and is not treated as null.
          Set overrides on individual sharing types, rooms or beds from their respective tabs.
        </p>
        {summary?.minRent || summary?.maxRent ? (
          <p className="mt-3 text-sm font-semibold">
            Current effective range: {moneyDisplay(summary.minRent)} – {moneyDisplay(summary.maxRent)} per bed per month
          </p>
        ) : (
          <p className="mt-3 text-sm text-slate-500">No rent configured yet.</p>
        )}
      </div>
    </div>
  );
}

// ─── ArchiveDialog ────────────────────────────────────────────────────────────
function ArchiveDialog({
  propertyId, kind, row, onClose, onDone,
}: {
  propertyId: string; kind: InventoryKind; row: InventoryRow;
  onClose: () => void; onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const confirm = async () => {
    setBusy(true);
    setError('');
    try {
      await inventoryWrite(propertyId, 'owner_archive_inventory_v1', { p_kind: kind, p_id: row.id });
      onDone();
    } catch (e: unknown) {
      setError(friendlyInventoryError(e instanceof Error ? e.message : 'Archive failed'));
    } finally {
      setBusy(false);
    }
  };

  const name = row.label ?? row.room_number ?? row.name ?? row.id;
  const hints: Record<InventoryKind, string> = {
    floors: 'All rooms on this floor must be archived first.',
    sharing: 'All rooms using this sharing type must be archived first.',
    rooms: 'All beds in this room must be archived first.',
    beds: 'Occupied or reserved beds cannot be archived.',
  };

  return (
    <PropertyDialog
      title={`Archive ${kind.slice(0, -1)}`}
      description={name}
      onClose={() => { if (!busy) onClose(); }}
      busy={busy}
    >
      <p className="text-sm">
        Archiving hides this record permanently. Records are retained for audit purposes.
      </p>
      <p className="mt-2 text-sm text-amber-700 dark:text-amber-300">
        <AlertTriangle className="mr-1 inline h-4 w-4" />
        {hints[kind]}
      </p>
      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </p>
      )}
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void confirm()}
          className="min-h-11 rounded-lg bg-red-600 px-4 font-semibold text-white disabled:opacity-50"
        >
          {busy ? 'Archiving…' : 'Confirm Archive'}
        </button>
        <button type="button" disabled={busy} onClick={onClose} className={propertyDialogButton}>
          Cancel
        </button>
      </div>
    </PropertyDialog>
  );
}

// ─── Main panel ───────────────────────────────────────────────────────────────
export function PropertyInventoryPanel({
  propertyId,
  readOnly = false,
  initialFloor = '',
  initialRoom = '',
}: {
  propertyId: string;
  readOnly?: boolean;
  initialFloor?: string;
  initialRoom?: string;
}) {
  const [tab, setTab] = useState<Tab>(initialRoom || initialFloor ? 'inventory' : 'overview');
  const [inventorySection, setInventorySection] = useState<InventorySection>(
    initialRoom ? 'beds' : initialFloor ? 'rooms' : 'floors',
  );
  const [summary, setSummary] = useState<InventorySummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const availabilityRevision = useAvailabilityRefresh();
  useEffect(() => setRefresh(value => value + 1), [availabilityRevision]);
  const [sharingCount, setSharingCount] = useState(0);
  const [sharingLoading, setSharingLoading] = useState(true);
  const [sharingError, setSharingError] = useState('');

  // Editor state
  const [edit, setEdit] = useState<{ kind: InventoryEditKind; row?: InventoryRow; defaults?: Record<string, unknown> } | null>(null);
  const [editorClosing, setEditorClosing] = useState(false);
  const editorCloseTimer = useRef<number | null>(null);
  // Archive state
  const [archiveTarget, setArchiveTarget] = useState<{ kind: InventoryKind; row: InventoryRow } | null>(null);
  const [detailPages, setDetailPages] = useState<Array<
    | { kind: 'floor'; floorId: string }
    | { kind: 'room'; roomId: string; floorId: string }
  >>([]);

  // Scoped floor/room context for drill-down navigation
  const [contextFloor, setContextFloor] = useState(initialFloor);
  const [contextRoom, setContextRoom] = useState(initialRoom);

  const loadSummary = useCallback(() => {
    setSummaryLoading(true);
    setSummaryError('');
    void inventorySummary(propertyId)
      .then((s) => setSummary(s))
      .catch((e: unknown) => setSummaryError(e instanceof Error ? e.message : 'Summary unavailable'))
      .finally(() => setSummaryLoading(false));
  }, [propertyId]);

  useEffect(() => { loadSummary(); }, [loadSummary, refresh]);
  useEffect(() => () => {
    if (editorCloseTimer.current !== null) window.clearTimeout(editorCloseTimer.current);
  }, []);
  useEffect(() => {
    let active = true;
    setSharingLoading(true);
    setSharingError('');
    void inventoryPage(propertyId, 'sharing', 0, {}, 1)
      .then((result) => {
        if (active) setSharingCount(result.totalCount);
      })
      .catch((reason: unknown) => {
        if (active) setSharingError(reason instanceof Error ? reason.message : 'Sharing types could not be loaded.');
      })
      .finally(() => {
        if (active) setSharingLoading(false);
      });
    return () => { active = false; };
  }, [propertyId, refresh]);

  const afterSave = () => {
    setRefresh((v) => v + 1);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setEdit(null);
      return;
    }
    setEditorClosing(true);
    editorCloseTimer.current = window.setTimeout(() => {
      setEdit(null);
      setEditorClosing(false);
      editorCloseTimer.current = null;
    }, 260);
  };

  const afterArchive = () => {
    setArchiveTarget(null);
    setRefresh((v) => v + 1);
  };

  const openAddRoom = (floorId?: string) => {
    setEdit({ kind: 'rooms', defaults: { floor_id: floorId ?? contextFloor } });
  };

  const TABS: { id: Tab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'inventory', label: 'Floors & Beds' },
    { id: 'rent', label: 'Rent Settings' },
  ];
  const INVENTORY_TABS: { id: InventorySection; label: string }[] = [
    { id: 'floors', label: 'Floors' },
    { id: 'sharing', label: 'Sharing Types' },
    { id: 'rooms', label: 'Rooms' },
    { id: 'beds', label: 'Beds' },
  ];
  const openRoomsForFloor = (floorId: string) => {
    setContextFloor(floorId);
    setDetailPages((pages) => [...pages, { kind: 'floor', floorId }]);
  };
  const openBedsForRoom = (roomId: string, floorId: string) => {
    setContextRoom(roomId);
    setContextFloor(floorId);
    setDetailPages((pages) => [...pages, { kind: 'room', roomId, floorId }]);
  };
  const popDetailPage = () => setDetailPages((pages) => pages.slice(0, -1));

  return (
    <section className="property-inventory-panel min-w-0 space-y-4">
      {/* Tab bar */}
      <AnimatedSection delay={80}>
      <nav aria-label="Property setup sections" className="inventory-main-tabs">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className={tab === id ? 'is-active' : ''}
          >
            {label}
          </button>
        ))}
      </nav>
      </AnimatedSection>

      {/* Summary error */}
      {summaryError && (
        <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300">
          {summaryError}
          <button type="button" onClick={loadSummary} className="ml-3 underline">Retry</button>
        </div>
      )}

      {tab === 'inventory' && (
        <>
          <nav aria-label="Inventory sections" className="inventory-subtabs">
            {INVENTORY_TABS.map(({ id, label }) => (
              <button key={id} type="button" aria-pressed={inventorySection === id} onClick={() => setInventorySection(id)}>
                {label}
              </button>
            ))}
          </nav>
          {!readOnly && (
            <div className="flex flex-wrap gap-2">
          {inventorySection === 'floors' && (
            <button type="button" onClick={() => setEdit({ kind: 'floors' })} className="inventory-add-action">
              <Plus size={16} /> Add Floor
            </button>
          )}
          {inventorySection === 'sharing' && (
            <button type="button" onClick={() => setEdit({ kind: 'sharing' })} className="inventory-add-action">
              <Plus size={16} /> Add Sharing Type
            </button>
          )}
          {inventorySection === 'rooms' && (
            <button type="button" onClick={() => openAddRoom()} className="inventory-add-action">
              <Plus size={16} /> Add Room
            </button>
          )}
          {inventorySection === 'beds' && (
            <button type="button" onClick={() => setEdit({ kind: 'addBeds', defaults: { room_id: contextRoom } })} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white">
              <Plus size={16} /> Add Beds
            </button>
          )}
            </div>
          )}
        </>
      )}

      {/* Tab content */}
      {tab === 'overview' && (
        summaryLoading
          ? <div className="inventory-overview-grid" role="status" aria-label="Loading inventory summary">
              {Array.from({ length: 6 }, (_, index) => <SkeletonCard key={index} className="h-24" />)}
            </div>
          : <OverviewTab
              summary={summary}
              visualization={
                <OverviewSharingVisualization
                  propertyId={propertyId}
                  refresh={refresh}
                  readOnly={readOnly}
                  dailyPropertyRent={summary?.rentSettings?.daily_rent}
                  onAddFloor={() => setEdit({ kind: 'floors' })}
                  onAddRoom={(floorId) => openAddRoom(floorId)}
                  onAddBeds={() => setEdit({ kind: 'addBeds' })}
                  onRoomClick={(roomId, floorId) => openBedsForRoom(roomId, floorId)}
                />
              }
            />
      )}

      {tab === 'inventory' && inventorySection === 'floors' && (
        <FloorsTab
          propertyId={propertyId}
          readOnly={readOnly}
          refresh={refresh}
          onEdit={(row) => setEdit({ kind: 'floors', row })}
          onArchive={(row) => setArchiveTarget({ kind: 'floors', row })}
          onViewRooms={openRoomsForFloor}
          onAddRoom={(floorId) => { openAddRoom(floorId); }}
        />
      )}

      {tab === 'inventory' && inventorySection === 'sharing' && (
        <SharingTab
          propertyId={propertyId}
          readOnly={readOnly}
          refresh={refresh}
          onEdit={(row) => setEdit({ kind: 'sharing', row })}
          onArchive={(row) => setArchiveTarget({ kind: 'sharing', row })}
        />
      )}

      {tab === 'inventory' && inventorySection === 'rooms' && (
        <RoomsTab
          propertyId={propertyId}
          readOnly={readOnly}
          refresh={refresh}
          initialFloorId={contextFloor}
          onEdit={(row) => setEdit({ kind: 'rooms', row })}
          onArchive={(row) => setArchiveTarget({ kind: 'rooms', row })}
          onViewBeds={openBedsForRoom}
          onAddBeds={(roomId) => setEdit({ kind: 'addBeds', defaults: { room_id: roomId } })}
        />
      )}

      {tab === 'inventory' && inventorySection === 'beds' && (
        <BedsTab
          propertyId={propertyId}
          readOnly={readOnly}
          refresh={refresh}
          initialRoomId={contextRoom}
          initialFloorId={contextFloor}
          onEdit={(row) => setEdit({ kind: 'beds', row })}
          onArchive={(row) => setArchiveTarget({ kind: 'beds', row })}
        />
      )}

      {tab === 'rent' && (
        <RentTab
          propertyId={propertyId}
          summary={summary}
          readOnly={readOnly}
          onEdit={() => setEdit({ kind: 'rent', defaults: summary?.rentSettings ?? {} })}
        />
      )}

      {/* Editor dialog */}
      {edit && !readOnly && (
        <InventoryEditor
          propertyId={propertyId}
          kind={edit.kind}
          row={edit.row}
          defaults={edit.defaults}
          stackLevel={detailPages.length}
          closing={editorClosing}
          onClose={() => setEdit(null)}
          onSaved={afterSave}
        />
      )}

      {detailPages.map((page, index) => (
        <FullScreenActionPage
          key={`${page.kind}-${page.kind === 'floor' ? page.floorId : page.roomId}`}
          title={page.kind === 'floor' ? 'Floor Rooms' : 'Room Beds'}
          description={page.kind === 'floor' ? 'Rooms on this floor' : 'Beds assigned to this room'}
          stackLevel={index}
          onClose={popDetailPage}
        >
          {page.kind === 'floor' ? (
            <RoomsTab
              propertyId={propertyId}
              readOnly={readOnly}
              refresh={refresh}
              initialFloorId={page.floorId}
              onEdit={(row) => setEdit({ kind: 'rooms', row })}
              onArchive={(row) => setArchiveTarget({ kind: 'rooms', row })}
              onViewBeds={(roomId, floorId) => openBedsForRoom(roomId, floorId)}
              onAddBeds={(roomId) => setEdit({ kind: 'addBeds', defaults: { room_id: roomId } })}
            />
          ) : (
            <BedsTab
              propertyId={propertyId}
              readOnly={readOnly}
              refresh={refresh}
              initialRoomId={page.roomId}
              initialFloorId={page.floorId}
              onEdit={(row) => setEdit({ kind: 'beds', row })}
              onArchive={(row) => setArchiveTarget({ kind: 'beds', row })}
            />
          )}
        </FullScreenActionPage>
      ))}

      {/* Archive dialog */}
      {archiveTarget && !readOnly && (
        <ArchiveDialog
          propertyId={propertyId}
          kind={archiveTarget.kind}
          row={archiveTarget.row}
          onClose={() => setArchiveTarget(null)}
          onDone={afterArchive}
        />
      )}
    </section>
  );
}
