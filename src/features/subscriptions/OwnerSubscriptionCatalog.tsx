import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Loader2 } from 'lucide-react';
import { ModalSheet } from '../../components/ui/Primitives';
import { listSubscriptionCatalog, subscriptionCatalogKey, type SubscriptionPlanCatalog } from './subscriptionCatalogApi';
import { featureLabel } from './subscriptionFeatures';

const limitLabel = (value: number | null) => value == null ? 'Unlimited' : String(value);
export function OwnerSubscriptionCatalog() {
  const query = useQuery({ queryKey: subscriptionCatalogKey('owner'), queryFn: listSubscriptionCatalog, staleTime: 15_000 });
  const [detail, setDetail] = useState<SubscriptionPlanCatalog | null>(null);
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const plans = (query.data ?? []).filter((plan) => plan.status === 'PUBLISHED')
    .sort((a, b) => a.display_order - b.display_order || a.name.localeCompare(b.name));
  return <div className="space-y-4">
    <div><h2 className="text-lg font-bold">Subscription & Plans</h2><p className="text-xs text-[#64748B]">Available Plans</p></div>
    {query.isLoading && <div role="status" className="p-6 text-sm"><Loader2 className="inline animate-spin mr-2" />Loading plans…</div>}
    {query.error && <div role="alert" className="p-3 rounded-xl bg-red-50 text-red-700">{query.error instanceof Error ? query.error.message : 'Catalog unavailable.'}
      <button type="button" onClick={() => void query.refetch()} className="ml-3 underline">Retry</button></div>}
    {!query.isLoading && plans.length === 0 && <p className="p-6 text-center text-sm text-[#64748B]">No published plans are available.</p>}
    <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">{plans.map((plan) => {
      const selected = plan.pricing_options.find((option) => option.option_id === selectedOptions[plan.id])
        ?? plan.pricing_options.find((option) => option.is_default)
        ?? plan.pricing_options[0];
      const effectiveMonthly = selected
        ? selected.selling_price_paise / 100 / (selected.duration_unit === 'MONTHS'
          ? selected.duration_value
          : selected.duration_unit === 'YEARS'
            ? selected.duration_value * 12
            : selected.duration_value / 30)
        : 0;
      return <article key={plan.id} className="rounded-2xl border border-[#E2E8F0] dark:border-[#374151] bg-white dark:bg-[#111827] p-4 flex flex-col">
        {plan.recommended && <span className="self-start rounded-full bg-[#DCFCE7] text-[#047857] px-2 py-1 text-[10px] font-semibold">Recommended</span>}
        {plan.display_badge && <span className="mt-2 text-xs font-semibold text-[#047857]">{plan.display_badge}</span>}
        <h3 className="text-base font-bold mt-2">{plan.name}</h3>
        <p className="text-xs text-[#64748B] mt-1">{plan.short_description}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {plan.pricing_options.map((option) => <button key={option.option_id} type="button"
            onClick={() => setSelectedOptions((current) => ({...current,[plan.id]: option.option_id}))}
            className={`min-h-9 rounded-lg border px-3 text-xs ${selected?.option_id === option.option_id ? 'border-[#047857] bg-[#ECFDF5] text-[#047857]' : 'border-[#E2E8F0]'}`}>
            {option.display_label || `${option.duration_value} ${option.duration_unit.toLowerCase()}`}
          </button>)}
        </div>
        {selected && <>
          <div className="mt-3 text-xl font-bold text-[#047857]">₹{(selected.selling_price_paise / 100).toFixed(2)}
            <span className="text-xs font-normal text-[#64748B]"> total / {selected.duration_value} {selected.duration_unit.toLowerCase()}</span>
          </div>
          {selected.original_price_paise != null && selected.original_price_paise > selected.selling_price_paise &&
            <p className="text-xs text-[#64748B] line-through">₹{(selected.original_price_paise / 100).toFixed(2)}
              <span className="ml-2 text-[#047857] no-underline">{Math.round((1 - selected.selling_price_paise / selected.original_price_paise) * 100)}% off · ₹{((selected.original_price_paise - selected.selling_price_paise) / 100).toFixed(2)} savings</span></p>}
          <p className="text-xs text-[#64748B]">Effective monthly: ₹{effectiveMonthly.toFixed(2)}</p>
        </>}
        <p className="mt-2 text-[11px] text-[#64748B]">
          Limits: Properties {limitLabel(plan.max_properties)} · Floors {limitLabel(plan.max_floors)} · Rooms {limitLabel(plan.max_rooms)} · Beds {limitLabel(plan.max_beds)} · Tenants {limitLabel(plan.max_tenants)} · Staff {limitLabel(plan.max_staff)}
        </p>
        <ul className="mt-3 space-y-1 text-xs">{plan.feature_ids.slice(0, 5).map((id) =>
          <li key={id} className="flex gap-1"><Check size={13} className="text-[#047857] shrink-0" />{featureLabel(id)}</li>)}</ul>
        <button type="button" onClick={() => setDetail(plan)} className="mt-auto h-10 rounded-xl border border-[#047857] text-[#047857] font-semibold text-xs">View Plan Details</button>
      </article>;
    })}</div>
    <ModalSheet open={Boolean(detail)} onClose={() => setDetail(null)} title={detail?.name ?? 'Plan Details'} subtitle={detail?.short_description}>
      {detail && <div className="space-y-4 text-sm">
        <p>{detail.detailed_description || detail.short_description}</p>
        <div className="flex flex-wrap gap-2">{detail.pricing_options.map((option) =>
          <button key={option.option_id} type="button" onClick={() => setSelectedOptions((current) => ({...current,[detail.id]: option.option_id}))}
            className="min-h-9 rounded-lg border px-3 text-xs">{option.display_label || `${option.duration_value} ${option.duration_unit.toLowerCase()}`}</button>)}</div>
        {(() => {
          const selected = detail.pricing_options.find((option) => option.option_id === selectedOptions[detail.id])
            ?? detail.pricing_options.find((option) => option.is_default) ?? detail.pricing_options[0];
          return selected ? <>
            <p className="text-xl font-bold text-[#047857]">₹{(selected.selling_price_paise / 100).toFixed(2)} total / {selected.duration_value} {selected.duration_unit.toLowerCase()}</p>
            {selected.original_price_paise != null && selected.original_price_paise > selected.selling_price_paise &&
              <p className="text-xs text-[#64748B]">Original: ₹{(selected.original_price_paise / 100).toFixed(2)} · {Math.round((1 - selected.selling_price_paise / selected.original_price_paise) * 100)}% off</p>}
          </> : null;
        })()}
        <div><strong>Usage limits</strong><p>Properties: {limitLabel(detail.max_properties)} · Floors: {limitLabel(detail.max_floors)} · Rooms: {limitLabel(detail.max_rooms)} · Beds: {limitLabel(detail.max_beds)} · Tenants: {limitLabel(detail.max_tenants)} · Staff: {limitLabel(detail.max_staff)}</p></div>
        <div><strong>Included features</strong><ul className="mt-2 space-y-1">{detail.feature_ids.map((id) => <li key={id}><Check size={14} className="inline text-[#047857]" /> {featureLabel(id)}</li>)}</ul></div>
        {detail.additional_benefits.length > 0 && <div><strong>Additional benefits</strong><ul>{detail.additional_benefits.map((benefit) => <li key={benefit}>• {benefit}</li>)}</ul></div>}
        <button type="button" disabled className="w-full h-11 rounded-xl bg-[#CBD5E1] text-[#64748B] font-semibold">Subscribe — Coming Soon</button>
      </div>}
    </ModalSheet>
  </div>;
}
