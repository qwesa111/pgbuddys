export type DemoRole = 'tenant' | 'owner';
export interface Property {
  id: string; name: string; code: string; address: string; category: string; description: string;
  rent: number; deposit: number; owned: boolean; status: string; ac: boolean; food: boolean;
  amenities: string[]; rules: string; timings: string; rating: number; images: string[];
  contactNumber?: string; contactEmail?: string; ownerName?: string; businessName?: string;
  propertyType?: string; acMode?: 'AC'|'Non-AC'|'Both'; dailyRent?: number;
  sharingTypes?: string[]; sharingRent?: Record<string, number>;
  location?: {building?: string; street?: string; area?: string; landmark?: string; city?: string; state?: string; pin?: string; latitude?: number; longitude?: number};
  photoCategories?: Record<string, string[]>; coverImage?: string;
  safety?: string[]; roomFacilities?: string[]; facilityTimings?: Record<string,{open:string;close:string}>;
  foodOptions?: {available:boolean; type:string; breakfast:boolean; breakfastTime:string; lunch:boolean; lunchTime:string; dinner:boolean; dinnerTime:string; carriage:boolean; items:string[]; weeklyMenu:Record<string,string>};
  policies?: {quietHours:string; gateRestrictions:string; smoking:string; alcohol:string; visitors:string; checkoutNotice:string; refundPeriod:string; customRules:string};
}
export interface Room { id: string; propertyId: string; floor: string; number: string; beds: number; rent: number }
export interface Floor { id: string; propertyId: string; name: string }
export type BedStatus = 'Available' | 'Occupied' | 'Reserved' | 'Maintenance';
export interface Bed { id: string; propertyId: string; floorId: string; roomId: string; number: number; status: BedStatus }
export interface Tenant { id: string; name: string; email: string; propertyId: string; roomId: string; bed: number; status: 'Active' | 'Pending' | 'Rejected' | 'Checked out'; joined: string; rent: number; deposit: number; daily: boolean; reason?: string }
export interface Invoice { id: string; tenantId: string; propertyId: string; amount: number; discount: number; due: string; start: string; end: string; deadline: string }
export interface Payment { id: string; invoiceId: string; amount: number; method: string; date: string; note: string; proof?: string; reference?: string }
export interface DemoRequestBase { id: string; tenantId: string; propertyId: string; stayId: string; status: 'Pending'|'Accepted'|'Rejected'; createdAt: string; effectiveDate?: string; reason?: string; appliedAt?: string }
export interface RentRevisionRequest extends DemoRequestBase { currentRent: number; proposedRent: number; baseRent: number; discount: number }
export interface DemoTransferRequest extends DemoRequestBase { fromRoomId: string; fromBed: number; toRoomId: string; toBed: number; currentRent: number; proposedRent: number }
export interface StayConversionRequest extends DemoRequestBase { fromType: 'MONTHLY'|'DAILY'; toType: 'MONTHLY'|'DAILY'; currentRent: number; proposedRent: number; days?: number }
export interface Expense { id: string; title: string; amount: number; category: string; date: string; propertyId: string }
export interface LocalRecord { id: string; title: string; description: string; status: string; category: string; date: string; propertyId: string; tenantId: string; amount?: number; response?: string; end?: string; image?: string; history: string[] }
export interface DemoState {
  version: 1; role: DemoRole; created: string; profile: {name: string; email: string; mobile: string; business: string};
  properties: Property[]; rooms: Room[]; tenants: Tenant[]; invoices: Invoice[]; payments: Payment[];
  floors: Floor[]; beds: Bed[]; selectedPropertyId: string;
  expenses: Expense[]; records: Record<string, LocalRecord[]>; saved: string[]; registrations: string[];
  preferences: {theme: 'light' | 'dark' | 'system'; notifications: boolean; language: string; quickLinks: string[]};
  rentRequests: RentRevisionRequest[]; transferRequests: DemoTransferRequest[]; conversionRequests: StayConversionRequest[];
}
