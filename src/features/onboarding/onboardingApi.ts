import { supabase } from '../../lib/supabase';
import { queryClient, getSessionCacheGeneration } from '../../lib/queryClient';
import { getCurrentRentDiscount } from '../../utils/formatters';

export interface TermsInput { joiningDate: string; stayType: 'MONTHLY' | 'DAILY'; days?: number; agreedRent?: string | null }
export interface Terms extends TermsInput { bedId: string; bedLabel: string; roomId: string; roomNumber: string; floorId: string; floorName: string; sharingId: string; sharingName: string; baseRent: string; agreedRent: string; discount: string; discountPercent: string; deposit: string | null; totalRent: string; plannedCheckout: string | null; pricingSource: string }
export interface MediaItem { id: string; category: 'DOCUMENT' | 'PHOTO'; documentType: string | null; description?: string; status: string; filename: string; mime: string; finalizationExpiresAt?: string | null }
export interface CurrentStayRent { base_rent: number; agreed_rent: number; discount: number; stay_type: 'MONTHLY' | 'DAILY'; updated_at: string }
export interface OnboardingDetail { id: string; property_id: string; propertyName: string; source: 'MANUAL' | 'QR'; status: string; user_id: string | null; full_name: string; email: string; mobile: string; alternate_mobile: string | null; joining_date: string; stay_type: 'MONTHLY' | 'DAILY'; days: number | null; requested_terms: Terms | null; proposed_terms: Terms | null; proposal_version: number; accepted_version: number | null; consent_at: string | null; rejection_reason: string | null; submitted_at: string | null; created_at: string; media: MediaItem[]; history: Array<{ event: string; created_at: string; detail: Record<string, unknown> }>; stay: (CurrentStayRent & { id: string; terms: Terms; status: string }) | null }
export interface OnboardingRow { id: string; stayId: string | null; fullName: string; mobile: string; propertyName: string; propertyId: string; status: string; source: string; joiningDate: string; stayType: string; currentStayType?: 'MONTHLY' | 'DAILY' | null; baseRent?: number | null; agreedRent?: number | null; discount?: number | null; stayUpdatedAt?: string | null; submittedAt: string; createdAt: string; terms: Terms | null; stayStatus: string | null; accountStatus: string }
export interface Page<T> { items: T[]; total: number; counts?: { pending: number; approved: number; rejected: number; all: number } }
export interface InventoryOption {
  id: string; label: string; capacity?: number; available?: number; ac?: boolean;
  monthly?: string | null; daily?: string | null; deposit?: string | null;
  eligible?: boolean; availabilityLabel?: string;
}
export interface Policy { imageBytes: number; pdfBytes: number; documentFiles: number; photoFiles: number; uploadSeconds: number; consentVersion: string }
export interface Draft { id: string; propertyId: string; propertyName: string; policy: Policy }
export const documentTypes = { AADHAAR: 'Aadhaar (prefer masked)', PAN: 'PAN Card', DRIVING_LICENCE: 'Driving Licence', VOTER_ID: 'Voter ID', PASSPORT: 'Passport', OTHER: 'Other Government ID' };
export const indianDate = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)?.value || '';
  return `${value('year')}-${value('month')}-${value('day')}`;
};
export const normalizeMobile = (value: string) => { const digits = value.replace(/\D/g, ''); return digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits; };
export interface ContactCheckResult {
  valid: boolean;
  emailValid?: boolean;
  mobileValid?: boolean;
  message?: string;
}
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}
export const inr = (value: string | null | undefined) => value == null ? 'Not configured' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(Number(value));
export function currentStayTerms(
  terms: Terms | null,
  stay: { baseRent: number | null; agreedRent: number | null; stayType: 'MONTHLY' | 'DAILY' | null } | null,
): Terms | null {
  if (!stay) return terms;
  if (!terms || stay.baseRent === null || stay.agreedRent === null || !stay.stayType) return null;
  const discount = getCurrentRentDiscount(stay.baseRent, stay.agreedRent);
  return {
    ...terms,
    stayType: stay.stayType,
    baseRent: String(stay.baseRent),
    agreedRent: String(stay.agreedRent),
    discount: String(discount.amount),
    discountPercent: String(discount.percentage),
  };
}
export function onboardingError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/ACTIVE_TENANT|UNRESOLVED_REQUEST|DUPLICATE.*CONTACT/i.test(message)) {
    return 'These contact details conflict with an existing tenant or joining request at this PG.';
  }
  if (/schema cache|does not exist|Could not find the function/i.test(message)) return 'A required tenant onboarding RPC or database object is missing. Check the migration that defines the named RPC and refresh the Supabase PostgREST schema cache.';
  if (/duplicate key|unique constraint/i.test(message)) return 'A duplicate request or active allocation already exists. Refresh the record before retrying.';
  if (/violates|constraint|invalid input syntax|column|relation|SQL/i.test(message)) return 'Some details are invalid or conflict with an existing record. Review the form and retry.';
  return message || 'The request failed. Please retry.';
}
export async function onboardingRpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) {
    const duplicateCode = error.message.match(/DUPLICATE_CONTACT:([A-Z_]+)/)?.[1];
    if (duplicateCode) throw new Error(`DUPLICATE_CONTACT:${duplicateCode}`);
    if (error.code === 'PGRST202' || /Could not find the function|schema cache|does not exist/i.test(error.message)) {
      throw new Error(`Required tenant onboarding RPC "${name}" is not available in this environment. Check the migration that defines "${name}" and refresh the Supabase PostgREST schema cache.`);
    }
    throw new Error(onboardingError(new Error(error.message)));
  }
  return data as T;
}
export async function onboardingRead<T>(name: string, args: Record<string, unknown>): Promise<T> {
  return queryClient.fetchQuery({
    queryKey: ['onboarding', getSessionCacheGeneration(), name, args],
    staleTime: name === 'tenant_onboarding_list_v1' ? 0 : 5000,
    queryFn: () => onboardingRpc<T>(name, args),
  });
}
export async function refreshOnboarding() {
  await queryClient.invalidateQueries({
    predicate: (query) => [
      'onboarding',
      'property',
      'rent',
      'tenant-dashboard',
      'tenant-current-stay',
      'tenant-stay',
      'inventory',
    ].includes(String(query.queryKey[0])),
  });
  window.dispatchEvent(new Event('tenant-allocation-updated'));
}
export async function deleteOwnerTenantDraft(id: string): Promise<{ deleted: true; alreadyDeleted: boolean; mediaCleanupPending: boolean }> {
  const { data, error } = await supabase.rpc('owner_delete_tenant_draft_v1', { p_id: id });
  if (error) {
    if (error.code === 'PGRST202' || /does not exist|schema cache|Could not find the function/i.test(error.message)) {
      throw new Error('Draft deletion is not available on this environment yet. The reviewed database migration must be applied first.');
    }
    if (error.code === '42501') throw new Error('This draft is unavailable or you no longer have permission to delete it.');
    if (/unfinished draft|being confirmed|administrator review|Property is unavailable/.test(error.message)) throw new Error(error.message);
    throw new Error('The draft could not be deleted. Refresh and try again.');
  }
  if (data?.deleted !== true) throw new Error('Deletion was not confirmed. Refresh the list before retrying.');
  return data;
}
export async function tenantMedia<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let message = 'Private media service unavailable. Retry or check deployment configuration.';
    if (error.context instanceof Response) { try { const result = await error.context.json(); message = result.error?.message || message; } catch { /* Keep safe fallback. */ } }
    throw new Error(message);
  }
  return data as T;
}
export async function uploadTenantMedia(
  id: string,
  key: string,
  file: File,
  metadata: { category: 'DOCUMENT' | 'PHOTO'; documentType?: string; description?: string; captureSource?: 'CAMERA' | 'UPLOAD'; replacesMediaId?: string },
  onProgress: (percent: number) => void,
  onReserved: (id: string) => void,
  onFinalizing: (value: boolean) => void,
): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const sha256 = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  const result = await tenantMedia<{ id: string; url?: string; verified?: boolean; pending?: boolean }>(
    'tenant-media-upload-url',
    { onboardingId: id, requestKey: key, filename: file.name, mime: file.type, bytes: file.size, sha256, ...metadata, replacesMediaId: metadata.replacesMediaId ?? null },
  );
  onReserved(result.id);
  if (result.verified) {
    onFinalizing(false);
    onProgress(100);
    await refreshOnboarding();
    return result.id;
  }
  const confirm = async () => {
    onFinalizing(true);
    let confirmation: { verified?: boolean; pending?: boolean };
    try {
      confirmation = await tenantMedia<{ verified?: boolean; pending?: boolean }>(
        'tenant-media-confirm',
        { mediaId: result.id },
      );
    } catch (error) {
      onFinalizing(true);
      throw error;
    }
    if (confirmation.pending) throw new Error('Upload confirmation is still in progress. Retry shortly.');
    if (!confirmation.verified) {
      onFinalizing(false);
      throw new Error('Upload confirmation was not completed. Retry this file.');
    }
    onFinalizing(false);
  };
  if (result.pending) {
    await confirm();
  } else {
    onFinalizing(false);
    if (!result.url) throw new Error('Upload reservation did not provide a secure upload URL.');
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', result.url!);
      xhr.setRequestHeader('Content-Type', file.type);
      xhr.timeout = 120000;
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) onProgress(Math.round(event.loaded / event.total * 90));
      };
      xhr.onerror = () => reject(new Error('Upload failed. Check your connection and retry.'));
      xhr.ontimeout = () => reject(new Error('Upload timed out. Retry this file.'));
      xhr.onload = () => xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error('Private upload failed. Retry or replace this file.'));
      xhr.send(file);
    });
    await confirm();
  }
  onProgress(100);
  await refreshOnboarding();
  return result.id;
}
