export type DemoRole = 'tenant' | 'owner';
export interface Property {
  id: string; name: string; code: string; address: string; category: string; description: string;
  rent: number; deposit: number; owned: boolean; status: string; ac: boolean; food: boolean;
  amenities: string[]; rules: string; timings: string; rating: number; images: string[];
}
export interface Room { id: string; propertyId: string; floor: string; number: string; beds: number; rent: number }
export interface Tenant { id: string; name: string; email: string; propertyId: string; roomId: string; bed: number; status: 'Active' | 'Pending' | 'Rejected' | 'Checked out'; joined: string; rent: number; deposit: number; daily: boolean; reason?: string }
export interface Invoice { id: string; tenantId: string; propertyId: string; amount: number; discount: number; due: string; start: string; end: string; deadline: string }
export interface Payment { id: string; invoiceId: string; amount: number; method: string; date: string; note: string }
export interface Expense { id: string; title: string; amount: number; category: string; date: string; propertyId: string }
export interface LocalRecord { id: string; title: string; description: string; status: string; category: string; date: string; propertyId: string; tenantId: string; amount?: number; response?: string; end?: string; image?: string; history: string[] }
export interface DemoState {
  version: 1; role: DemoRole; created: string; profile: {name: string; email: string; mobile: string; business: string};
  properties: Property[]; rooms: Room[]; tenants: Tenant[]; invoices: Invoice[]; payments: Payment[];
  expenses: Expense[]; records: Record<string, LocalRecord[]>; saved: string[]; registrations: string[];
  preferences: {theme: 'light' | 'dark' | 'system'; notifications: boolean; language: string; quickLinks: string[]};
}
