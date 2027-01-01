import { supabase } from '../../lib/supabase';
import { queryClient } from '../../lib/queryClient';

export async function refreshCheckoutData() {
  await queryClient.invalidateQueries({
    predicate: (query) => ['onboarding', 'property', 'rent', 'inventory', 'tenant-stay', 'security-deposits'].includes(String(query.queryKey[0])),
  });
  window.dispatchEvent(new Event('tenant-allocation-updated'));
}

export type CheckoutStatus = 'PENDING' | 'DISPUTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface CheckoutRequestRow {
  id: string;
  property_id: string;
  property_name: string;
  tenant_user_id: string;
  tenant_name: string | null;
  tenant_mobile: string | null;
  stay_id: string;
  status: CheckoutStatus;
  submitted_at: string;
  reviewed_at?: string | null;
  requested_checkout_date: string;
  actual_checkout_date: string | null;
  checkout_reason: string;
  additional_notes: string | null;
  rejection_reason: string | null;
  owner_remarks?: string | null;
  tenant_dispute_reason: string | null;
  dispute_previous_status: string | null;
  admin_resolution_reason: string | null;
  joining_date: string;
  stay_type: string;
  agreed_rent: number;
  security_deposit: number | null;
  outstanding_rent: number;
  room_number: string | null;
  floor_name: string | null;
  bed_code: string | null;
}

export interface OwnerCheckoutList {
  totalCount: number;
  counts: Record<CheckoutStatus, number>;
  items: CheckoutRequestRow[];
}

export async function checkoutRpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export function createCheckoutRequest(input: {
  stayId: string;
  requestedCheckoutDate: string;
  checkoutReason: string;
  additionalNotes?: string;
  idempotencyKey?: string;
}) {
  return checkoutRpc<{
    requestId: string;
    status: CheckoutStatus;
    requiresAdminReview: boolean;
    tenantDisputeReason: string | null;
    idempotent: boolean;
  }>('tenant_checkout_request_create_v1', {
    p_stay_id: input.stayId,
    p_requested_checkout_date: input.requestedCheckoutDate,
    p_checkout_reason: input.checkoutReason,
    p_additional_notes: input.additionalNotes || null,
    p_idempotency_key: input.idempotencyKey || null,
  });
}

export function cancelCheckoutRequest(requestId: string, idempotencyKey?: string) {
  return checkoutRpc<{ requestId: string; status: string }>('tenant_checkout_request_cancel_v1', {
    p_request_id: requestId,
    p_idempotency_key: idempotencyKey || null,
  });
}

export function submitCheckoutDispute(requestId: string, reason: string, idempotencyKey: string) {
  return checkoutRpc<{ requestId: string; status: string }>('tenant_checkout_dispute_submit_v1', {
    p_request_id: requestId,
    p_dispute_reason: reason,
    p_idempotency_key: idempotencyKey,
  });
}

export function listTenantCheckoutRequests(offset = 0, limit = 20) {
  return checkoutRpc<{ totalCount: number; items: Record<string, unknown>[] }>('tenant_checkout_requests_list_v1', {
    p_offset: offset,
    p_limit: limit,
  });
}

export function listOwnerCheckoutRequests(
  filters: { propertyId?: string; status?: CheckoutStatus | ''; tenantSearch?: string; fromDate?: string; toDate?: string },
  offset = 0,
  limit = 20,
) {
  return checkoutRpc<OwnerCheckoutList>('owner_checkout_requests_list_v1', {
    p_property_id: filters.propertyId || null,
    p_filters: {
      status: filters.status || null,
      tenantSearch: filters.tenantSearch?.trim() || null,
      fromDate: filters.fromDate || null,
      toDate: filters.toDate || null,
    },
    p_offset: offset,
    p_limit: limit,
  });
}

export interface OwnerCheckoutDetails {
  request: CheckoutRequestRow;
  tenant: { id: string; name: string | null; mobile: string | null; avatarUrl: string | null } | null;
  stay: Record<string, unknown> | null;
  assignment: {
    bed_id: string;
    bed_code: string | null;
    room_number: string | null;
    floor_name: string | null;
  } | null;
  property: { id: string; name: string };
  outstandingRent: number;
}

export function getOwnerCheckoutDetails(requestId: string) {
  return checkoutRpc<OwnerCheckoutDetails>('owner_checkout_request_details_v1', { p_request_id: requestId });
}

export function approveCheckoutRequest(
  requestId: string,
  ownerRemarks?: string,
  idempotencyKey?: string,
  actualCheckoutDate?: string,
) {
  return checkoutRpc<{ requestId: string; status: string; bedReleased: boolean }>('owner_checkout_request_approve_v1', {
    p_request_id: requestId,
    p_actual_checkout_date: actualCheckoutDate || null,
    p_owner_remarks: ownerRemarks || null,
    p_idempotency_key: idempotencyKey || null,
  });
}

export function rejectCheckoutRequest(requestId: string, rejectionReason: string, ownerRemarks?: string, idempotencyKey?: string) {
  return checkoutRpc<{ requestId: string; status: string }>('owner_checkout_request_reject_v1', {
    p_request_id: requestId,
    p_rejection_reason: rejectionReason,
    p_owner_remarks: ownerRemarks || null,
    p_idempotency_key: idempotencyKey || null,
  });
}

export interface AdminCheckoutDisputeRow extends CheckoutRequestRow {
  owner_name: string;
  owner_reviewer_name: string | null;
  tenant_dispute_reason: string;
  dispute_previous_status: 'PENDING' | 'REJECTED';
  disputed_at: string;
  admin_resolution_reason: string | null;
  audit_history: Array<{
    event: string;
    actorId: string | null;
    previousStatus: string | null;
    newStatus: string | null;
    detail: Record<string, unknown>;
    createdAt: string;
  }>;
}

export function listAdminCheckoutDisputes(offset = 0, limit = 20) {
  return checkoutRpc<{ totalCount: number; items: AdminCheckoutDisputeRow[] }>('admin_checkout_disputes_list_v1', {
    p_offset: offset,
    p_limit: limit,
  });
}

export function resolveCheckoutDispute(input: {
  requestId: string;
  resolution: 'APPROVE' | 'REJECT';
  reason: string;
  actualCheckoutDate?: string;
  idempotencyKey: string;
}) {
  return checkoutRpc<{ requestId: string; status: string; bedReleased: boolean; resolvedByAdministrator: boolean }>(
    'admin_checkout_dispute_resolve_v1',
    {
      p_request_id: input.requestId,
      p_resolution: input.resolution,
      p_resolution_reason: input.reason,
      p_actual_checkout_date: input.resolution === 'APPROVE' ? input.actualCheckoutDate || null : null,
      p_idempotency_key: input.idempotencyKey,
    },
  );
}

export function getCurrentStay() {
  return checkoutRpc<Record<string, unknown> | null>('tenant_current_stay_v1', {});
}

export function getStayHistory(offset = 0, limit = 20) {
  return checkoutRpc<{ totalCount: number; items: StayHistoryItem[] }>('tenant_stay_history_v1', {
    p_offset: offset,
    p_limit: limit,
  });
}

export interface StayHistoryItem {
  administrative_checkout_reason?: string | null;
  property_removed_at?: string | null;
  stay_type?: string;
  id: string;
  property_id: string;
  property_name: string;
  complete_address: string | null;
  city: string | null;
  locality: string | null;
  joining_date: string;
  actual_checkout_date: string | null;
  ended_at: string | null;
  status: string;
  room_number: string | null;
  bed_code: string | null;
  agreed_rent: number;
  checkout_status: string | null;
  rejection_reason: string | null;
}
