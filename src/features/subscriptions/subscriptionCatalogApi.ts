import { supabase } from '../../lib/supabase';

export type SubscriptionStatus = 'DRAFT' | 'PUBLISHED' | 'INACTIVE' | 'ARCHIVED';
export type DurationUnit = 'DAYS' | 'MONTHS' | 'YEARS';
export interface SubscriptionPricingOption {
  id?: string;
  option_id: string;
  display_label: string | null;
  duration_value: number;
  duration_unit: DurationUnit;
  original_price_paise: number | null;
  selling_price_paise: number;
  is_default: boolean;
  is_recommended: boolean;
  display_order: number;
  enabled: boolean;
}
export interface SubscriptionPlanCatalog {
  id: string;
  current_version_id: string | null;
  code: string;
  name: string;
  short_description: string;
  detailed_description: string;
  display_badge: string | null;
  recommended: boolean;
  display_order: number;
  currency: 'INR';
  original_price_paise: number | null;
  selling_price_paise: number;
  duration_value: number;
  duration_unit: DurationUnit;
  max_properties: number | null;
  max_floors: number | null;
  max_rooms: number | null;
  max_beds: number | null;
  max_tenants: number | null;
  max_staff: number | null;
  feature_ids: string[];
  additional_benefits: string[];
  pricing_options: SubscriptionPricingOption[];
  status: SubscriptionStatus;
  revision: number;
  pending_payload: Record<string, unknown> | null;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  archived_at: string | null;
}
export type SubscriptionPlanPayload = Omit<SubscriptionPlanCatalog,
  'id' | 'current_version_id' | 'revision' | 'pending_payload' | 'created_by' | 'updated_by'
  | 'created_at' | 'updated_at' | 'published_at' | 'archived_at'>;

export const subscriptionCatalogKey = (role: 'admin' | 'owner') => ['subscription-catalog', role] as const;

function rpcError(error: { message?: string } | null, fallback: string): Error {
  return new Error(error?.message || fallback);
}

export async function listSubscriptionCatalog(): Promise<SubscriptionPlanCatalog[]> {
  const { data, error } = await supabase.rpc('subscription_catalog_list_v1');
  if (error) throw rpcError(error, 'Subscription catalog could not be loaded.');
  return Array.isArray(data) ? data as SubscriptionPlanCatalog[] : [];
}

export async function saveSubscriptionPlan(input: {
  id?: string;
  expectedRevision?: number;
  payload: SubscriptionPlanPayload;
}): Promise<SubscriptionPlanCatalog> {
  const { data, error } = await supabase.rpc('subscription_plan_save_v1', {
    p_id: input.id ?? null,
    p_expected_revision: input.expectedRevision ?? null,
    p_payload: input.payload,
  });
  if (error) throw rpcError(error, 'Subscription plan could not be saved.');
  return data as SubscriptionPlanCatalog;
}

export async function publishSubscriptionPlan(id: string, revision: number): Promise<SubscriptionPlanCatalog> {
  const { data, error } = await supabase.rpc('subscription_plan_publish_v1', {
    p_id: id,
    p_expected_revision: revision,
  });
  if (error) throw rpcError(error, 'Subscription plan could not be published.');
  return data as SubscriptionPlanCatalog;
}

export async function lifecycleSubscriptionPlan(
  id: string,
  revision: number,
  action: 'DEACTIVATE' | 'ARCHIVE' | 'DELETE' | 'DUPLICATE',
): Promise<SubscriptionPlanCatalog | { deleted: true }> {
  const { data, error } = await supabase.rpc('subscription_plan_lifecycle_v1', {
    p_id: id,
    p_expected_revision: revision,
    p_action: action,
  });
  if (error) throw rpcError(error, 'Subscription plan lifecycle action could not be completed.');
  return data as SubscriptionPlanCatalog | { deleted: true };
}
