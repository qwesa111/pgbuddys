import { supabase } from '../../lib/supabase';
import { inventoryPage, invalidateInventory } from '../properties/inventoryApi';
import type { InventoryRow } from '../properties/inventoryApi';

export type BillingModel = 'DAILY' | 'MONTHLY_JOINING_DATE' | 'MONTHLY_FIXED_DATE';
export type PaymentMethod = 'UPI' | 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'OTHER';

export interface BillingSettings {
  property_id: string;
  monthly_model: 'JOINING_DATE' | 'FIXED_DATE';
  fixed_billing_day: number | null;
  grace_days: number;
  due_soon_days: number;
  proration_method: 'STANDARD_30' | 'ACTUAL_CALENDAR';
  daily_deadline_policy: 'JOINING_DATE' | 'CHECKOUT_DATE' | 'CUSTOM_DATE';
  daily_deadline_date: string | null;
  partial_payments_enabled: boolean;
}

export interface RentCard {
  stay_id: string;
  tenant_name: string;
  mobile: string;
  room_number: string | null;
  bed_label: string | null;
  joining_date: string;
  planned_checkout: string | null;
  stay_type: 'MONTHLY' | 'DAILY';
  agreed_rent: number;
  billing_model: BillingModel | null;
  agreement_id: string | null;
  invoice_id: string | null;
  invoice_number: string | null;
  period_start: string | null;
  period_end: string | null;
  period_rent: number;
  original_period_rent?: number;
  adjustment_debit?: number;
  adjustment_credit?: number;
  period_paid: number;
  period_outstanding: number;
  total_outstanding: number;
  overdue_outstanding: number;
  allocation_inconsistency: boolean;
  overallocated_invoice_ids: string[];
  previous_arrears: number;
  unpaid_invoice_ids: string[];
  oldest_unpaid_due: string | null;
  oldest_unpaid_deadline: string | null;
  max_overdue_days: number;
  billing_state: 'BILLING_SETUP_REQUIRED' | 'INVOICE_NOT_GENERATED' | null;
  payment_progress: 'UNPAID' | 'PARTIAL' | 'PAID' | null;
  deadline_urgency: 'UPCOMING' | 'DUE_SOON' | 'DUE_TODAY' | 'IN_GRACE_PERIOD' | 'OVERDUE' | null;
}

export interface RentCardV2 {
  primary_status?: string;
  stay_type_effective_date?: string | null;
  actual_checkout_date?: string | null;
  due_soon_days?: number;
  deadline_invoice_number?: string | null;
  stay_id: string;
  onboarding_id: string;
  property_id: string;
  stay_status: 'ACTIVE' | 'ENDED';
  tenant_name: string;
  mobile: string;
  alternate_mobile: string | null;
  email: string | null;
  photo_media_id: string | null;
  room_id: string | null;
  room_number: string | null;
  room_name: string | null;
  bed_id: string | null;
  bed_code: string | null;
  bed_label: string | null;
  floor_id: string | null;
  floor_name: string | null;
  floor_number: number | null;
  sharing_type_id: string | null;
  sharing_type_name: string | null;
  sharing_capacity: number | null;
  joining_date: string;
  planned_checkout: string | null;
  ended_at: string | null;
  stay_type: 'MONTHLY' | 'DAILY';
  stay_days: number | null;
  base_rent: number;
  agreed_rent: number;
  discount: number;
  security_deposit: number | null;
  pricing_source: string;
  terms: Record<string, unknown>;
  agreement_id: string | null;
  billing_model: BillingModel | null;
  anchor_day: number | null;
  billing_start_date: string | null;
  effective_date: string | null;
  grace_days: number | null;
  proration_method: 'STANDARD_30' | 'ACTUAL_CALENDAR' | null;
  deadline_policy: 'JOINING_DATE' | 'CHECKOUT_DATE' | 'CUSTOM_DATE' | null;
  deadline_date: string | null;
  agreement_status: 'ACTIVE' | 'SUPERSEDED' | 'CANCELLED' | null;
  terms_snapshot: Record<string, unknown> | null;
  period_rent: number;
  period_paid: number;
  period_outstanding: number;
  previous_arrears: number;
  total_outstanding: number;
  overdue_outstanding: number;
  allocation_inconsistency: boolean;
  overallocated_invoice_ids: string[];
  unpaid_invoice_ids: string[];
  invoice_id: string | null;
  invoice_number: string | null;
  invoice_type: 'DAILY_STAY' | 'MONTHLY_FULL' | 'MONTHLY_PRORATED' | null;
  period_start: string | null;
  period_end: string | null;
  chargeable_days: number | null;
  invoice_amount: number | null;
  original_due_date: string | null;
  final_payment_deadline: string | null;
  calculation_snapshot: Record<string, unknown> | null;
  invoice_paid_amount: number | null;
  oldest_unpaid_due: string | null;
  oldest_unpaid_deadline: string | null;
  max_overdue_days: number;
  billing_state: 'BILLING_SETUP_REQUIRED' | 'NOT_INVOICED' | null;
  payment_state: 'BILLING_SETUP_REQUIRED' | 'NOT_INVOICED' | 'UNPAID' | 'PARTIAL' | 'PAID';
  current_payment_state: 'UNPAID' | 'PARTIAL' | 'PAID' | null;
  deadline_state: 'UPCOMING' | 'DUE_SOON' | 'DUE_TODAY' | 'WITHIN_GRACE_PERIOD' | 'DEADLINE_TODAY' | 'OVERDUE' | null;
  last_payment_id: string | null;
  last_receipt_number: string | null;
  last_payment_date: string | null;
  last_payment_amount: number | null;
  rent_covered_until: string | null;
  as_of_date: string;
  cycle_total_days: number | null;
  cycle_completed_days: number | null;
  cycle_remaining_days: number | null;
  cycle_current_day: number | null;
  days_until_due: number | null;
  grace_days_remaining: number;
  overdue_days: number;
  current_cycle_invoice_id: string | null;
  current_cycle_start: string | null;
  current_cycle_end: string | null;
  current_cycle_total_days: number | null;
  current_cycle_completed_days: number | null;
  current_cycle_remaining_days: number | null;
  current_cycle_current_day: number | null;
  next_billing_date: string | null;
  days_until_next_billing: number | null;
  stay_completed_days: number | null;
  stay_remaining_days: number | null;
  checkout_remaining_days: number | null;
  checkout_today: boolean;
  checkout_overdue_days: number;
}

export interface RentSummary {
  expectedRent: number;
  originalExpectedRent?: number;
  adjustmentDebit?: number;
  adjustmentCredit?: number;
  collectedRent: number;
  outstandingRent: number;
  previousArrears: number;
  overdueRent: number;
  totalOverdueOutstanding: number;
  cashReceived: number;
  collectionPercentage: number;
}

export interface RentFilterFacets {
  floors: Array<{ id: string; name: string }>;
  rooms: Array<{ id: string; name: string; floorId: string | null }>;
}

export interface RentSummaryV2 {
  status_contract_version?: number;
  unpaid_tenant_count?: number;
  active_tenant_count?: number;
  not_invoiced_tenant_count?: number;
  expected_rent: number;
  original_expected_rent?: number;
  adjustment_debit?: number;
  adjustment_credit?: number;
  allocated_rent: number;
  outstanding_rent: number;
  previous_arrears: number;
  total_outstanding: number;
  overdue_outstanding: number;
  cash_received: number;
  collection_percentage: number;
  paid_tenant_count: number;
  partial_tenant_count: number;
  due_soon_tenant_count: number;
  overdue_tenant_count: number;
  allocation_inconsistency_count: number;
  current_monthly_agreed_rent?: number;
  current_daily_agreed_rent?: number;
  as_of_date: string;
  period_start: string;
  period_end: string;
}

export interface TenantDetails {
  card: RentCardV2;
  stay: Record<string, unknown>;
  tenant: Record<string, unknown>;
  property: Record<string, unknown>;
  room: Record<string, unknown> | null;
  bed: Record<string, unknown> | null;
  floor: Record<string, unknown> | null;
  sharing: Record<string, unknown> | null;
  agreement: Record<string, unknown> | null;
  billing_settings: BillingSettings | null;
  partial_payments_enabled: boolean;
  as_of_date: string;
}

export type StayType = 'DAILY' | 'MONTHLY';

export interface StayConversionSettlementInvoice {
  invoiceId: string;
  invoiceNumber: string;
  periodStart: string;
  periodEnd: string;
  previousAmount: number;
  revisedAmount: number;
  chargeableDays: number;
  activeAllocations: number;
}

export interface StayConversionSettlement {
  invoices: StayConversionSettlementInvoice[];
  actualPayments: number;
  activeAllocations: number;
  availableCredit: number;
  outstandingBefore: number;
  outstandingAfterSettlement: number;
  reduction: number;
}

export interface StayConversionTerms {
  stayType: StayType;
  billingModel: string;
  effectiveDate: string;
  plannedCheckout?: string | null;
  dailyDurationDays?: number;
  collectionDay?: number | null;
  baseRent: number;
  discount: number;
  agreedRent: number;
  dailyTotal?: number;
  monthlyBillingPeriod?: {
    periodStart: string;
    periodEnd: string;
    chargeableDays: number;
    amount: number;
    invoiceType: string;
  };
  originalDueDate?: string;
  finalPaymentDeadline?: string;
  deadlinePolicy?: string;
  deadlineDate?: string | null;
  graceDays: number;
  securityDeposit: number | null;
  newInvoiceAmount?: number;
  expectedOutstanding?: number;
  estimated?: boolean;
  settlement?: StayConversionSettlement;
  ownerNotes?: string | null;
  [key: string]: unknown;
}

export interface StayConversionPreview {
  tenantName: string;
  stayId: string;
  propertyId: string;
  tenantUserId: string;
  propertyName: string;
  sourceStayType: StayType;
  targetStayType: StayType;
  currentStay: Record<string, unknown> & {
    stayType: StayType;
    joiningDate: string;
    stayTypeEffectiveDate?: string | null;
    plannedCheckout?: string | null;
    days?: number | null;
    billingModel: string;
    agreedRent: number;
    baseRent: number;
    discount: number;
    securityDeposit: number | null;
    outstandingBalance: number;
    currentBillingPeriod: (Record<string, unknown> & {
      invoiceAmount?: number;
      amountPaid?: number;
      outstandingAmount?: number;
      originalDueDate?: string;
      finalPaymentDeadline?: string;
    }) | null;
    room: string;
    bed: string;
  };
  proposedStay: StayConversionTerms;
  effectiveDate: string;
  suggestedEffectiveDate: string;
  requestable: boolean;
}

export interface StayConversionListItem {
  id: string;
  stayId: string;
  propertyId: string;
  propertyName: string;
  tenantName: string;
  sourceStayType: StayType;
  targetStayType: StayType;
  effectiveDate: string;
  requestVersion: number;
  status: string;
  createdAt: string;
  updatedAt: string;
  oldAgreedRent: number;
  newAgreedRent: number;
  oldBaseRent: number;
  newBaseRent: number;
  collectionDate: string;
  collectionDay: number | null;
  dailyStayDuration: number | null;
  plannedCheckout: string | null;
  financialPreview: StayConversionTerms;
}

export interface StayConversionRequest {
  ownerName?: string;
  id: string;
  stay_id: string;
  property_id: string;
  tenant_user_id: string;
  source_stay_type: StayType;
  target_stay_type: StayType;
  source_agreement_id: string;
  effective_date: string;
  request_version: number;
  status: string;
  source_terms_snapshot: StayConversionPreview['currentStay'];
  proposed_terms_snapshot: StayConversionTerms & { requestPayload?: Record<string, unknown> };
  owner_notes: string | null;
  tenant_consented_by: string | null;
  tenant_consented_at: string | null;
  consent_version: number | null;
  execution_details: Record<string, unknown>;
  propertyName: string;
  tenantName: string;
  events: Array<{ event: string; detail: Record<string, unknown>; createdAt: string }>;
}

export interface InvoiceHistoryRow {
  id: string;
  invoice_number: string;
  invoice_type: 'DAILY_STAY' | 'MONTHLY_FULL' | 'MONTHLY_PRORATED';
  billing_model: BillingModel;
  period_start: string;
  period_end: string;
  chargeable_days: number;
  agreed_rent: number;
  discount_snapshot: number;
  invoice_amount: number;
  paid_amount: number;
  balance: number;
  original_due_date: string;
  final_payment_deadline: string;
  lifecycle_status: 'ISSUED' | 'VOID';
  payment_state: 'VOID' | 'UNPAID' | 'PARTIAL' | 'PAID';
  created_at: string;
  allocations: Array<{ payment_id: string; amount: number; received_date: string; receipt_number: string; reversed_at: string | null }>;
}

export interface TenantPaymentHistoryRow {
  id: string;
  property_id: string;
  stay_id: string;
  amount: number;
  method: PaymentMethod;
  received_date: string;
  reference: string | null;
  notes: string | null;
  receipt_number: string;
  media_id: string | null;
  recorded_at: string;
  reversed_at: string | null;
  reversed_by: string | null;
  reversal_reason: string | null;
  allocations: Array<{ invoice_id: string; invoice_number: string; period_start: string; period_end: string; amount: number }>;
}

export interface PaymentHistoryRow {
  id: string;
  property_id: string;
  stay_id: string;
  tenant_name: string;
  amount: number;
  method: PaymentMethod;
  received_date: string;
  receipt_number: string;
  reference: string | null;
  notes: string | null;
  recorded_at: string;
  reversed_at: string | null;
  reversal_reason: string | null;
  media_id: string | null;
}

export interface PaymentHistoryV2Row extends PaymentHistoryRow {
  mobile: string;
  property_name: string;
  floor_id: string | null;
  floor_name: string | null;
  room_id: string | null;
  room_number: string | null;
  room_name: string | null;
  bed_label: string | null;
  allocated_amount: number;
  effective_media_id: string | null;
  recorded_by: string;
  recorded_by_name: string | null;
  reversed_by: string | null;
  logical_payment_id: string;
  correction_status: 'RECORDED' | 'CORRECTED' | 'SUPERSEDED' | 'REVERSED';
  last_edited_at: string | null;
  last_edited_by: string | null;
  last_edited_by_name: string | null;
}

export interface PaymentHistoryFilters {
  from?: string | null;
  through?: string | null;
  search?: string;
  method?: PaymentMethod | null;
  status?: 'ALL' | 'CURRENT' | 'HISTORICAL';
  correction?: 'ALL' | 'ORIGINAL' | 'CORRECTED';
  stayId?: string | null;
  floorId?: string | null;
  roomId?: string | null;
  limit?: number;
  offset?: number;
}

export interface PaymentHistorySummary {
  received: number;
  allocated: number;
  cash: number;
  upi: number;
  bankTransfer: number;
  card: number;
  other: number;
  digital: number;
  paymentCount: number;
  correctedCount: number;
}

export interface PaymentHistoryPage {
  items: PaymentHistoryV2Row[];
  total: number;
  summary: PaymentHistorySummary;
  facets: {
    floors: Array<{ id: string; name: string }>;
    rooms: Array<{ id: string; name: string }>;
  };
}

export interface PaymentCorrectionPreview {
  originalAmount: number;
  correctedAmount: number;
  difference: number;
  previousAffectedInvoiceOutstanding: number;
  updatedAffectedInvoiceOutstanding: number;
  previousTotalOutstanding: number;
  updatedTotalOutstanding: number;
  availableAfterCorrection: number;
  replacementAllocationsTotal: number;
  correctedAmountUnallocated: number;
  previousAuthorizedCredit: number;
  updatedAuthorizedCredit: number;
  separatelyValidatedPreexistingUnallocated: number;
  previewFingerprint: string;
  previousAllocations: Array<{
    invoiceId: string;
    invoiceNumber: string;
    periodStart: string;
    periodEnd: string;
    amount: number;
  }>;
  invoiceChanges: Array<{
    invoiceId: string;
    invoiceNumber: string;
    periodStart: string;
    periodEnd: string;
    previousAllocation: number;
    updatedAllocation: number;
    previousOutstanding: number;
    updatedOutstanding: number;
    outstandingChange: number;
  }>;
  allocations: Array<{
    invoiceId: string;
    invoiceNumber: string;
    periodStart: string;
    periodEnd: string;
    amount: number;
  }>;
}

export interface PaymentCorrectionHistoryEntry {
  id: string;
  previous_payment_id: string;
  replacement_payment_id: string;
  previous_values: Record<string, unknown>;
  updated_values: Record<string, unknown>;
  previous_allocations: Array<Record<string, unknown>>;
  updated_allocations: Array<Record<string, unknown>>;
  previous_affected_invoice_outstanding: number;
  updated_affected_invoice_outstanding: number;
  previous_total_outstanding: number;
  updated_total_outstanding: number;
  previous_media_id: string | null;
  updated_media_id: string | null;
  reason: string;
  explanation: string | null;
  edited_by: string;
  edited_by_name: string | null;
  edited_at: string;
  previous_receipt_number: string;
  replacement_receipt_number: string;
}

export interface PaymentReceiptV2 {
  payment: PaymentHistoryV2Row & { effective_media_id: string | null };
  allocations: Array<{
    invoice_id: string;
    amount: number;
    invoice_number: string;
    period_start: string;
    period_end: string;
  }>;
  correctionHistory: {
    rootPaymentId: string;
    items: PaymentCorrectionHistoryEntry[];
  };
}

export async function rentRpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}


export const rentSummary = (propertyId: string, periodStart: string, periodEnd: string) =>
  rentRpc<RentSummary>('rent_collection_summary_v1', {
    p_property_id: propertyId, p_period_start: periodStart, p_period_end: periodEnd,
  });

export const rentCards = (propertyId: string, periodStart: string, periodEnd: string, search: string, status: string, limit = 50, offset = 0) =>
  rentRpc<{ items: RentCard[]; total: number }>('rent_collection_cards_v1', {
    p_property_id: propertyId, p_period_start: periodStart, p_period_end: periodEnd,
    p_search: search || null, p_status: status === 'ALL' ? null : status, p_limit: limit, p_offset: offset,
  });

export const rentSummaryV2 = (
  propertyId: string,
  periodStart: string,
  periodEnd: string,
  includeEnded = false,
) => rentRpc<RentSummaryV2>('rent_collection_summary_v2', {
  p_property_id: propertyId,
  p_period_start: periodStart,
  p_period_end: periodEnd,
  p_include_ended: includeEnded,
});

export const rentCardsV2 = (
  propertyId: string,
  periodStart: string,
  periodEnd: string,
  search: string,
  status: string,
  options: {
    stayType?: string | null;
    floorId?: string | null;
    roomId?: string | null;
    billingModel?: string | null;
    dueStart?: string | null;
    dueEnd?: string | null;
    limit?: number;
    offset?: number;
    includeEnded?: boolean;
  } = {},
) => rentRpc<{ items: RentCardV2[]; total: number; counts: Record<string, number>; facets?: RentFilterFacets }>('rent_collection_cards_v2', {
  p_property_id: propertyId,
  p_period_start: periodStart,
  p_period_end: periodEnd,
  p_search: search || null,
  p_status: status === 'ALL' ? null : status,
  p_stay_type: options.stayType || null,
  p_floor_id: options.floorId || null,
  p_room_id: options.roomId || null,
  p_billing_model: options.billingModel || null,
  p_due_start: options.dueStart || null,
  p_due_end: options.dueEnd || null,
  p_limit: options.limit ?? 50,
  p_offset: options.offset ?? 0,
  p_include_ended: options.includeEnded ?? false,
});

export const rentTenantDetails = (
  propertyId: string,
  stayId: string,
  periodStart?: string,
  periodEnd?: string,
) =>
  rentRpc<TenantDetails>('rent_tenant_details_v1', {
    p_property_id: propertyId,
    p_stay_id: stayId,
    p_period_start: periodStart || null,
    p_period_end: periodEnd || null,
  });

export interface UnifiedRentalModificationPreview {
  stayId: string;
  propertyId: string;
  sourceStayType: StayType;
  targetStayType: StayType;
  effectiveDate: string;
  currentStay: Record<string, unknown>;
  proposedStay: StayConversionTerms & Record<string, unknown>;
  settlement?: Record<string, unknown> & {
    existingAggregateOutstanding?: number;
    originalCurrentInvoiceOutstanding?: number;
    historicalOutstanding?: number;
    otherUnchangedInvoiceOutstanding?: number;
    revisedCurrentOutstanding?: number;
    totalOutstanding?: number;
    existingAvailableCredit?: number;
    releasedExcessAllocation?: number;
    creditAppliedToNewInvoice?: number;
    remainingCredit?: number;
    newInvoiceOutstanding?: number;
  };
  previewFingerprint?: string;
  requiresTenantApproval?: boolean;
  [key: string]: unknown;
}

export const previewUnifiedRentalModification = (
  stayId: string,
  targetStayType: StayType,
  agreedRent: number,
  options: {
    effectiveDate?: string | null;
    dailyStayDays?: number;
    dailyDeadlinePolicy?: string | null;
    dailyDeadlineDate?: string | null;
    graceDays?: number | null;
    collectionDay?: number | null;
    ownerNotes?: string | null;
  } = {},
) => rentRpc<UnifiedRentalModificationPreview>('owner_preview_rental_modification_v1', {
  p_stay_id: stayId,
  p_target_stay_type: targetStayType,
  p_agreed_rent: agreedRent,
  p_effective_date: options.effectiveDate || null,
  p_daily_stay_days: options.dailyStayDays ?? 1,
  p_daily_deadline_policy: options.dailyDeadlinePolicy || null,
  p_daily_deadline_date: options.dailyDeadlineDate || null,
  p_grace_days: options.graceDays ?? null,
  p_collection_day: options.collectionDay ?? null,
  p_owner_notes: options.ownerNotes || null,
});

export const requestUnifiedRentalModification = (input: {
  stayId: string;
  targetStayType: StayType;
  agreedRent: number;
  effectiveDate: string;
  dailyStayDays: number;
  dailyDeadlinePolicy: string | null;
  dailyDeadlineDate: string | null;
  ownerNotes: string;
  idempotencyKey: string;
  graceDays: number | null;
  collectionDay: number | null;
}) => rentRpc<{ requestId: string; status: string; requestVersion: number; idempotent: boolean }>(
  'owner_request_rental_modification_v1',
  {
    p_stay_id: input.stayId,
    p_target_stay_type: input.targetStayType,
    p_agreed_rent: input.agreedRent,
    p_effective_date: input.effectiveDate,
    p_daily_stay_days: input.dailyStayDays,
    p_daily_deadline_policy: input.dailyDeadlinePolicy,
    p_daily_deadline_date: input.dailyDeadlineDate,
    p_owner_notes: input.ownerNotes,
    p_idempotency_key: input.idempotencyKey,
    p_grace_days: input.graceDays,
    p_collection_day: input.collectionDay,
  },
);

export const applyRentalModificationCredit = (
  stayId: string,
  destinationInvoiceId: string,
) => rentRpc<{
  applied: number;
  remainingCredit: number;
  invoiceOutstanding: number;
}>('owner_apply_rental_modification_credit_v1', {
  p_stay_id: stayId,
  p_destination_invoice_id: destinationInvoiceId,
});

export async function configuredStayConversionRent(
  propertyId: string,
  bedId: string,
  roomId: string | null,
  bedCode: string | null,
  stayType: StayType,
  refresh = false,
): Promise<{ baseRent: number; pricingSource: string | null }> {
  if (refresh) await invalidateInventory(propertyId);

  const findBed = async (search?: string): Promise<InventoryRow | null> => {
    const filters: Record<string, string> = { status: 'OCCUPIED' };
    if (roomId) filters.roomId = roomId;
    if (search) filters.search = search;
    let offset = 0;
    while (true) {
      const page = await inventoryPage(propertyId, 'beds', offset, filters, 100);
      const match = page.items.find((bed) => bed.id === bedId);
      if (match) return match;
      if (!page.items.length || offset + page.items.length >= page.totalCount) return null;
      offset += page.items.length;
    }
  };

  let bed = bedCode ? await findBed(bedCode) : null;
  if (!bed) bed = await findBed();
  if (!bed) throw new Error('The assigned bed pricing is unavailable in authorized property inventory. Refresh and retry.');

  const configuredValue = stayType === 'DAILY' ? bed.effective_daily_rent : bed.effective_monthly_rent;
  if (configuredValue == null || configuredValue === '') {
    throw new Error(`Configured ${stayType.toLowerCase()} rent is not set for the assigned bed.`);
  }
  const baseRent = Number(configuredValue);
  if (!Number.isFinite(baseRent) || baseRent < 0) {
    throw new Error(`Configured ${stayType.toLowerCase()} rent returned an invalid amount.`);
  }
  return {
    baseRent,
    pricingSource: stayType === 'DAILY' ? bed.daily_source ?? null : bed.monthly_source ?? null,
  };
}

export const previewStayTypeConversion = (
  stayId: string,
  options: {
    effectiveDate?: string | null;
    dailyStayDays?: number;
    targetDiscount?: number;
    dailyDeadlinePolicy?: string | null;
    dailyDeadlineDate?: string | null;
    ownerNotes?: string | null;
    graceDays?: number | null;
    collectionDay?: number | null;
  } = {},
) => rentRpc<StayConversionPreview>('owner_preview_stay_conversion_v2', {
  p_stay_id: stayId,
  p_effective_date: options.effectiveDate || null,
  p_daily_stay_days: options.dailyStayDays ?? 1,
  p_target_discount: options.targetDiscount ?? 0,
  p_daily_deadline_policy: options.dailyDeadlinePolicy || null,
  p_daily_deadline_date: options.dailyDeadlineDate || null,
  p_owner_notes: options.ownerNotes || null,
  p_grace_days: options.graceDays ?? null,
  p_collection_day: options.collectionDay ?? null,
});

export const requestStayTypeConversion = (input: {
  stayId: string;
  effectiveDate: string;
  dailyStayDays: number;
  targetDiscount: number;
  dailyDeadlinePolicy: string | null;
  dailyDeadlineDate: string | null;
  ownerNotes: string | null;
  idempotencyKey: string;
  graceDays: number;
  collectionDay: number | null;
  expectedTerms: StayConversionTerms;
}) => rentRpc<{ requestId: string; status: string; requestVersion: number; idempotent: boolean }>(
  'owner_request_stay_conversion_v2',
  {
    p_stay_id: input.stayId,
    p_effective_date: input.effectiveDate,
    p_daily_stay_days: input.dailyStayDays,
    p_target_discount: input.targetDiscount,
    p_daily_deadline_policy: input.dailyDeadlinePolicy,
    p_daily_deadline_date: input.dailyDeadlineDate,
    p_owner_notes: input.ownerNotes,
    p_idempotency_key: input.idempotencyKey,
    p_grace_days: input.graceDays,
    p_collection_day: input.collectionDay,
    p_expected_terms: input.expectedTerms,
  },
);

export const listStayTypeConversions = (ownerView: boolean, limit = 20, offset = 0) =>
  rentRpc<{ total: number; items: StayConversionListItem[] }>('tenant_stay_conversion_list_v1', {
    p_owner_view: ownerView,
    p_limit: limit,
    p_offset: offset,
  });

export const getStayTypeConversion = (requestId: string) =>
  rentRpc<StayConversionRequest>('tenant_stay_conversion_detail_v1', { p_request_id: requestId });

export const acceptStayTypeConversion = (requestId: string, version: number) =>
  rentRpc<{ requestId: string; status: string; effectiveDate: string; requestVersion: number }>(
    'tenant_accept_stay_conversion_v2',
    { p_request_id: requestId, p_version: version },
  );

export const rejectStayTypeConversion = (requestId: string, reason: string | null) =>
  rentRpc<{ requestId: string; status: string }>('tenant_reject_stay_conversion_v1', {
    p_request_id: requestId,
    p_reason: reason,
  });

export const cancelStayTypeConversion = (requestId: string, reason: string | null) =>
  rentRpc<{ requestId: string; status: string }>('owner_cancel_stay_conversion_v1', {
    p_request_id: requestId,
    p_reason: reason,
  });

export const rentTenantInvoiceHistory = (
  propertyId: string,
  stayId: string,
  limit = 50,
  offset = 0,
) => rentRpc<{ items: InvoiceHistoryRow[]; total: number }>('rent_tenant_invoice_history_v1', {
  p_property_id: propertyId,
  p_stay_id: stayId,
  p_limit: limit,
  p_offset: offset,
});

export const rentTenantPaymentHistory = (
  propertyId: string,
  stayId: string,
  limit = 50,
  offset = 0,
) => rentRpc<{ items: TenantPaymentHistoryRow[]; total: number }>('rent_tenant_payment_history_v1', {
  p_property_id: propertyId,
  p_stay_id: stayId,
  p_limit: limit,
  p_offset: offset,
});

export const getBillingSettings = (propertyId: string) =>
  rentRpc<BillingSettings>('rent_billing_settings_v1', { p_property_id: propertyId });

export const saveBillingSettings = (settings: BillingSettings) =>
  rentRpc<BillingSettings>('rent_billing_settings_save_v1', {
    p_property_id: settings.property_id,
    p_monthly_model: settings.monthly_model,
    p_fixed_billing_day: settings.fixed_billing_day,
    p_grace_days: settings.grace_days,
    p_due_soon_days: settings.due_soon_days,
    p_proration_method: settings.proration_method,
    p_daily_deadline_policy: settings.daily_deadline_policy,
    p_daily_deadline_date: settings.daily_deadline_date,
    p_partial_payments: settings.partial_payments_enabled,
  });

export const initializeBillingAgreement = (
  stayId: string,
  model: BillingModel,
  fixedDay: number | null,
  graceDays: number,
  proration: 'STANDARD_30' | 'ACTUAL_CALENDAR',
  deadlinePolicy: 'JOINING_DATE' | 'CHECKOUT_DATE' | 'CUSTOM_DATE',
  deadlineDate: string | null,
  effectiveDate: string,
) => rentRpc<Record<string, unknown>>('rent_billing_agreement_initialize_v1', {
  p_stay_id: stayId, p_model: model, p_fixed_billing_day: fixedDay, p_grace_days: graceDays,
  p_proration_method: proration, p_daily_deadline_policy: deadlinePolicy,
  p_daily_deadline_date: deadlineDate, p_effective_date: effectiveDate,
});

export const commenceBilling = (
  stayId: string,
  model: BillingModel,
  fixedDay: number | null,
  graceDays: number,
  proration: 'STANDARD_30' | 'ACTUAL_CALENDAR',
  deadlinePolicy: 'JOINING_DATE' | 'CHECKOUT_DATE' | 'CUSTOM_DATE',
  deadlineDate: string | null,
  effectiveDate: string,
) => rentRpc<{ agreement: Record<string, unknown>; invoice: Record<string, unknown> | null }>(
  'rent_billing_commence_v1',
  {
    p_stay_id: stayId, p_model: model, p_fixed_billing_day: fixedDay, p_grace_days: graceDays,
    p_proration_method: proration, p_daily_deadline_policy: deadlinePolicy,
    p_daily_deadline_date: deadlineDate, p_effective_date: effectiveDate,
  },
);

export const previewBillingAgreement = (
  stayId: string,
  model: BillingModel,
  fixedDay: number | null,
  proration: 'STANDARD_30' | 'ACTUAL_CALENDAR',
  effectiveDate: string,
) => rentRpc<{
  periodStart: string;
  periodEnd: string;
  chargeableDays: number;
  amount: number;
  invoiceType: 'DAILY_STAY' | 'MONTHLY_FULL' | 'MONTHLY_PRORATED';
  prorationMethod: string;
}>('rent_billing_agreement_preview_v1', {
  p_stay_id: stayId, p_model: model, p_fixed_billing_day: fixedDay,
  p_proration_method: proration, p_effective_date: effectiveDate,
});

export const generateInvoices = (
  propertyId: string,
  throughDate: string,
  limit = 100,
  afterStayId: string | null = null,
  afterPeriodStart: string | null = null,
) =>
  rentRpc<{ generated: number; skipped: number; throughDate: string; lastStayId: string | null;
    nextPeriodStart: string | null; hasMore: boolean }>(
    'rent_generate_due_invoices_v1', {
    p_property_id: propertyId, p_through_date: throughDate, p_limit: limit,
    p_after_stay_id: afterStayId, p_after_period_start: afterPeriodStart,
  });

export async function generateEligibleInvoices(propertyId: string, throughDate: string): Promise<number> {
  let afterStayId: string | null = null;
  let afterPeriodStart: string | null = null;
  let generated = 0;
  const cursors = new Set<string>();
  while (true) {
    const result = await generateInvoices(propertyId, throughDate, 100, afterStayId, afterPeriodStart);
    generated += result.generated;
    if (!result.hasMore) return generated;
    if (!result.lastStayId) throw new Error('Invoice generation returned an incomplete continuation cursor.');
    const cursor = `${result.lastStayId}:${result.nextPeriodStart || ''}`;
    if (cursors.has(cursor)) throw new Error('Invoice generation did not advance its continuation cursor.');
    cursors.add(cursor);
    afterStayId = result.lastStayId;
    afterPeriodStart = result.nextPeriodStart;
  }
}

export const previewPayment = (stayId: string, invoiceIds: string[], amount: number) =>
  rentRpc<{ allocations: Array<{ invoiceId: string; invoiceNumber: string; amount: number }>; remainingBalance: number }>(
    'rent_payment_preview_v1',
    { p_stay_id: stayId, p_invoice_ids: invoiceIds, p_amount: amount },
  );

export const recordPayment = (
  stayId: string,
  invoiceIds: string[],
  amount: number,
  method: PaymentMethod,
  receivedDate: string,
  reference: string,
  notes: string,
  idempotencyKey: string,
  mediaId: string | null,
) => rentRpc<{ paymentId: string; receiptNumber: string; status: string; amount: number }>('rent_record_payment_v1', {
  p_stay_id: stayId, p_invoice_ids: invoiceIds, p_amount: amount, p_method: method,
  p_received_date: receivedDate, p_reference: reference || null, p_notes: notes || null,
  p_idempotency_key: idempotencyKey, p_media_id: mediaId,
});

export const paymentHistory = (
  propertyId: string,
  from: string,
  to: string,
  search: string,
  limit = 50,
  offset = 0,
  method: PaymentMethod | null = null,
  reversal: 'ALL' | 'ACTIVE' | 'REVERSED' | null = null,
  stayId: string | null = null,
) =>
  rentRpc<{ items: PaymentHistoryRow[]; total: number }>('rent_payment_history_v1', {
    p_property_id: propertyId, p_from: from, p_to: to, p_search: search || null, p_limit: limit, p_offset: offset,
    p_method: method, p_reversal: reversal, p_stay_id: stayId,
  });

export const paymentHistoryV2 = (propertyId: string, filters: PaymentHistoryFilters = {}) =>
  rentRpc<PaymentHistoryPage>('rent_payment_history_v2', {
    p_property_id: propertyId,
    p_from: filters.from || null,
    p_through: filters.through || null,
    p_search: filters.search || null,
    p_method: filters.method || null,
    p_status: filters.status || 'ALL',
    p_correction: filters.correction || 'ALL',
    p_stay_id: filters.stayId || null,
    p_floor_id: filters.floorId || null,
    p_room_id: filters.roomId || null,
    p_limit: filters.limit || 50,
    p_offset: filters.offset || 0,
  });

export const tenantPaymentHistoryV2 = (
  propertyId: string,
  stayId: string,
  limit = 50,
  offset = 0,
) => rentRpc<PaymentHistoryPage>('rent_tenant_payment_history_v2', {
  p_property_id: propertyId, p_stay_id: stayId, p_limit: limit, p_offset: offset,
});

export const previewPaymentCorrection = (paymentId: string, amount: number) =>
  rentRpc<PaymentCorrectionPreview>('rent_payment_correction_preview_v1', {
    p_payment_id: paymentId, p_new_amount: amount,
  });

export const correctPayment = (input: {
  payment: PaymentHistoryV2Row;
  amount: number;
  method: PaymentMethod;
  receivedDate: string;
  reference: string;
  notes: string;
  replacementMediaId: string | null;
  reason: string;
  explanation: string;
  idempotencyKey: string;
  replacementPaymentIdempotencyKey: string;
  previewFingerprint: string;
}) => rentRpc<{
  correctionId: string;
  previousPaymentId: string;
  paymentId: string;
  receiptNumber: string;
  amount: number;
  status: string;
  previousAffectedInvoiceOutstanding: number;
  updatedAffectedInvoiceOutstanding: number;
  previousTotalOutstanding: number;
  updatedTotalOutstanding: number;
  previousAuthorizedCredit: number;
  updatedAuthorizedCredit: number;
}>('rent_payment_correct_v1', {
  p_payment_id: input.payment.id,
  p_expected_amount: input.payment.amount,
  p_expected_method: input.payment.method,
  p_expected_received_date: input.payment.received_date,
  p_expected_reference: input.payment.reference,
  p_expected_notes: input.payment.notes,
  p_expected_recorded_at: input.payment.recorded_at,
  p_expected_media_id: input.payment.media_id,
  p_new_amount: input.amount,
  p_new_method: input.method,
  p_new_received_date: input.receivedDate,
  p_new_reference: input.reference || null,
  p_new_notes: input.notes || null,
  p_replacement_media_id: input.replacementMediaId,
  p_reason: input.reason,
  p_explanation: input.explanation || null,
  p_correction_idempotency_key: input.idempotencyKey,
  p_replacement_payment_idempotency_key: input.replacementPaymentIdempotencyKey,
  p_expected_preview_fingerprint: input.previewFingerprint,
});

export const paymentCorrectionHistory = (paymentId: string) =>
  rentRpc<PaymentReceiptV2['correctionHistory']>('rent_payment_correction_history_v1', {
    p_payment_id: paymentId,
  });

export const receiptDetails = (paymentId: string) =>
  rentRpc<{ payment: PaymentHistoryRow; allocations: Array<{ invoice_id: string; amount: number }> }>('rent_receipt_v1', {
    p_payment_id: paymentId,
  });

export const receiptDetailsV2 = (paymentId: string) =>
  rentRpc<PaymentReceiptV2>('rent_payment_receipt_v2', { p_payment_id: paymentId });

async function paymentMedia<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let message = 'Payment proof service unavailable.';
    let responseCode = '';
    let correlationId = '';
    let status: number | null = null;
    if (error.context instanceof Response) {
      status = error.context.status;
      try {
        const result: unknown = await error.context.json();
        if (result && typeof result === 'object') {
          const responseError = 'error' in result ? result.error : null;
          const responseRecord = responseError && typeof responseError === 'object' ? responseError : null;
          const responseMessage = responseRecord && 'message' in responseRecord && typeof responseRecord.message === 'string'
            ? responseRecord.message
            : 'message' in result && typeof result.message === 'string'
              ? result.message
              : '';
          const code = responseRecord && 'code' in responseRecord && typeof responseRecord.code === 'string'
            ? responseRecord.code
            : '';
          const responseCorrelationId = responseRecord && 'correlationId' in responseRecord
            && typeof responseRecord.correlationId === 'string'
            ? responseRecord.correlationId
            : '';
          message = responseMessage || `Payment proof request failed (HTTP ${status}).`;
          responseCode = /^[a-z0-9_-]{1,80}$/i.test(code) ? code : '';
          correlationId = /^[0-9a-f-]{36}$/i.test(responseCorrelationId) ? responseCorrelationId : '';
        }
      } catch {
        message = `Payment proof request failed (HTTP ${status}).`;
      }
    } else if (error instanceof Error) {
      message = error.message;
    }
    const safeMessage = message
      .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
      .replace(/\beyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\b/g, '[redacted token]')
      .replace(/https?:\/\/\S+/gi, '[redacted URL]')
      .replace(/[\r\n\t]+/g, ' ')
      .slice(0, 300);
    const displayCode = responseCode || 'payment_media_request_failed';
    const reference = correlationId ? `, reference ${correlationId}` : '';
    const displayMessage = `${safeMessage} (${displayCode}, HTTP ${status ?? 'unavailable'}${reference})`;
    console.error('[payment-media] Edge Function request failed', {
      function: name,
      status,
      code: displayCode,
      message: safeMessage,
      correlationId: correlationId || undefined,
    });
    throw new Error(displayMessage);
  }
  return data as T;
}

const MAX_PAYMENT_PROOF_BYTES = 5 * 1024 * 1024;

export async function preparePaymentProof(file: File): Promise<File> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Choose a JPEG, PNG or WebP image.');
  if (file.size < 1 || file.size > MAX_PAYMENT_PROOF_BYTES) throw new Error('Payment proof must be no larger than 5 MB.');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('The selected payment proof could not be decoded as an image.');
  }
  try {
    let scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    let outputType = 'image/webp';
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Payment proof could not be prepared.');
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.86, 0.8, 0.74, 0.68]) {
        let blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, outputType, quality));
        if (!blob) throw new Error('Payment proof could not be prepared.');
        if (blob.type !== outputType) {
          outputType = 'image/jpeg';
          blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, outputType, quality));
          if (!blob) throw new Error('Payment proof could not be prepared.');
        }
        if (blob.size <= MAX_PAYMENT_PROOF_BYTES) {
          const extension = outputType === 'image/webp' ? 'webp' : 'jpg';
          return new File([blob], `payment-proof.${extension}`, { type: outputType });
        }
      }
      scale *= 0.82;
    }
    throw new Error('Payment proof could not be compressed below 5 MB.');
  } finally {
    bitmap.close();
  }
}

function uploadToSignedUrl(url: string, proof: File, onProgress?: (progress: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PUT', url);
    request.setRequestHeader('Content-Type', proof.type);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.round(event.loaded / event.total * 100));
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) resolve();
      else reject(new Error(`Payment proof storage rejected the upload (HTTP ${request.status}).`));
    };
    request.onerror = () => reject(new Error('Could not reach private payment proof storage. Check your connection and retry.'));
    request.onabort = () => reject(new Error('Payment proof upload was cancelled.'));
    request.send(proof);
  });
}

export async function uploadPaymentProof(
  stayId: string,
  proof: File,
  requestKey: string,
  onReserved?: (mediaId: string) => void,
  onProgress?: (progress: number) => void,
  onVerifying?: () => void,
): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(proof.type)
    || proof.size < 1 || proof.size > MAX_PAYMENT_PROOF_BYTES) {
    throw new Error('Payment proof must be a JPEG, PNG or WebP image no larger than 5 MB.');
  }
  const digest = await crypto.subtle.digest('SHA-256', await proof.arrayBuffer());
  const sha256 = Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const reserved = await paymentMedia<{ id: string; url?: string; verified?: boolean; expiresAt?: string }>('payment-media-upload-url', {
    stayId, requestKey, filename: proof.name, mime: proof.type, bytes: proof.size, sha256,
  });
  onReserved?.(reserved.id);
  if (reserved.verified) {
    onProgress?.(100);
    return reserved.id;
  }
  if (!reserved.url) throw new Error('Payment proof upload URL was not issued.');
  await uploadToSignedUrl(reserved.url, proof, onProgress);
  onVerifying?.();
  await paymentMedia('payment-media-confirm', { mediaId: reserved.id });
  return reserved.id;
}

export async function readPaymentProof(mediaId: string): Promise<string> {
  const result = await paymentMedia<{ url: string }>('payment-media-read-url', { mediaId });
  return result.url;
}

export async function cleanupPaymentProof(mediaId: string): Promise<void> {
  await paymentMedia<{ deleted: boolean }>('payment-media-cleanup', {
    mediaId,
    cleanupAction: 'FULL',
  });
}

export async function readTenantPhoto(mediaId: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke('tenant-media-read-url', {
    body: { mediaId, purpose: 'Rent Collection tenant photo' },
  });
  if (error) throw new Error('Tenant photo could not be loaded.');
  return (data as { url: string }).url;
}
