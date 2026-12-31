import { supabase } from '../../lib/supabase';

export type ModuleKind = 'PARCEL' | 'VISITOR';
export interface EventRecord { id: number; event: string; occurred_at: string; detail: Record<string, unknown> }
export interface ServiceRecord {
  id: string; reference: string; property_id: string; stay_id: string; tenant_user_id: string;
  property_name: string; tenant_name: string; room_number?: string; floor_name?: string; sharing_type?: string;
  approved_by_name?: string; source?: 'TENANT' | 'OWNER';
  status: string; effective_status?: string; created_at: string; updated_at: string;
  platform?: string; custom_platform?: string; description?: string; expected_date?: string; tracking_id?: string;
  instructions?: string; owner_note?: string; handover_note?: string; received_at?: string; received_by_name?: string; collected_at?: string;
  visitor_name?: string; visitor_mobile?: string; relationship?: string; arrival_at?: string; departure_at?: string;
  purpose?: string; photo_id?: string; rejection_reason?: string; revocation_reason?: string; approved_at?: string;
  checked_in_at?: string; checked_out_at?: string; overstay?: boolean; rules?: Record<string, unknown>; events: EventRecord[];
}
export interface ServicePage { items: ServiceRecord[]; totalCount: number; summary: Record<string, number>; server_time: string }
export interface TenantOption { id: string; user_id: string; full_name: string; room_number?: string }
async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export const pvApi = {
  list: (kind: ModuleKind, property: string | null, status: string, search: string, date: string, page: number) => rpc<ServicePage>('pv_list_v1', { p_kind: kind, p_property_id: property, p_status: status, p_search: search, p_date: date || null, p_offset: page * 20, p_limit: 20 }),
  detail: (kind: ModuleKind, id: string) => rpc<ServiceRecord>(kind === 'PARCEL' ? 'parcel_detail_v1' : 'visitor_detail_v1', { p_id: id }),
  create: (kind: ModuleKind, data: Record<string, unknown>, key: string, stayId?: string) => rpc<ServiceRecord>(kind === 'PARCEL' ? 'parcel_create_v1' : 'visitor_create_v1', { p_data: data, p_request_key: key, ...(kind === 'PARCEL' ? { p_stay_id: stayId || null } : {}) }),
  transition: (kind: ModuleKind, id: string, action: string, key: string, note: string, receivedAt?: string, credential?: string) => rpc<ServiceRecord>(kind === 'PARCEL' ? 'parcel_transition_v1' : 'visitor_transition_v1', {
    p_id: id, p_action: action, p_request_key: key, ...(kind === 'PARCEL' ? { p_note: note || null, p_received_at: receivedAt || null } : { p_reason: note || null, p_credential: credential || null }),
  }),
  tenants: (propertyId: string, search: string, page: number) => rpc<{items: TenantOption[]; totalCount: number}>('pv_owner_tenants_v1', { p_property_id: propertyId, p_search: search, p_offset: page * 20 }),
  pass: (id: string) => rpc<{record: ServiceRecord; credential: string; server_time: string}>('visitor_pass_v1', { p_id: id }),
  verify: (propertyId: string, credential: string) => rpc<ServiceRecord>('owner_verify_visitor_qr_v1', { p_property_id: propertyId, p_credential: credential }),
};
export async function visitorMedia<T>(operation: string, data: Record<string, unknown> = {}): Promise<T> {
  const result = await supabase.functions.invoke('visitor-media', { body: { operation, ...data } });
  if (result.error) {
    let message = result.error.message;
    if (result.error.context instanceof Response) {
      try { const body = await result.error.context.json(); message = body.error?.message || message; } catch { /* Keep transport error. */ }
    }
    throw new Error(message);
  }
  if (result.data?.error) throw new Error(result.data.error.message);
  return result.data as T;
}
export async function uploadVisitorPhoto(file: File, key: string, onReserved: (id: string) => void): Promise<string> {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size < 1 || file.size > 5 * 1024 * 1024) throw new Error('Choose a JPEG, PNG or WebP photo up to 5 MB.');
  const bytes = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const sha256 = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  const upload = await visitorMedia<{id: string; url?: string; verified?: boolean}>('upload', { requestKey: key, filename: file.name, mime: file.type, bytes: file.size, sha256 });
  onReserved(upload.id);
  if (!upload.verified) {
    if (!upload.url) throw new Error('Upload URL is unavailable.');
    const response = await fetch(upload.url, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
    if (!response.ok) throw new Error('Photo upload failed. Please retry.');
    await visitorMedia('confirm', { mediaId: upload.id });
  }
  return upload.id;
}
export const istDate = (value = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(value);
export function istInputNow() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
  const get = (key: string) => parts.find((p) => p.type === key)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}
export const displayTime = (value?: string) => value ? new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : '—';
export const displayDate = (value?: string) => value ? new Date(`${value}T12:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' }) : '—';
export const stateOf = (r: ServiceRecord) => r.effective_status || r.status;

export async function resolveServiceNotification(id: string): Promise<string> {
  const { route } = await rpc<{route: string}>('notification_deep_link_resolve_v1', { p_notification_id: id });
  if (!/^\/(tenant|owner)\/(parcels|visitors)\/[0-9a-f-]{36}(\/pass)?$/.test(route)) throw new Error('Notification target is unavailable.');
  return route;
}
