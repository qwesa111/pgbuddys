import { supabase } from '../../lib/supabase';
import { queryClient } from '../../lib/queryClient';
import type { Deposit, DepositFilters, DepositPage, DepositTransaction, Deduction, Money } from './securityDepositTypes';

export const depositKey = ['security-deposits'] as const;
export async function depositRpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
 const { data, error } = await supabase.rpc(name, args);
 if (error) throw new Error(error.message);
 return data as T;
}
export const getDeposit = (stayId: string) => depositRpc<Deposit>('security_deposit_detail_v1', { p_stay_id: stayId });
export const listDeposits = (propertyId: string, filters: DepositFilters, page: number) => depositRpc<DepositPage>('owner_security_deposit_list_v1', {
 p_property_id: propertyId || null, p_filters: filters, p_offset: page * 20, p_limit: 20,
});
export const depositHistory = (stayId: string, propertyId: string, search: string, kind: string, page: number) =>
 depositRpc<{ items: DepositTransaction[]; totalCount: number }>('security_deposit_history_v1', {
  p_stay_id: stayId || null, p_property_id: propertyId || null, p_search: search || null, p_kind: kind || null, p_offset: page * 20, p_limit: 20,
 });
export const settleDeposit = (stayId: string, deductions: Deduction[], key: string) => depositRpc('owner_security_deposit_settle_v1', {
 p_stay_id: stayId, p_deductions: deductions, p_request_key: key,
});
export async function refreshDeposits() {
 await queryClient.invalidateQueries({ queryKey: depositKey });
}
export const depositMoney = (amount: Money | null | undefined) => amount == null ? 'Unconfigured' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(amount));
export const depositLabel = (status: string) => status.toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, char => char.toUpperCase());
export const depositError = (error: unknown) => error instanceof Error ? error.message : 'Deposit information is unavailable.';

export async function depositMedia<T>(body: Record<string, unknown>): Promise<T> {
 const { data, error } = await supabase.functions.invoke('security-deposit-media', { body });
 if (error) {
  let message = error.message;
  if (error.context instanceof Response) {
   try { message = (await error.context.clone().json()).error?.message || message; } catch { /* Preserve transport error. */ }
  }
  throw new Error(message);
 }
 return data as T;
}
export async function uploadDepositProof(file: File, stayId: string, key: string) {
 if (file.size > 5 * 1024 * 1024 || !['image/webp', 'image/jpeg', 'image/png'].includes(file.type)) throw new Error('Choose an image no larger than 5 MiB.');
 const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))).map(b => b.toString(16).padStart(2, '0')).join('');
 const reservation = await depositMedia<{ id: string; url?: string; verified?: boolean }>({ action: 'upload', stayId, requestKey: key, filename: file.name, mime: file.type, bytes: file.size, sha256 });
 if (!reservation.verified) {
  if (!reservation.url) throw new Error('Upload reservation is not ready. Retry shortly.');
  const response = await fetch(reservation.url, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
  if (!response.ok) throw new Error('Proof upload failed. Retry to continue.');
  const confirmed = await depositMedia<{ verified: boolean }>({ action: 'confirm', mediaId: reservation.id });
  if (!confirmed.verified) throw new Error('Proof verification was not confirmed.');
 }
 return reservation.id;
}
