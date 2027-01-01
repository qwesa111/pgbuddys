export type Money = number | string;
export type Deduction = { amount: string; reason: string };
export interface Deposit {
 stay_id: string; property_id: string; property_name: string; tenant_name: string; tenant_mobile: string;
 photo_media_id: string | null; floor_name: string | null; room_number: string | null; bed_code: string | null;
 stay_status: string; joining_date: string; actual_checkout_date: string | null;
 agreed: Money | null; collected: Money; outstanding: Money | null; refunded: Money;
 deduction: Money | null; refundable: Money | null; refund_pending: Money | null;
 deductions: Deduction[] | null; refund_deadline: string | null; checkout_date: string | null; approved_at: string | null;
 collection_status: string; refund_status: string; reconciliation_required: boolean; reconciliation_note: string | null;
}
export interface DepositTransaction {
 id: string; stay_id: string; kind: string; amount: Money; payment_method: string | null; payment_date: string;
 reference: string | null; notes: string | null; media_id: string | null; recorded_by_name: string | null;
 recorded_by: string; receipt_number: string; tenant_name: string; property_name: string;
}
export interface DepositPage {
 items: Deposit[]; totalCount: number;
 summary: { required: Money; collected: Money; outstanding: Money; refundPending: Money; refunded: Money; reconciliationCount: number };
}
export interface DepositFilters { search?: string; floor?: string; room?: string; status?: string; tab?: string; stayId?: string }
