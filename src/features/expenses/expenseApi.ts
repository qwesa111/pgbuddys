import { supabase } from '../../lib/supabase';

export type ExpenseScope = 'TENANT_PERSONAL' | 'OWNER_BUSINESS';
export type ExpenseMethod = 'UPI' | 'CASH' | 'DEBIT_CARD' | 'CREDIT_CARD' | 'BANK_TRANSFER' | 'OTHER';

export interface ExpenseCategory {
  id: string;
  scope: ExpenseScope;
  name: string;
  iconKey: string;
  color: string;
  isDefault: boolean;
  archivedAt: string | null;
  usageCount: number;
}

export interface ExpenseRecord {
  id: string;
  scope: ExpenseScope;
  propertyId: string | null;
  propertyName: string | null;
  categoryId: string;
  categoryName: string;
  categoryIcon: string;
  categoryColor: string;
  title: string;
  amountPaise: number;
  expenseDate: string;
  paymentMethod: ExpenseMethod | null;
  vendor: string | null;
  supplierMobile: string | null;
  referenceNumber: string | null;
  notes: string | null;
  recurringScheduleId: string | null;
  recurringDay?: number | null;
  remindersEnabled?: boolean;
  recurrenceDate: string | null;
  sourceRentPaymentId: string | null;
  sourceRentPaymentActive: boolean;
  excludedFromAnalytics: boolean;
  archivedAt: string | null;
  archiveReason: string | null;
  createdAt: string;
  updatedAt: string;
  hasAttachment?: boolean;
  attachmentId: string | null;
}

export interface ExpensePage {
  items: ExpenseRecord[];
  total: number;
  totalAmountPaise: number;
  activeCount: number;
}

export interface ExpenseSummary {
  scope: ExpenseScope;
  from: string;
  to: string;
  totalExpensePaise: number;
  transactionCount: number;
  previousExpensePaise: number;
  rentIncomePaise: number;
  previousRentIncomePaise: number;
  netCashSurplusPaise: number;
  expenseToIncomePct: number | null;
  byCategory: Array<{ categoryId: string; name: string; iconKey: string; color: string; amountPaise: number }>;
  byMethod: Record<string, number>;
  monthlyTrend: Array<{
    month: string;
    amountPaise: number;
    expenseAmountPaise: number;
    incomeAmountPaise: number;
  }>;
  supplierTotals: Array<{ supplier: string; amountPaise: number }>;
  propertyTotals: Array<{ propertyId: string; propertyName: string; amountPaise: number }>;
  budgets: Array<{
    id: string;
    categoryId: string | null;
    categoryName: string | null;
    limitPaise: number;
    spentPaise: number;
    alertThresholdPct: number;
  }>;
}

export interface ExpenseRecurringSchedule {
  id: string;
  scope: ExpenseScope;
  propertyId: string | null;
  propertyName: string | null;
  categoryId: string;
  categoryName: string;
  categoryIcon: string;
  categoryColor: string;
  title: string;
  expectedAmountPaise: number;
  paymentMethod: ExpenseMethod | null;
  vendor: string | null;
  supplierMobile: string | null;
  referenceNumber: string | null;
  notes: string | null;
  anchorDay: number;
  nextDueDate: string;
  remindersEnabled: boolean;
  status: 'ACTIVE' | 'PAUSED' | 'ARCHIVED';
  lastConfirmedDate: string | null;
  updatedAt: string;
  history: Array<{ id: string; date: string; amountPaise: number; expenseDate: string }>;
}

export interface OwnerExpenseProperty {
  id: string;
  name: string;
}

export interface ExpenseHistoryEvent {
  id: number;
  event: string;
  previousValues: Record<string, unknown> | null;
  updatedValues: Record<string, unknown> | null;
  reason: string | null;
  actorId: string;
  actorName: string | null;
  createdAt: string;
}

export interface ExpensePayload {
  propertyId: string | null;
  categoryId: string;
  title: string;
  amountPaise: number;
  expenseDate: string;
  paymentMethod: ExpenseMethod | null;
  vendor: string | null;
  supplierMobile: string | null;
  referenceNumber: string | null;
  notes: string | null;
  attachmentId: string | null;
  recurring: boolean;
  recurringFrequency: 'MONTHLY';
  recurringDay: number | null;
  remindersEnabled: boolean;
}

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function newExpenseIdempotencyKey() {
  if (!globalThis.crypto?.randomUUID) throw new Error('Secure expense submission keys are unavailable in this browser.');
  return crypto.randomUUID();
}

export function amountToPaise(value: string): number {
  const match = /^(\d{1,13})(?:\.(\d{0,2}))?$/.exec(value.trim());
  if (!match) throw new Error('Enter a valid amount with up to two decimal places.');
  const rupees = Number(match[1]);
  const paise = Number((match[2] ?? '').padEnd(2, '0') || '0');
  const total = rupees * 100 + paise;
  if (!Number.isSafeInteger(total) || total <= 0) throw new Error('Amount must be greater than zero and within the supported range.');
  return total;
}

export function paiseToAmount(value: number): string {
  const rupees = Math.floor(value / 100);
  const paise = value % 100;
  return `${rupees}.${String(paise).padStart(2, '0')}`;
}

export function istToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export async function listExpenseCategories(scope: ExpenseScope) {
  return rpc<ExpenseCategory[]>('expense_categories_list_v1', { p_scope: scope });
}

export async function saveExpenseCategory(
  scope: ExpenseScope,
  input: { name: string; iconKey: string; color: string; categoryId?: string },
) {
  return rpc<ExpenseCategory>('expense_category_save_v1', {
    p_scope: scope,
    p_name: input.name,
    p_icon_key: input.iconKey,
    p_color: input.color,
    p_category_id: input.categoryId ?? null,
  });
}

export async function archiveExpenseCategory(scope: ExpenseScope, categoryId: string, archive: boolean) {
  return rpc<{ id: string; archivedAt: string | null }>('expense_category_archive_v1', {
    p_scope: scope,
    p_category_id: categoryId,
    p_archive: archive,
  });
}

export async function listOwnerExpenseProperties() {
  return rpc<OwnerExpenseProperty[]>('expense_owner_properties_v1', {});
}

export async function listExpenses(input: {
  scope: ExpenseScope;
  propertyId: string | null;
  from?: string | null;
  to?: string | null;
  search?: string;
  categoryId?: string | null;
  method?: string | null;
  recurring?: 'ALL' | 'YES' | 'NO';
  attachment?: 'ALL' | 'YES' | 'NO';
  state?: 'ACTIVE' | 'ARCHIVED' | 'ALL';
  limit?: number;
  offset?: number;
}) {
  return rpc<ExpensePage>('expense_list_v1', {
    p_scope: input.scope,
    p_property_id: input.propertyId,
    p_from: input.from ?? null,
    p_to: input.to ?? null,
    p_search: input.search?.trim() || null,
    p_category_id: input.categoryId || null,
    p_method: input.method || null,
    p_recurring: input.recurring ?? 'ALL',
    p_attachment: input.attachment ?? 'ALL',
    p_state: input.state ?? 'ACTIVE',
    p_limit: input.limit ?? 50,
    p_offset: input.offset ?? 0,
  });
}

export async function getExpenseSummary(
  scope: ExpenseScope,
  propertyId: string | null,
  from: string,
  to: string,
) {
  return rpc<ExpenseSummary>('expense_summary_v1', {
    p_scope: scope,
    p_property_id: propertyId,
    p_from: from,
    p_to: to,
  });
}

export async function getExpense(expenseId: string) {
  return rpc<ExpenseRecord>('expense_get_v1', { p_expense_id: expenseId });
}

export async function saveExpense(input: {
  scope: ExpenseScope;
  expenseId?: string;
  payload: ExpensePayload;
  idempotencyKey: string;
  expectedUpdatedAt?: string;
  reason?: string;
}) {
  return rpc<ExpenseRecord>('expense_save_v1', {
    p_scope: input.scope,
    p_expense_id: input.expenseId ?? null,
    p_payload: input.payload,
    p_idempotency_key: input.idempotencyKey,
    p_expected_updated_at: input.expectedUpdatedAt ?? null,
    p_reason: input.reason ?? null,
  });
}

export async function archiveExpense(expenseId: string, reason: string) {
  return rpc<{ id: string; archivedAt: string }>('expense_archive_v1', {
    p_expense_id: expenseId,
    p_reason: reason,
  });
}

export async function getExpenseAuditHistory(expenseId: string) {
  return rpc<ExpenseHistoryEvent[]>('expense_audit_history_v1', { p_expense_id: expenseId });
}

export async function saveExpenseBudget(input: {
  scope: ExpenseScope;
  propertyId: string | null;
  monthStart: string;
  categoryId: string | null;
  limitPaise: number;
  threshold: number;
}) {
  return rpc('expense_budget_upsert_v1', {
    p_scope: input.scope,
    p_property_id: input.propertyId,
    p_month_start: input.monthStart,
    p_category_id: input.categoryId,
    p_limit_paise: input.limitPaise,
    p_threshold: input.threshold,
  });
}

export async function listRecurringExpenses(scope: ExpenseScope, propertyId: string | null) {
  return rpc<ExpenseRecurringSchedule[]>('expense_recurring_list_v1', {
    p_scope: scope,
    p_property_id: propertyId,
  });
}

export async function setRecurringExpenseAction(scheduleId: string, action: 'PAUSE' | 'RESUME' | 'ARCHIVE') {
  return rpc('expense_recurring_action_v1', { p_schedule_id: scheduleId, p_action: action });
}

export async function updateRecurringExpense(input: {
  scheduleId: string;
  payload: Record<string, unknown>;
  expectedUpdatedAt: string;
  reason?: string;
}) {
  return rpc('expense_recurring_update_v1', {
    p_schedule_id: input.scheduleId,
    p_payload: input.payload,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_reason: input.reason ?? null,
  });
}

export async function getRecurringExpenseHistory(scheduleId: string) {
  return rpc<ExpenseHistoryEvent[]>('expense_recurring_history_v1', { p_schedule_id: scheduleId });
}

export async function markRecurringExpensePaid(
  schedule: ExpenseRecurringSchedule,
  amountPaise: number,
  idempotencyKey = newExpenseIdempotencyKey(),
) {
  return rpc<ExpenseRecord>('expense_recurring_mark_paid_v1', {
    p_schedule_id: schedule.id,
    p_occurrence_date: schedule.nextDueDate,
    p_amount_paise: amountPaise,
    p_idempotency_key: idempotencyKey,
  });
}

export async function syncTenantRentPayments() {
  return rpc<{ inserted: number; superseded: number }>('expense_sync_rent_payments_v1', {});
}

export interface OwnerRentIncome {
  id: string;
  propertyId: string;
  propertyName: string;
  stayId: string;
  tenantName: string;
  amount: number;
  paymentMethod: string;
  receivedDate: string;
  receiptNumber: string;
  reference: string | null;
  mediaId: string | null;
}

export async function listOwnerRentIncome(input: {
  propertyId: string | null;
  from: string;
  to: string;
  search?: string;
  limit?: number;
  offset?: number;
}) {
  return rpc<{ items: OwnerRentIncome[]; total: number; totalAmount: number }>('expense_owner_rent_income_v1', {
    p_property_id: input.propertyId,
    p_from: input.from,
    p_to: input.to,
    p_search: input.search?.trim() || null,
    p_limit: input.limit ?? 50,
    p_offset: input.offset ?? 0,
  });
}

async function invokeExpenseMedia<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let message = error.message || 'Expense bill request failed.';
    const response = (error as { context?: unknown }).context;
    if (response instanceof Response) {
      try {
        const payload = await response.clone().json() as { error?: { message?: string } };
        message = payload.error?.message || message;
      } catch {
        // The function returned a non-JSON error; retain the SDK message.
      }
    }
    throw new Error(message);
  }
  return data as T;
}

async function uploadWithProgress(url: string, file: File, onProgress?: (percent: number) => void) {
  await new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PUT', url);
    request.setRequestHeader('Content-Type', file.type);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.round(event.loaded / event.total * 100));
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) resolve();
      else reject(new Error(`Bill upload failed with HTTP ${request.status}. Retry the same upload.`));
    };
    request.onerror = () => reject(new Error('Network error while uploading the bill. Retry the same upload.'));
    request.onabort = () => reject(new Error('Bill upload was cancelled.'));
    request.send(file);
  });
}

export async function uploadExpenseBill(input: {
  file: File;
  scope: ExpenseScope;
  propertyId: string | null;
  requestKey: string;
  onReserved?: (mediaId: string) => void;
  onProgress?: (percent: number) => void;
}): Promise<{ id: string; file: File }> {
  if (!isUuid(input.requestKey)) throw new Error('Invalid bill upload request key.');
  const file = input.file;
  if (!['image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    throw new Error('The bill must be a compressed WebP image no larger than 5 MB.');
  }
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const sha256 = Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const reservation = await invokeExpenseMedia<{ id: string; url?: string; verified?: boolean }>(
    'expense-media-upload-url',
    {
      scope: input.scope,
      propertyId: input.propertyId,
      requestKey: input.requestKey,
      filename: file.name,
      mime: file.type,
      bytes: file.size,
      sha256,
    },
  );
  input.onReserved?.(reservation.id);
  if (!reservation.verified) {
    if (!reservation.url) throw new Error('The bill upload URL was not returned.');
    await uploadWithProgress(reservation.url, file, input.onProgress);
    await invokeExpenseMedia<{ id: string; verified: boolean }>('expense-media-confirm', { mediaId: reservation.id });
  }
  return { id: reservation.id, file };
}

export async function confirmExpenseBill(mediaId: string) {
  return invokeExpenseMedia<{ id: string; verified: boolean }>('expense-media-confirm', { mediaId });
}

export async function readExpenseBill(mediaId: string, download = false) {
  return invokeExpenseMedia<{ url: string; expiresIn: number; mime: string; filename: string }>(
    'expense-media-read-url',
    { mediaId, download },
  );
}

export async function cleanupUnlinkedExpenseBill(mediaId: string) {
  return invokeExpenseMedia<{ deleted: boolean }>('expense-media-cleanup', { mediaId });
}
