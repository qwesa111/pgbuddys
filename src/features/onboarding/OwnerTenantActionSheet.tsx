import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowLeftRight, BedDouble, LoaderCircle, Wallet, X } from 'lucide-react';
import { inr, indianDate, onboardingRpc, refreshOnboarding, Terms } from './onboardingApi';
import { InventoryRow } from '../properties/inventoryApi';
import { transferInventory as inventoryPage, transferRpc, TransferQuote, requestTenantTransfer, refreshTransfers } from '../transfers/transferApi';
import { TransferRequests, TransferTerms } from '../transfers/TransferRequests';
import {
  configuredStayConversionRent,
  previewUnifiedRentalModification,
  requestUnifiedRentalModification,
} from '../rent/rentApi';
import type { UnifiedRentalModificationPreview, StayType } from '../rent/rentApi';
import './ownerTenantManagement.css';

export interface TenantActionPreview {
  action: 'rent' | 'transfer';
  stayId: string | null;
  propertyId: string;
  name: string;
  property: string;
  terms: Terms | null;
}

export function OwnerTenantActionSheet({
  preview,
  onClose,
  onSuccess,
}: {
  preview: TenantActionPreview | null;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}) {
  const content = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  const [rent, setRent] = useState('');
  const [effectiveDate, setEffectiveDate] = useState(indianDate);
  const [floorId, setFloorId] = useState('');
  const [roomId, setRoomId] = useState('');
  const [bedId, setBedId] = useState('');
  const [floors, setFloors] = useState<InventoryRow[]>([]);
  const [rooms, setRooms] = useState<InventoryRow[]>([]);
  const [beds, setBeds] = useState<InventoryRow[]>([]);
  const [sharingTypes, setSharingTypes] = useState<InventoryRow[]>([]);
  const [sharingId, setSharingId] = useState('');
  const [reason, setReason] = useState('Tenant Request');
  const [notes, setNotes] = useState('');
  const [rentReason, setRentReason] = useState('Owner rent revision');
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [closing, setClosing] = useState(false);
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const [transferQuote, setTransferQuote] = useState<TransferQuote | null>(null);
  const [confirmTransfer, setConfirmTransfer] = useState(false);
  const [inventoryTotals, setInventoryTotals] = useState({floors: 0, sharing: 0, rooms: 0, beds: 0});
  const [loadingMore, setLoadingMore] = useState(false);
  const [selectedStayType, setSelectedStayType] = useState<StayType>('MONTHLY');
  const [configuredRentalBase, setConfiguredRentalBase] = useState(0);
  const [unifiedPreview, setUnifiedPreview] = useState<UnifiedRentalModificationPreview | null>(null);
  const [unifiedPreviewLoading, setUnifiedPreviewLoading] = useState(false);
  const [dailyStayDays, setDailyStayDays] = useState(1);
  const [collectionDay, setCollectionDay] = useState<number | null>(null);
  const [dailyDeadlinePolicy, setDailyDeadlinePolicy] = useState<'JOINING_DATE' | 'CHECKOUT_DATE' | 'CUSTOM_DATE'>('CUSTOM_DATE');
  const [dailyDeadlineDate, setDailyDeadlineDate] = useState(indianDate());
  const inventoryScope = useRef('');
  inventoryScope.current = `${preview?.propertyId || ''}:${floorId}:${sharingId}:${roomId}`;

  close.current = onClose;
  useEffect(() => {
    if (!preview) return;
    setError('');
    setTransferQuote(null);
    setConfirmTransfer(false);
    setRent(preview.terms?.agreedRent || '');
    setEffectiveDate(indianDate());
    setFloorId('');
    setRoomId('');
    setBedId('');
    setSharingId('');
    setClosing(false);
    setReason('Tenant Request');
    setNotes('');
    setRentReason('Owner rent revision');
    setIdempotencyKey(crypto.randomUUID());
    setSelectedStayType(preview.terms?.stayType || 'MONTHLY');
    setConfiguredRentalBase(Number(preview.terms?.baseRent || 0));
    setUnifiedPreview(null);
    setDailyStayDays(1);
    setCollectionDay(null);
    setDailyDeadlinePolicy('CUSTOM_DATE');
    setDailyDeadlineDate(indianDate());
  }, [preview]);
  useEffect(() => {
    if (!preview || preview.action !== 'transfer') return;
    let active = true;
    setInventoryLoading(true);
    void Promise.all([
      inventoryPage(preview.propertyId, 'floors', 0, {}, 50),
      inventoryPage(preview.propertyId, 'sharing', 0, floorId ? { floorId } : {}, 50),
    ]).then(([floorResult, sharingResult]) => {
      if (active) {
        setInventoryTotals(current => ({...current, floors: floorResult.totalCount, sharing: sharingResult.totalCount}));
        setFloors(floorResult.items);
        setSharingTypes(sharingResult.items);
      }
    }).catch(error => {
      if (active) { setFloors([]); setSharingTypes([]); setError(error.message); }
    }).finally(() => { if (active) setInventoryLoading(false); });
    return () => { active = false; };
  }, [preview, floorId]);
  useEffect(() => {
    if (!preview || preview.action !== 'transfer' || !floorId || !sharingId) { setRooms([]); return; }
    let active = true;
    void inventoryPage(preview.propertyId, 'rooms', 0, { floorId, sharingId }, 50).then(result => {
      if (active) { setRooms(result.items); setInventoryTotals(current => ({...current, rooms: result.totalCount})); }
    }).catch(error => { if (active) { setRooms([]); setError(error.message); } });
    return () => { active = false; };
  }, [preview, floorId, sharingId]);
  useEffect(() => {
    if (!preview || preview.action !== 'transfer' || !roomId) { setBeds([]); return; }
    let active = true;
    const room = rooms.find(item => item.id === roomId);
    void inventoryPage(preview.propertyId, 'beds', 0, { floorId, roomId, sharingId: room?.sharing_type_id || '' }, 50).then(result => {
      if (active) { setBeds(result.items); setInventoryTotals(current => ({...current, beds: result.totalCount})); }
    }).catch(error => { if (active) { setBeds([]); setError(error.message); } });
    return () => { active = false; };
  }, [preview, floorId, roomId, rooms]);

  useEffect(() => {
    if (!preview || preview.action !== 'rent' || !preview.terms?.bedId) return;
    let active = true;
    if (selectedStayType === preview.terms?.stayType) {
      setConfiguredRentalBase(Number(preview.terms?.baseRent || 0));
      return () => { active = false; };
    }
    void configuredStayConversionRent(
      preview.propertyId,
      preview.terms.bedId,
      preview.terms.roomId,
      preview.terms.bedLabel,
      selectedStayType,
      false,
    ).then((result) => {
      if (!active) return;
      setConfiguredRentalBase(result.baseRent);
      setRent(current => current === '' || current === preview.terms?.agreedRent ? String(result.baseRent) : current);
    }).catch((reason) => {
      if (active) setError(reason instanceof Error ? reason.message : 'Configured target rent could not be loaded.');
    });
    return () => { active = false; };
  }, [preview, selectedStayType]);

  useEffect(() => {
    if (!preview || preview.action !== 'rent' || !preview.stayId) return;
    const numericRent = Number(rent);
    if (!rent.trim() || !Number.isFinite(numericRent) || numericRent < 0) {
      setUnifiedPreview(null);
      return;
    }
    let active = true;
    setUnifiedPreviewLoading(true);
    setUnifiedPreview(null);
    const timer = window.setTimeout(() => {
      void previewUnifiedRentalModification(preview.stayId!, selectedStayType, numericRent, {
        effectiveDate,
        dailyStayDays,
        dailyDeadlinePolicy,
        dailyDeadlineDate,
        graceDays: 5,
        collectionDay,
        ownerNotes: rentReason,
      }).then((result) => {
        if (active) setUnifiedPreview(result);
      }).catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Rental modification preview could not be loaded.');
      }).finally(() => {
        if (active) setUnifiedPreviewLoading(false);
      });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [preview, rent, selectedStayType, effectiveDate, dailyStayDays, dailyDeadlinePolicy, dailyDeadlineDate, collectionDay, rentReason]);

  useEffect(() => {
    if (!preview) return;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = content.current?.closest('[role="dialog"]');
    const buttons = () => Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || []);
    buttons()[0]?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close.current(); }
      if (event.key !== 'Tab') return;
      const available = buttons();
      const first = available[0];
      const last = available[available.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', handleKey);
    return () => { document.removeEventListener('keydown', handleKey); previous?.focus(); };
  }, [preview]);
  useEffect(() => {
    if (!preview) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, [preview]);
  if (!preview) return null;
  const { action, name, property, terms } = preview;
  const editRent = action === 'rent';
  const sourceStayType = terms?.stayType ?? unifiedPreview?.sourceStayType;
  const closeSidebar = () => {
    if (busy || closing) return;
    setClosing(true);
    window.setTimeout(onClose, 260);
  };
  const currentBase = Number(terms?.baseRent || 0);
  const currentAgreed = Number(terms?.agreedRent || 0);
  const destinationBed = beds.find(row => row.id === bedId);
  const revisedBase = editRent ? currentBase : Number(terms?.stayType === 'DAILY'
    ? (destinationBed?.effective_daily_rent ?? destinationBed?.daily_rent ?? 0)
    : (destinationBed?.effective_monthly_rent ?? destinationBed?.monthly_rent ?? 0));
  const revisedRentNumber = Number(rent || 0);
  const revisedBaseEffective = editRent ? (configuredRentalBase || revisedBase || currentBase) : revisedBase;
  const revisedDiscount = Math.max(0, revisedBaseEffective - revisedRentNumber);
  const revisedDiscountPercent = revisedBaseEffective > 0
    ? (revisedDiscount / revisedBaseEffective) * 100
    : 0;
  const rentDifference = revisedRentNumber - (editRent ? currentAgreed : currentAgreed);
  const selectedFloor = floors.find(row => row.id === floorId);
  const selectedRoom = rooms.find(row => row.id === roomId);
  const selectedBed = beds.find(row => row.id === bedId);
  const selectedSharing = sharingTypes.find(row => row.id === sharingId);
  const loadMoreInventory = async (kind: 'floors' | 'sharing' | 'rooms' | 'beds') => {
    if (loadingMore) return;
    setLoadingMore(true);
    const rows = {floors, sharing: sharingTypes, rooms, beds}[kind];
    const scope = inventoryScope.current;
    const filters: Record<string, string> = kind === 'floors' ? {} : kind === 'sharing' ? {floorId} : kind === 'rooms' ? {floorId, sharingId} : {floorId, sharingId, roomId};
    try {
      const next = await inventoryPage(preview.propertyId, kind, rows.length, filters, 50);
      if (scope !== inventoryScope.current) return;
      const merged = [...rows, ...next.items.filter(item => !rows.some(row => row.id === item.id))];
      ({floors: setFloors, sharing: setSharingTypes, rooms: setRooms, beds: setBeds}[kind])(merged);
      setInventoryTotals(current => ({...current, [kind]: next.totalCount}));
    } catch(e) {setError(e instanceof Error ? e.message : 'Inventory could not be loaded');}
    finally {setLoadingMore(false);}
  };
  const submit = async () => {
    if (!preview.stayId) { setError('Active stay not found. Refresh the record and retry.'); return; }
    if (!rentReason.trim() || rentReason.trim().length < 3) {
      setError('A reason of at least 3 characters is required.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (editRent) {
        if (!sourceStayType) {
          throw new Error('Refresh the financial preview to confirm the current stay type.');
        }
        if (selectedStayType === sourceStayType) {
          if (!unifiedPreview?.previewFingerprint) {
            throw new Error('Refresh the financial preview before saving this rent revision.');
          }
          await onboardingRpc('owner_edit_tenant_rent_v1', {
            p_stay_id: preview.stayId,
            p_agreed_rent: Number(rent),
            p_effective_date: effectiveDate,
            p_revision_reason: rentReason,
            p_idempotency_key: idempotencyKey,
            p_expected_stay_type: sourceStayType,
            p_preview_fingerprint: unifiedPreview?.previewFingerprint,
          });
          await refreshOnboarding();
        } else {
          if (!unifiedPreview || unifiedPreviewLoading) throw new Error('The financial preview is not ready.');
          await requestUnifiedRentalModification({
            stayId: preview.stayId,
            targetStayType: selectedStayType,
            agreedRent: Number(rent),
            effectiveDate,
            dailyStayDays,
            dailyDeadlinePolicy,
            dailyDeadlineDate,
            ownerNotes: rentReason,
            idempotencyKey,
            graceDays: 5,
            collectionDay,
          });
          await refreshOnboarding();
        }
      } else {
        if (!bedId) throw new Error('Select a new available bed.');
        if (!confirmTransfer || !transferQuote) {
          setTransferQuote(await transferRpc<TransferQuote>('owner_preview_tenant_transfer_v1', {
            p_stay_id: preview.stayId, p_bed_id: bedId, p_agreed_rent: Number(rent), p_effective_date: indianDate(),
          }));
          setConfirmTransfer(true);
          return;
        }
        await requestTenantTransfer({
          stayId: preview.stayId, bedId, agreedRent: Number(rent),
          effectiveDate: indianDate(), reason, notes,
          idempotencyKey, expectedTerms: transferQuote,
        });
        setConfirmTransfer(false);
        await refreshTransfers();
      }
      onSuccess?.(editRent
        ? (sourceStayType && selectedStayType !== sourceStayType
          ? 'Stay-type rental modification sent to the tenant for approval.'
          : 'Tenant rent revised successfully.')
        : 'Transfer request sent successfully. Waiting for tenant confirmation.');
      setBusy(false);
      setClosing(true);
      window.setTimeout(onClose, 260);
    } catch (reasonValue) {
      setError(reasonValue instanceof Error ? reasonValue.message : 'The change could not be saved. Please retry.');
    } finally {
      setBusy(false);
    }
  };
  return createPortal(
    <div className={`owner-action-sidebar-backdrop ${editRent ? 'is-rent' : 'is-transfer'} ${closing ? 'is-closing' : ''}`} role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) closeSidebar(); }}>
      <aside ref={content} className={`owner-action-sidebar ${editRent ? 'is-rent' : 'is-transfer'} ${closing ? 'is-closing' : ''}`} role="dialog" aria-modal="true" aria-label={editRent ? 'Edit Tenant Rent' : 'Transfer Tenant'}>
        <header className="owner-action-sidebar-header">
          <button type="button" className="owner-action-sidebar-back" aria-label="Back" onClick={closeSidebar}><ArrowLeft size={20} /></button>
          <h1>{editRent ? 'Edit Rent & Stay Type' : 'Transfer Tenant'}</h1>
          <button type="button" className="owner-action-sidebar-close" aria-label="Close" onClick={closeSidebar}><X size={20} /></button>
        </header>

        <div className="owner-action-sidebar-body">
          <section className="owner-action-card owner-action-card-green owner-action-tenant-details">
            <h2>Tenant Details</h2>
            <div className="owner-action-card-grid">
              <div><span>Tenant</span><strong>{name || 'Unfinished draft'}</strong></div>
              <div><span>PG</span><strong>{property || 'Property unavailable'}</strong></div>
              {terms && <div><span>Floor</span><strong>{terms.floorName || 'Not available'}</strong></div>}
              {terms && <div><span>Room / Bed</span><strong>{terms.roomNumber} / {terms.bedLabel}</strong></div>}
              {terms && <div><span>Sharing</span><strong>{terms.sharingName || 'Not available'}</strong></div>}
              {terms && <div><span>Joining date</span><strong>{terms.joiningDate || 'Not available'}</strong></div>}
              {terms && <div><span>Stay type</span><strong>{terms.stayType === 'DAILY' ? 'Daily' : 'Monthly'}</strong></div>}
            </div>
          </section>

          {editRent ? <>
            <section className="owner-action-card owner-action-card-blue">
              <h2><Wallet size={18} />Current Rent</h2>
              <dl className="owner-action-stat-grid">
                <div><dt>Base rent</dt><dd>{terms ? inr(terms.baseRent) : 'Not available'}</dd></div>
                <div><dt>Discount</dt><dd>{terms ? inr(terms.discount) : 'Not available'}</dd></div>
                <div><dt>Agreed rent</dt><dd>{terms ? inr(terms.agreedRent) : 'Not available'}</dd></div>
                <div><dt>Billing frequency</dt><dd>{terms?.stayType === 'DAILY' ? 'Daily' : 'Monthly'}</dd></div>
              </dl>
            </section>

            <section className="owner-action-card owner-action-card-purple">
              <h2><Wallet size={18} />Revised Rent</h2>
              <div className="owner-action-fields">
                <label>Stay Type
                  <select value={selectedStayType} onChange={event => {
                    const next = event.target.value as StayType;
                    setSelectedStayType(next);
                    setUnifiedPreview(null);
                  }}>
                    <option value="DAILY">Daily</option>
                    <option value="MONTHLY">Monthly</option>
                  </select>
                </label>
                <p className="owner-action-change-indicator">
                  {!sourceStayType
                    ? 'Confirming current stay type…'
                    : selectedStayType === sourceStayType
                    ? `${selectedStayType === 'DAILY' ? 'Daily' : 'Monthly'} Rent Revision`
                    : `${sourceStayType === 'DAILY' ? 'Daily' : 'Monthly'} → ${selectedStayType === 'DAILY' ? 'Daily' : 'Monthly'} Conversion`}
                </p>
                <label>Revised agreed rent
                  <input type="number" min="0" step="0.01" value={rent} onChange={event => setRent(event.target.value)} />
                </label>
                <div className="owner-action-rent-summary">
                  <div><span>Discount amount</span><strong>{inr(revisedDiscount.toFixed(2))}</strong></div>
                  <div><span>Discount percentage</span><strong>{revisedDiscountPercent.toFixed(2)}%</strong></div>
                  <div><span>Additional rent</span><strong>{inr(Math.max(0, revisedRentNumber - revisedBaseEffective).toFixed(2))}</strong></div>
                  <div><span>Configured base rent</span><strong>{inr(configuredRentalBase ? configuredRentalBase.toFixed(2) : revisedBaseEffective.toFixed(2))}</strong></div>
                  <div className="owner-action-final-rent"><span>Final agreed rent</span><strong>{inr(revisedRentNumber.toFixed(2))}</strong></div>
                </div>
                <label>Effective date
                  <input type="date" min={new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })} max={new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })} value={effectiveDate} onChange={event => setEffectiveDate(event.target.value)} />
                </label>
                <label>Reason for rent revision
                  <input type="text" maxLength={500} value={rentReason} onChange={event => setRentReason(event.target.value)} />
                </label>
              </div>
            </section>

            {sourceStayType && selectedStayType !== sourceStayType && (
              <section className="owner-action-card owner-action-card-neutral">
                <h2>Billing Configuration</h2>
                {selectedStayType === 'DAILY' ? (
                  <div className="owner-action-fields">
                    <label>Daily stay duration
                      <input type="number" min="1" max="3650" value={dailyStayDays} onChange={event => setDailyStayDays(Number(event.target.value))} />
                    </label>
                    <label>Collection deadline policy
                      <select value={dailyDeadlinePolicy} onChange={event => setDailyDeadlinePolicy(event.target.value as typeof dailyDeadlinePolicy)}>
                        <option value="JOINING_DATE">Joining date</option>
                        <option value="CHECKOUT_DATE">Checkout date</option>
                        <option value="CUSTOM_DATE">Custom date</option>
                      </select>
                    </label>
                    {dailyDeadlinePolicy === 'CUSTOM_DATE' && (
                      <label>Collection date
                        <input type="date" value={dailyDeadlineDate} onChange={event => setDailyDeadlineDate(event.target.value)} />
                      </label>
                    )}
                  </div>
                ) : (
                  <div className="owner-action-fields">
                    <label>Monthly collection day
                      <input type="number" min="1" max="31" value={collectionDay ?? ''} onChange={event => setCollectionDay(event.target.value ? Number(event.target.value) : null)} />
                    </label>
                  </div>
                )}
              </section>
            )}

            <section className="owner-action-card owner-action-card-green">
              <h2>Financial Settlement Preview</h2>
              {unifiedPreviewLoading ? (
                <p className="owner-action-loading"><LoaderCircle size={16} className="animate-spin" /> Calculating authoritative settlement…</p>
              ) : unifiedPreview ? (
                <dl className="owner-action-stat-grid">
                  <div><dt>Revised invoice amount</dt><dd>{inr(String(unifiedPreview.proposedStay.newInvoiceAmount ?? unifiedPreview.proposedStay.dailyTotal ?? 0))}</dd></div>
                  <div><dt>Final agreed rent</dt><dd>{inr(String(unifiedPreview.proposedStay.agreedRent ?? revisedRentNumber))}</dd></div>
                  {unifiedPreview.settlement && (
                    <>
                      {unifiedPreview.settlement.originalCurrentInvoiceOutstanding !== undefined && (
                        <div><dt>Current invoice outstanding before</dt><dd>{inr(String(unifiedPreview.settlement.originalCurrentInvoiceOutstanding))}</dd></div>
                      )}
                      {unifiedPreview.settlement.revisedCurrentOutstanding !== undefined && (
                        <div><dt>Revised current invoice outstanding</dt><dd>{inr(String(unifiedPreview.settlement.revisedCurrentOutstanding))}</dd></div>
                      )}
                      {unifiedPreview.settlement.historicalOutstanding !== undefined && (
                        <div><dt>Historical outstanding</dt><dd>{inr(String(unifiedPreview.settlement.historicalOutstanding))}</dd></div>
                      )}
                      {unifiedPreview.settlement.otherUnchangedInvoiceOutstanding !== undefined && (
                        <div><dt>Other invoice outstanding</dt><dd>{inr(String(unifiedPreview.settlement.otherUnchangedInvoiceOutstanding))}</dd></div>
                      )}
                      {unifiedPreview.settlement.totalOutstanding !== undefined && (
                        <div><dt>Total outstanding after modification</dt><dd>{inr(String(unifiedPreview.settlement.totalOutstanding))}</dd></div>
                      )}
                      {unifiedPreview.settlement.existingAvailableCredit !== undefined && (
                        <div><dt>Existing unallocated payments</dt><dd>{inr(String(unifiedPreview.settlement.existingAvailableCredit))}</dd></div>
                      )}
                      {unifiedPreview.settlement.releasedExcessAllocation !== undefined && (
                        <div><dt>Credit released by this change</dt><dd>{inr(String(unifiedPreview.settlement.releasedExcessAllocation))}</dd></div>
                      )}
                      {unifiedPreview.settlement.creditAppliedToNewInvoice !== undefined && (
                        <div><dt>Credit applied to new invoice</dt><dd>{inr(String(unifiedPreview.settlement.creditAppliedToNewInvoice))}</dd></div>
                      )}
                      {unifiedPreview.settlement.remainingCredit !== undefined && (
                        <div><dt>Remaining authorized credit</dt><dd>{inr(String(unifiedPreview.settlement.remainingCredit))}</dd></div>
                      )}
                      {unifiedPreview.settlement.newInvoiceOutstanding !== undefined && (
                        <div><dt>New invoice outstanding</dt><dd>{inr(String(unifiedPreview.settlement.newInvoiceOutstanding))}</dd></div>
                      )}
                    </>
                  )}
                </dl>
              ) : (
                <p>Enter a valid agreed rent to calculate the settlement.</p>
              )}
            </section>

            <section className="owner-action-card owner-action-comparison">
              <h2>Rent Comparison</h2>
              <div className="owner-action-comparison-grid">
                <div><span>Current rent</span><strong>{inr(terms?.agreedRent)}</strong></div>
                <div><span>Revised rent</span><strong>{inr(revisedRentNumber.toFixed(2))}</strong></div>
              </div>
              {rent && <p className={rentDifference > 0 ? 'owner-action-increase' : rentDifference < 0 ? 'owner-action-decrease' : 'owner-action-same'}>{rentDifference === 0 ? 'No rent change' : `${rentDifference > 0 ? 'Increase' : 'Decrease'} of ${inr(Math.abs(rentDifference).toFixed(2))}`}</p>}
            </section>
          </> : <>
            <section className="owner-action-card owner-action-card-blue owner-action-current-accommodation">
              <h2><BedDouble size={18} />Current Accommodation</h2>
              <dl className="owner-action-stat-grid">
                <div><dt>Floor</dt><dd>{terms?.floorName || 'Not available'}</dd></div>
                <div><dt>Room / Bed</dt><dd>{terms ? `${terms.roomNumber} / ${terms.bedLabel}` : 'Not available'}</dd></div>
                <div><dt>Sharing type</dt><dd>{terms?.sharingName || 'Not available'}</dd></div>
                <div><dt>Base rent</dt><dd>{terms ? inr(terms.baseRent) : 'Not available'}</dd></div>
                <div><dt>Discount</dt><dd>{terms ? inr(terms.discount) : 'Not available'}</dd></div>
                <div><dt>Agreed rent</dt><dd>{terms ? inr(terms.agreedRent) : 'Not available'}</dd></div>
              </dl>
            </section>

            <section className="owner-action-card owner-action-card-green">
              <h2><ArrowLeftRight size={18} />New Accommodation</h2>
              {inventoryLoading ? <div className="owner-action-loading">Loading available inventory…</div> : <div className="owner-action-fields owner-action-inventory-grid">
                <label>Floor<select value={floorId} onChange={event => { setFloorId(event.target.value); setSharingId(''); setRoomId(''); setBedId(''); }}><option value="">Select floor</option>{floors.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
                <label>Sharing type<select value={sharingId} onChange={event => { setSharingId(event.target.value); setRoomId(''); setBedId(''); }}><option value="">Select sharing type</option>{sharingTypes.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
                <label>Room<select value={roomId} disabled={!floorId || !sharingId} onChange={event => { setRoomId(event.target.value); setBedId(''); }}><option value="">Select room</option>{rooms.map(row => <option key={row.id} value={row.id}>{row.room_number}</option>)}</select></label>
                <label>Available bed<select value={bedId} disabled={!roomId} onChange={event => { setBedId(event.target.value); const bed = beds.find(row => row.id === event.target.value); if (bed) { const nextRent = terms?.stayType === 'DAILY' ? (bed.effective_daily_rent ?? bed.daily_rent) : (bed.effective_monthly_rent ?? bed.monthly_rent); setRent(String(nextRent ?? terms?.baseRent ?? '')); } }}><option value="">Select available bed</option>{beds.filter(row => row.id !== terms?.bedId).map(row => <option key={row.id} value={row.id}>{row.label || row.code}</option>)}</select></label>
              </div>}
            </section>

            <div className="on-actions">{(['floors','sharing','rooms','beds'] as const).map(kind => inventoryTotals[kind] > {floors, sharing: sharingTypes, rooms, beds}[kind].length && <button key={kind} type="button" disabled={loadingMore || (kind !== 'floors' && !floorId) || (kind === 'rooms' && !sharingId) || (kind === 'beds' && !roomId)} onClick={() => void loadMoreInventory(kind)}>Load more {kind}</button>)}</div>
            <section className="owner-action-card owner-action-card-purple">
              <h2><Wallet size={18} />New Rent Details</h2>
              <div className="owner-action-fields">
                <div className="owner-action-rent-summary">
                  <div><span>Destination base rent</span><strong>{inr(String(revisedBaseEffective))}</strong></div>
                  <div><span>Discount amount</span><strong>{inr(revisedDiscount.toFixed(2))}</strong></div>
                  <div><span>Discount percentage</span><strong>{revisedDiscountPercent.toFixed(2)}%</strong></div>
                  <div className="owner-action-final-rent"><span>Final rent</span><strong>{inr(revisedRentNumber.toFixed(2))}</strong></div>
                </div>
                <label>Editable agreed rent
                  <input type="number" min="0" max={revisedBaseEffective} step="0.01" value={rent} onChange={event => setRent(event.target.value)} />
                </label>
              </div>
            </section>

            <section className="owner-action-card owner-action-comparison owner-action-transfer-summary">
              <h2>Transfer Summary</h2><p>{rentDifference === 0 ? 'No rent change' : `${rentDifference > 0 ? 'Rent increased' : 'Rent decreased'} by ${inr(Math.abs(rentDifference).toFixed(2))}`}</p>
              <div className="owner-action-transfer-compare">
                <div>
                  <span>Current · {property}</span>
                  <strong>Floor {terms?.floorName || 'Not available'} · Room {terms?.roomNumber || '—'} · Bed {terms?.bedLabel || '—'}</strong>
                  <small>{terms?.sharingName || 'Not available'} · {inr(terms?.agreedRent)}</small>
                </div>
                <ArrowLeftRight size={18} />
                <div>
                  <span>New · {property}</span>
                  <strong>
                    Floor <span className={selectedFloor && selectedFloor.id !== terms?.floorId ? 'is-changed' : undefined}>{selectedFloor?.name || '—'}</span>
                    {' · '}Room <span className={selectedRoom && selectedRoom.id !== terms?.roomId ? 'is-changed' : undefined}>{selectedRoom?.room_number || '—'}</span>
                    {' · '}Bed <span className={selectedBed && selectedBed.id !== terms?.bedId ? 'is-changed' : undefined}>{selectedBed?.label || selectedBed?.code || '—'}</span>
                  </strong>
                  <small>
                    <span className={selectedSharing && selectedSharing.id !== terms?.sharingId ? 'is-changed' : undefined}>{selectedSharing?.name || terms?.sharingName || 'Not available'}</span>
                    {' · '}<span className={terms && rentDifference !== 0 ? 'is-changed' : undefined}>{inr(revisedRentNumber.toFixed(2))}</span>
                  </small>
                </div>
              </div>
            </section>

            <section className="owner-action-card owner-action-card-neutral">
              <h2>Additional Details</h2>
              <div className="owner-action-fields">
                <label>Transfer reason
                  <select value={reason} onChange={event => setReason(event.target.value)}>{['Tenant Request','Room Upgrade','Room Downgrade','Maintenance','Sharing Change','Other'].map(value => <option key={value}>{value}</option>)}</select>
                </label>
                <label>Optional notes
                  <textarea maxLength={2000} value={notes} onChange={event => setNotes(event.target.value)} />
                </label>
              </div>
            </section>
          </>}

          {!editRent && preview.stayId && <TransferRequests owner stayId={preview.stayId} />}
          {error && <p className="on-error owner-action-inline-error" role="alert">{error}</p>}
          <p className="on-notice" role="status">
            {editRent
            ? (selectedStayType === terms?.stayType
              ? 'The revised agreed rent applies to the eligible current invoice and future generated billing cycles. Excess allocations are released as tenant credit without changing the actual payment record.'
              : 'The previous billing period will be settled and the new stay type will take effect after tenant approval and the selected effective date. Eligible advance credit will be applied to the new invoice.')
            : 'The tenant must accept this request in My Requests before the accommodation transfer can take effect. Current accommodation and rent remain unchanged while awaiting acceptance. If rent changes, an eligible current-cycle invoice is recalculated after acceptance; historical invoices and recorded payments are preserved.'}
          </p>
        </div>

        {!editRent && confirmTransfer && transferQuote && <div className="transfer-confirm" role="alertdialog" aria-modal="true" aria-labelledby="transfer-confirm-title">
          <section className="transfer-confirm-dialog">
            <header className="transfer-confirm-header">
              <div><h2 id="transfer-confirm-title">Transfer Request</h2><p>{name}<span aria-hidden="true"> · </span>{property}</p></div>
              <button type="button" className="transfer-confirm-close" aria-label="Close transfer request" disabled={busy} onClick={() => setConfirmTransfer(false)}><X size={20}/></button>
            </header>
            <div className="transfer-confirm-body">
              <div className="transfer-comparison transfer-confirm-comparison">
                <TransferTerms title="Current Accommodation" terms={transferQuote.sourceTerms}/>
                <TransferTerms title="Proposed Accommodation" terms={transferQuote.proposedTerms} compareTo={transferQuote.sourceTerms}/>
              </div>
              <section className="transfer-confirm-details" aria-label="Additional details">
                <h3>Additional details</h3>
                <dl><dt>Transfer reason</dt><dd>{reason}</dd><dt>Notes</dt><dd>{notes || 'None'}</dd></dl>
              </section>
              <section className="transfer-confirm-info" aria-label="Transfer information">
                <p><strong>Immediate execution:</strong> The transfer takes effect when the tenant accepts.</p>
                {Number(transferQuote.proposedTerms.agreedRent) === Number(transferQuote.sourceTerms.agreedRent)
                  ? <p className="transfer-confirm-no-rent"><span aria-hidden="true"/>No rent change</p>
                  : <p>Revised rent applies from {transferQuote.rentApplicableDate} (India time). {transferQuote.sourceTerms.stayType === 'MONTHLY'
                    ? 'An eligible current-cycle invoice may be recalculated for its full invoice period using the existing monthly proration rules, including days before the transfer.'
                    : 'Existing issued daily invoices cannot be repriced.'}</p>}
                <p className="transfer-confirm-consent">Tenant acceptance is required. No changes take effect before the tenant accepts.</p>
              </section>
              {error && <p role="alert" className="transfer-error">{error}</p>}
            </div>
            <footer className="transfer-confirm-footer">
              <button type="button" disabled={busy} onClick={() => setConfirmTransfer(false)}>Back</button>
              <button type="button" className="transfer-confirm-submit" disabled={busy} onClick={() => void submit()}>{busy && <LoaderCircle size={16} className="animate-spin"/>}{busy ? 'Sending...' : 'Send Transfer Request'}</button>
            </footer>
          </section>
        </div>}
        <footer className="owner-action-sidebar-footer">
          <button type="button" className="owner-action-cancel" disabled={busy} onClick={closeSidebar}>Cancel</button>
          <button type="button" className="owner-action-primary" disabled={busy || !rent || unifiedPreviewLoading || (editRent && !unifiedPreview) || (!editRent && !bedId)} onClick={() => void submit()}>{busy && <LoaderCircle size={16} className="animate-spin" />}{busy ? 'Saving…' : editRent ? (selectedStayType === sourceStayType ? 'Confirm Rent Revision' : 'Send Request to Tenant') : 'Send Transfer Request'}</button>
        </footer>
      </aside>
    </div>,
    document.body
  );
}
