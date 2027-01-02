import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { BedDouble, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Filter, Plus, Users } from 'lucide-react';
import { inventoryPage, moneyDisplay } from './inventoryApi';
import { AnimatedCounter } from '../../components/ui/AnimationAndSkeleton';
import type { InventoryRow } from './inventoryApi';
import './OverviewSharingVisualization.css';

type BedTone = 'available' | 'occupied' | 'reserved' | 'maintenance' | 'inactive' | 'unconfigured';
const tone: Record<BedTone, { fill: string; stroke: string; icon: string }> = {
  available: { fill: '#dcfce7', stroke: '#22c55e', icon: '#047857' },
  occupied: { fill: '#fee2e2', stroke: '#ef4444', icon: '#b91c1c' },
  reserved: { fill: '#fef3c7', stroke: '#f59e0b', icon: '#b45309' },
  maintenance: { fill: '#ffedd5', stroke: '#f97316', icon: '#c2410c' },
  inactive: { fill: '#e2e8f0', stroke: '#94a3b8', icon: '#64748b' },
  unconfigured: { fill: '#f8fafc', stroke: '#cbd5e1', icon: '#94a3b8' },
};

async function loadAll(propertyId: string, kind: 'floors' | 'rooms' | 'beds' | 'sharing') {
  const items: InventoryRow[] = [];
  let offset = 0;
  let total = 0;
  do {
    const result = await inventoryPage(propertyId, kind, offset, {}, 100);
    items.push(...result.items);
    total = result.totalCount;
    offset += result.items.length;
  } while (offset < total && items.length);
  return items;
}

function bedTone(bed: InventoryRow): BedTone {
  const status = (bed.occupancy_status ?? bed.effective_status ?? bed.status ?? 'INACTIVE').toUpperCase();
  if (status === 'OCCUPIED') return 'occupied';
  if (status === 'RESERVED') return 'reserved';
  if (status === 'MAINTENANCE') return 'maintenance';
  if (status === 'AVAILABLE') return 'available';
  return 'inactive';
}

function sectorPath(index: number, sections: number) {
  if (sections === 2) {
    return index === 0
      ? 'M50 50 L2 50 A48 48 0 0 1 98 50 Z'
      : 'M50 50 L98 50 A48 48 0 0 1 2 50 Z';
  }
  const step = 360 / sections;
  const start = -90 + index * step;
  const end = start + step;
  const point = (angle: number, radius: number) => {
    const rad = angle * Math.PI / 180;
    return [50 + radius * Math.cos(rad), 50 + radius * Math.sin(rad)];
  };
  const [sx, sy] = point(start, 48);
  const [ex, ey] = point(end, 48);
  return `M50 50 L${sx} ${sy} A48 48 0 ${step > 180 ? 1 : 0} 1 ${ex} ${ey} Z`;
}

function BedIcon({ x, y, size, color }: { x: number; y: number; size: number; color: string }) {
  return (
    <g transform={`translate(${x} ${y})`} aria-hidden="true">
      <path d={`M${-size * .48} ${size * .12}h${size * .96}v${size * .34}h-${size * .96}z`}
        fill="none" stroke={color} style={{ transition: 'stroke .35s ease' }} strokeWidth={Math.max(1.8, size * .11)} strokeLinejoin="round" />
      <path d={`M${-size * .38} ${size * .12}v-${size * .28}h${size * .76}v${size * .28}`}
        fill="none" stroke={color} style={{ transition: 'stroke .35s ease' }} strokeWidth={Math.max(1.8, size * .11)} strokeLinecap="round" />
      <path d={`M${-size * .48} ${size * .46}v${size * .2}M${size * .48} ${size * .46}v${size * .2}`}
        stroke={color} style={{ transition: 'stroke .35s ease' }} strokeWidth={Math.max(1.8, size * .11)} strokeLinecap="round" />
    </g>
  );
}

function CircularBeds({ capacity, beds, onBedClick }: {
  capacity: number;
  beds: InventoryRow[];
  onBedClick: (bed?: InventoryRow) => void;
}) {
  const sections = Math.max(1, Math.max(capacity || 1, beds.length));
  const ordered = [...beds].sort((a, b) =>
    String(a.label ?? a.code ?? '').localeCompare(String(b.label ?? b.code ?? ''), undefined, { numeric: true }));
  const iconSize = sections <= 2 ? 15 : sections <= 4 ? 13 : sections <= 6 ? 10 : 8;
  const maskId = `overview-fill-${useId().replace(/:/g, '')}`;
  return (
    <svg className="overview-sharing-circle" viewBox="0 0 100 100" role="img"
      aria-label={`${sections} sharing capacity, ${beds.length} configured beds`}>
      <defs>
        <mask id={maskId} maskUnits="userSpaceOnUse">
          <circle cx="50" cy="50" r="48" fill="none" stroke="#fff" strokeWidth="96"
            strokeDasharray="301.59" strokeDashoffset="301.59" transform="rotate(-90 50 50)"
            className="overview-radial-mask" />
        </mask>
      </defs>
      {Array.from({ length: sections }, (_, index) => {
        const bed = ordered[index];
        const colors = tone[bed ? bedTone(bed) : 'unconfigured'];
        const step = 360 / sections;
        const angle = (-90 + index * step + step / 2) * Math.PI / 180;
        const radius = sections === 1 ? 0 : sections === 2 ? 21.6 : sections <= 4 ? 25 : sections <= 6 ? 28 : 31;
        const x = 50 + radius * Math.cos(angle);
        const y = 50 + radius * Math.sin(angle);
        return (
          <g key={bed?.id ?? `unconfigured-${index}`} onClick={(event) => { event.stopPropagation(); onBedClick(bed); }}
            className="overview-sharing-sector" role={bed ? 'button' : undefined} tabIndex={bed ? 0 : undefined}
            onKeyDown={(event) => { if (bed && (event.key === 'Enter' || event.key === ' ')) onBedClick(bed); }}>
            <g mask={`url(#${maskId})`}>
              {sections === 1
                ? <circle cx="50" cy="50" r="48" fill={colors.fill} style={{ transition: 'fill .35s ease' }} />
                : <path d={sectorPath(index, sections)} fill={colors.fill} style={{ transition: 'fill .35s ease' }} />}
            </g>
            {sections === 1
              ? <circle cx="50" cy="50" r="48" fill="transparent" stroke={colors.stroke} strokeWidth="2" pathLength="100"
                className="overview-sector-outline" />
              : <path d={sectorPath(index, sections)} fill="transparent" stroke={colors.stroke} strokeWidth="1.35" strokeLinejoin="round"
                pathLength="100" className="overview-sector-outline" />}
            <g className="overview-bed-icon-enter" transform={`translate(${x} ${y})`}>
              <g className="overview-bed-icon-scale"><BedIcon x={0} y={0} size={iconSize} color={colors.icon} /></g>
            </g>
          </g>
        );
      })}
    </svg>
  );
}

function sharingLabel(name?: string) {
  if (!name) return 'Sharing';
  return /sharing$/i.test(name.trim()) ? name.trim() : `${name.trim()} Sharing`;
}

export function OverviewSharingVisualization({
  propertyId, refresh, readOnly, dailyPropertyRent, onAddFloor, onAddRoom, onAddBeds, onRoomClick,
}: {
  propertyId: string;
  refresh: number;
  readOnly: boolean;
  dailyPropertyRent?: unknown;
  onAddFloor: () => void;
  onAddRoom: (floorId?: string) => void;
  onAddBeds: () => void;
  onRoomClick: (roomId: string, floorId: string) => void;
}) {
  const [floors, setFloors] = useState<InventoryRow[]>([]);
  const [rooms, setRooms] = useState<InventoryRow[]>([]);
  const [beds, setBeds] = useState<InventoryRow[]>([]);
  const [sharing, setSharing] = useState<InventoryRow[]>([]);
  const [selectedFloor, setSelectedFloor] = useState('');
  const [selectedSharing, setSelectedSharing] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const floorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void Promise.all([loadAll(propertyId, 'floors'), loadAll(propertyId, 'rooms'), loadAll(propertyId, 'beds'), loadAll(propertyId, 'sharing')])
      .then(([nextFloors, nextRooms, nextBeds, nextSharing]) => {
        if (!active) return;
        const ordered = [...nextFloors].sort((a, b) => {
          const orderA = a.display_order ?? Number.MAX_SAFE_INTEGER;
          const orderB = b.display_order ?? Number.MAX_SAFE_INTEGER;
          if (orderA !== orderB) return orderA - orderB;
          const floorA = a.floor_number ?? Number.MAX_SAFE_INTEGER;
          const floorB = b.floor_number ?? Number.MAX_SAFE_INTEGER;
          if (floorA !== floorB) return floorA - floorB;
          return String(a.name ?? '').localeCompare(String(b.name ?? ''), undefined, { numeric: true })
            || String(a.id).localeCompare(String(b.id));
        });
        setFloors(ordered); setRooms(nextRooms); setBeds(nextBeds); setSharing(nextSharing);
        setSelectedFloor((current) => current && ordered.some((floor) => floor.id === current) ? current : ordered[0]?.id ?? '');
      }).catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Floor visualization could not be loaded.');
      }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [propertyId, refresh]);

  useEffect(() => {
    setSelectedSharing('');
    const selected = floorRef.current?.querySelector<HTMLElement>('.is-selected');
    selected?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  }, [selectedFloor]);

  const sharingById = useMemo(() => new Map(sharing.map((row) => [row.id, row])), [sharing]);
  const floorRooms = useMemo(() => rooms.filter((room) => room.floor_id === selectedFloor)
    .sort((a, b) => String(a.room_number).localeCompare(String(b.room_number), undefined, { numeric: true })), [rooms, selectedFloor]);
  const sharingOptions = useMemo(() => {
    const ids = [...new Set(floorRooms.map((room) => room.sharing_type_id).filter(Boolean))] as string[];
    return ids.map((id) => ({ id, label: sharingById.get(id)?.name ?? floorRooms.find((room) => room.sharing_type_id === id)?.sharing_name ?? 'Sharing' }));
  }, [floorRooms, sharingById]);
  const filteredRooms = useMemo(() => selectedSharing
    ? floorRooms.filter((room) => room.sharing_type_id === selectedSharing) : floorRooms, [floorRooms, selectedSharing]);
  const filteredBeds = useMemo(() => beds.filter((bed) => filteredRooms.some((room) => room.id === bed.room_id)), [beds, filteredRooms]);
  const availableCount = filteredBeds.filter((bed) => (bed.occupancy_status ?? bed.effective_status ?? bed.status) === 'AVAILABLE').length;
  const occupiedCount = filteredBeds.filter((bed) => (bed.occupancy_status ?? bed.effective_status ?? bed.status) === 'OCCUPIED').length;
  const selectedFloorRow = floors.find((floor) => floor.id === selectedFloor);

  const dailyRent = (room: InventoryRow) => {
    if (room.daily_rent != null && room.daily_rent !== '') return moneyDisplay(room.daily_rent);
    const sharingType = sharingById.get(room.sharing_type_id ?? '');
    if (sharingType?.daily_rent != null && sharingType.daily_rent !== '') return moneyDisplay(sharingType.daily_rent);
    return moneyDisplay(dailyPropertyRent);
  };
  const formatRent = (value: unknown) => {
    if (value == null || value === '' || value === '—') return '—';
    if (value == null || value === '') return '—';
    const number = Number(value);
    return Number.isFinite(number) ? `₹${number.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : moneyDisplay(value);
  };
  const roomAvailability = (room: InventoryRow, roomBeds: InventoryRow[]) => {
    const available = room.availableBeds ?? roomBeds.filter((bed) =>
      (bed.occupancy_status ?? bed.effective_status ?? bed.status) === 'AVAILABLE').length;
    const occupied = roomBeds.filter((bed) =>
      (bed.occupancy_status ?? bed.effective_status ?? bed.status) === 'OCCUPIED').length;
    const capacity = room.capacity ?? roomBeds.length;
    if (!roomBeds.length) return 'Beds Not Configured';
    if (available === 0 && occupied >= capacity) return 'Fully Occupied';
    if (available === 0 && occupied === 0) return 'Not Available';
    return `${available}/${capacity} Available`;
  };

  if (loading) return <section className="overview-sharing-shell" aria-busy="true">
    <div className="overview-sharing-skeleton overview-sharing-skeleton-floor" />
    <div className="overview-sharing-skeleton overview-sharing-skeleton-filter" />
    <div className="overview-sharing-grid">{Array.from({ length: 4 }, (_, i) =>
      <div key={i} className="overview-sharing-skeleton overview-sharing-skeleton-card" />)}</div>
  </section>;
  if (error) return <div role="alert" className="overview-sharing-error">{error}</div>;
  if (!floors.length) return <section className="overview-sharing-shell"><h2>Sharing, Rent &amp; Availability</h2><p className="overview-sharing-muted">No floors configured yet.</p>{!readOnly && <button type="button" onClick={onAddFloor} className="overview-sharing-create-main"><Plus /> Add Floor</button>}</section>;

  return (
    <section className="overview-sharing-shell">
      <div className="overview-sharing-heading overview-entrance pg-reveal" style={{ animationDelay: '300ms' }}>
        <div><h2>Sharing, Rent &amp; Availability</h2><p>View rooms and bed availability by floor</p></div>
        {!readOnly && <div className="overview-sharing-create">
          <button type="button" onClick={() => setCreateOpen((open) => !open)} className="overview-sharing-create-main"><Plus /> Create <ChevronDown /></button>
          {createOpen && <div className="overview-sharing-create-menu">
            <button type="button" onClick={() => { setCreateOpen(false); onAddFloor(); }}>Add Floor</button>
            <button type="button" onClick={() => { setCreateOpen(false); onAddRoom(selectedFloor); }}>Add Room</button>
            <button type="button" onClick={() => { setCreateOpen(false); onAddBeds(); }}>Add Bed</button>
          </div>}
        </div>}
      </div>
      <div className="overview-sharing-carousel overview-entrance pg-reveal" style={{ animationDelay: '380ms' }}>
        <button type="button" aria-label="Previous floors" onClick={() => floorRef.current?.scrollBy({ left: -280, behavior: 'smooth' })}><ChevronLeft /></button>
        <div ref={floorRef} className="overview-sharing-floor-selector" aria-label="Select floor">
          {floors.map((floor) => (
            <button key={floor.id} type="button" onClick={() => setSelectedFloor(floor.id)} className={selectedFloor === floor.id ? 'is-selected' : ''}>
              <strong>{floor.name || `Floor ${floor.floor_number ?? ''}`}</strong>
              <span>{floor.totalRooms ?? rooms.filter((room) => room.floor_id === floor.id).length} rooms</span>
            </button>
          ))}
        </div>
        <button type="button" aria-label="Next floors" onClick={() => floorRef.current?.scrollBy({ left: 280, behavior: 'smooth' })}><ChevronRight /></button>
      </div>
      <div className="overview-sharing-filter-row overview-entrance pg-reveal" style={{ animationDelay: '460ms' }}>
        <label><Filter aria-hidden="true" /><span>Sharing:</span>
          <select value={selectedSharing} onChange={(event) => setSelectedSharing(event.target.value)}>
            <option value="">All Sharing Types</option>
            {sharingOptions.map((option) => <option key={option.id} value={option.id}>{sharingLabel(option.label)}</option>)}
          </select><ChevronDown aria-hidden="true" />
        </label>
        <div className="overview-sharing-filter-counts">
          <div><span className="available"><AnimatedCounter value={availableCount} /> Available</span><span className="occupied"><AnimatedCounter value={occupiedCount} /> Occupied</span></div>
        </div>
      </div>
      {!filteredRooms.length && <p className="overview-sharing-muted">No rooms match the selected floor and sharing type.</p>}
      <div className="overview-sharing-grid overview-entrance pg-reveal" style={{ animationDelay: '540ms' }}>
        {filteredRooms.map((room, index) => {
          const roomBeds = beds.filter((bed) => bed.room_id === room.id);
          const capacity = room.capacity ?? roomBeds.length;
          const availability = roomAvailability(room, roomBeds);
          return (
            <article key={room.id} className="overview-sharing-card" style={{ animationDelay: `${index * 65}ms` }} onClick={() => onRoomClick(room.id, selectedFloor)}>
              <div className="overview-sharing-card-top">
                <h3>Room {room.room_number}</h3>
                <span>{sharingLabel(room.sharing_name ?? sharingById.get(room.sharing_type_id ?? '')?.name)}</span>
              </div>
              <CircularBeds capacity={capacity} beds={roomBeds} onBedClick={() => onRoomClick(room.id, selectedFloor)} />
              <div className="overview-sharing-capacity"><Users aria-hidden="true" /> Capacity: {capacity}</div>
              <div className="overview-sharing-rent">
                <span><CalendarDays aria-hidden="true" /><strong>{formatRent(room.effective_monthly_rent)}</strong> / month</span>
                <span><CalendarDays aria-hidden="true" /><strong>{formatRent(dailyRent(room).replace('₹', ''))}</strong> / day</span>
              </div>
              <div className={`overview-sharing-available ${availability === 'Beds Not Configured' ? 'is-neutral' : availability === 'Fully Occupied' || availability === 'Not Available' ? 'is-full' : 'is-available'}`}>
                <BedDouble aria-hidden="true" /> {availability}
              </div>
            </article>
          );
        })}
      </div>
      <div className="overview-sharing-legend overview-entrance pg-reveal" style={{ animationDelay: '620ms' }}>
        <span><BedDouble />Available</span><span><BedDouble />Occupied</span><span><BedDouble />Reserved</span>
        <span><BedDouble />Maintenance</span><span><BedDouble />Inactive</span>
      </div>
    </section>
  );
}
