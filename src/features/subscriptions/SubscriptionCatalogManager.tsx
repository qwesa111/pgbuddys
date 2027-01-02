import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Loader2, Plus, Trash2 } from 'lucide-react';
import { ModalSheet } from '../../components/ui/Primitives';
import {
  lifecycleSubscriptionPlan,
  listSubscriptionCatalog,
  publishSubscriptionPlan,
  saveSubscriptionPlan,
  subscriptionCatalogKey,
  type SubscriptionPlanCatalog,
  type SubscriptionPlanPayload,
  type SubscriptionPricingOption,
  type DurationUnit,
  type SubscriptionStatus,
} from './subscriptionCatalogApi';
import { SUBSCRIPTION_FEATURES, featureLabel } from './subscriptionFeatures';

const emptyPayload = (): SubscriptionPlanPayload => ({
  code: '', name: '', short_description: '', detailed_description: '', display_badge: null,
  recommended: false, display_order: 0, currency: 'INR', original_price_paise: null,
  selling_price_paise: 0, duration_value: 1, duration_unit: 'MONTHS',
  max_properties: null, max_floors: null, max_rooms: null, max_beds: null,
  max_tenants: null, max_staff: null, feature_ids: [], additional_benefits: [], status: 'DRAFT',
  pricing_options: [{
    option_id: 'OPTION_1', display_label: '1 Month', duration_value: 1, duration_unit: 'MONTHS',
    original_price_paise: null, selling_price_paise: 0, is_default: true, is_recommended: false,
    display_order: 0, enabled: true,
  }],
});
const toPaise = (value: string) => Math.round(Number(value || 0) * 100);
const duration = (plan: SubscriptionPlanCatalog) =>
  `${plan.duration_value} ${plan.duration_unit.toLowerCase()}`;
const limitLabel = (value: number | null) => value == null ? 'Unlimited' : String(value);

export function SubscriptionCatalogManager() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: subscriptionCatalogKey('admin'), queryFn: listSubscriptionCatalog, staleTime: 15_000 });
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'ALL' | SubscriptionStatus>('ALL');
  const [durationFilter, setDurationFilter] = useState<'ALL' | 'DAYS' | 'MONTHS' | 'YEARS'>('ALL');
  const [view, setView] = useState<'table' | 'cards'>('table');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<SubscriptionPlanCatalog | null>(null);
  const [payload, setPayload] = useState<SubscriptionPlanPayload>(emptyPayload);
  const [benefits, setBenefits] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [details, setDetails] = useState<SubscriptionPlanCatalog | null>(null);
  const [previewOptionId, setPreviewOptionId] = useState('OPTION_1');
  const [confirm, setConfirm] = useState<{ plan: SubscriptionPlanCatalog; action: 'DEACTIVATE' | 'ARCHIVE' | 'DELETE' | 'DUPLICATE' } | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: subscriptionCatalogKey('admin') });
  const save = useMutation({
    mutationFn: (input: { id?: string; expectedRevision?: number; payload: SubscriptionPlanPayload }) => saveSubscriptionPlan(input),
    onSuccess: () => { refresh(); setFormOpen(false); setError(''); setNotice('Subscription plan saved.'); },
    onError: (reason) => setError(reason instanceof Error ? reason.message : 'Plan could not be saved.'),
  });
  const publish = useMutation({
    mutationFn: (plan: SubscriptionPlanCatalog) => publishSubscriptionPlan(plan.id, plan.revision),
    onSuccess: () => { refresh(); setNotice('Subscription plan published.'); },
    onError: (reason) => setError(reason instanceof Error ? reason.message : 'Plan could not be published.'),
  });
  const lifecycle = useMutation({
    mutationFn: (input: { plan: SubscriptionPlanCatalog; action: 'DEACTIVATE' | 'ARCHIVE' | 'DELETE' | 'DUPLICATE' }) =>
      lifecycleSubscriptionPlan(input.plan.id, input.plan.revision, input.action),
    onSuccess: () => { refresh(); setConfirm(null); setNotice('Subscription plan lifecycle updated.'); },
    onError: (reason) => setError(reason instanceof Error ? reason.message : 'Lifecycle action failed.'),
  });

  useEffect(() => {
    const open = () => {     setEditing(null); setPayload(emptyPayload()); setBenefits(''); setPreviewOptionId('OPTION_1'); setFormOpen(true); };
    window.addEventListener('pgbuddy:subscription-create', open);
    return () => window.removeEventListener('pgbuddy:subscription-create', open);
  }, []);

  const openEdit = (plan: SubscriptionPlanCatalog) => {
    const pending = plan.pending_payload && typeof plan.pending_payload === 'object'
      ? plan.pending_payload as Record<string, unknown> : {};
    const pendingOptions = Array.isArray(pending.pricing_options)
      ? pending.pricing_options as SubscriptionPricingOption[]
      : pending.selling_price_paise != null && pending.duration_value != null && pending.duration_unit != null
        ? [{
          option_id: 'LEGACY_PENDING',
          display_label: `${String(pending.duration_value)} ${String(pending.duration_unit).toLowerCase()}`,
          duration_value: Number(pending.duration_value),
          duration_unit: String(pending.duration_unit) as DurationUnit,
          original_price_paise: pending.original_price_paise == null ? null : Number(pending.original_price_paise),
          selling_price_paise: Number(pending.selling_price_paise),
          is_default: true,
          is_recommended: false,
          display_order: 0,
          enabled: true,
        }]
        : plan.pricing_options;
    const merged = {
      ...plan,
      ...pending,
      status: plan.status,
      pricing_options: pendingOptions,
      feature_ids: Array.isArray(pending.feature_ids) ? pending.feature_ids as string[] : plan.feature_ids,
      additional_benefits: Array.isArray(pending.additional_benefits) ? pending.additional_benefits as string[] : plan.additional_benefits,
    } as SubscriptionPlanPayload;
    setEditing(plan);
    setPayload(merged);
    setPreviewOptionId(pendingOptions.find((option) => option.is_default)?.option_id ?? pendingOptions[0]?.option_id ?? '');
    setBenefits(merged.additional_benefits.join('\n'));
    setFormOpen(true);
    setError('');
  };
  const openNew = () => {
    setEditing(null); setPayload(emptyPayload()); setBenefits(''); setPreviewOptionId('OPTION_1'); setError(''); setFormOpen(true);
  };
  const setField = <K extends keyof SubscriptionPlanPayload>(key: K, value: SubscriptionPlanPayload[K]) =>
    setPayload((current) => ({ ...current, [key]: value }));
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!payload.code.trim() || !payload.name.trim() || payload.pricing_options.length < 1
      || payload.pricing_options.filter((option) => option.enabled && option.is_default).length !== 1
      || payload.pricing_options.filter((option) => option.enabled).length < 1
      || payload.pricing_options.filter((option) => option.enabled && option.is_recommended).length > 1) {
      setError('Enter a valid code/name and configure one enabled default pricing option.');
      return;
    }
    const seenIds = new Set<string>();
    const seenDurations = new Set<string>();
    for (const option of payload.pricing_options) {
      const id = option.option_id.trim().toUpperCase();
      const durationKey = option.duration_unit === 'YEARS'
        ? `MONTHS:${option.duration_value * 12}`
        : option.duration_unit === 'MONTHS'
          ? `MONTHS:${option.duration_value}`
          : `DAYS:${option.duration_value}`;
      if (seenIds.has(id) || seenDurations.has(durationKey)) {
        setError('Pricing option identifiers and equivalent durations must be unique.');
        return;
      }
      seenIds.add(id);
      seenDurations.add(durationKey);
    }
    const next: SubscriptionPlanPayload = {
      ...payload,
      code: payload.code.trim().toUpperCase(),
      name: payload.name.trim(),
      additional_benefits: benefits.split('\n').map((value) => value.trim()).filter(Boolean),
      status: editing ? editing.status : 'DRAFT',
      pricing_options: payload.pricing_options.map((option) => ({
        ...option,
        option_id: option.option_id.trim().toUpperCase(),
        display_label: option.display_label?.trim() || null,
      })),
    };
    save.mutate({ id: editing?.id, expectedRevision: editing?.revision, payload: next });
  };
  const filtered = useMemo(() => (query.data ?? []).filter((plan) =>
    (status === 'ALL' || plan.status === status)
    && (durationFilter === 'ALL' || plan.duration_unit === durationFilter)
    && (`${plan.name} ${plan.code}`.toLowerCase().includes(search.toLowerCase()))
  ).sort((a, b) => a.display_order - b.display_order || a.name.localeCompare(b.name)), [query.data, search, status, durationFilter]);
  const plans = query.data ?? [];
  const previewOption = payload.pricing_options.find((option) => option.option_id === previewOptionId)
    ?? payload.pricing_options.find((option) => option.is_default)
    ?? payload.pricing_options.find((option) => option.enabled)
    ?? payload.pricing_options[0];
  const effectiveMonthly = previewOption
    ? previewOption.selling_price_paise / 100 / (previewOption.duration_unit === 'MONTHS'
      ? previewOption.duration_value
      : previewOption.duration_unit === 'YEARS'
        ? previewOption.duration_value * 12
        : previewOption.duration_value / 30)
    : 0;
  const total = plans.length;
  const published = plans.filter((plan) => plan.status === 'PUBLISHED').length;
  const drafts = plans.filter((plan) => plan.status === 'DRAFT').length;
  const inactive = plans.filter((plan) => plan.status === 'INACTIVE').length;

  return <div className="space-y-4">
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {[['Total Plans', total], ['Published', published], ['Drafts', drafts], ['Inactive', inactive]].map(([label, value]) =>
        <div key={String(label)} className="rounded-xl border border-[#E2E8F0] dark:border-[#374151] bg-white dark:bg-[#111827] p-3">
          <div className="text-[11px] text-[#64748B]">{label}</div><strong className="text-xl">{value}</strong>
        </div>)}
    </div>
    <div className="flex flex-wrap gap-2 items-center">
      <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or code"
        className="h-10 rounded-xl border border-[#E2E8F0] dark:border-[#374151] bg-white dark:bg-[#111827] px-3 text-xs" />
      <select value={status} onChange={(event) => setStatus(event.target.value as 'ALL' | SubscriptionStatus)}
        className="h-10 rounded-xl border border-[#E2E8F0] dark:border-[#374151] bg-white dark:bg-[#111827] px-3 text-xs">
        <option value="ALL">All statuses</option>{['DRAFT','PUBLISHED','INACTIVE','ARCHIVED'].map((value) => <option key={value}>{value}</option>)}
      </select>
      <select value={durationFilter} onChange={(event) => setDurationFilter(event.target.value as 'ALL' | 'DAYS' | 'MONTHS' | 'YEARS')}
        className="h-10 rounded-xl border border-[#E2E8F0] dark:border-[#374151] bg-white dark:bg-[#111827] px-3 text-xs">
        <option value="ALL">All durations</option><option value="DAYS">Days</option><option value="MONTHS">Months</option><option value="YEARS">Years</option>
      </select>
      <button type="button" onClick={() => setView(view === 'table' ? 'cards' : 'table')} className="h-10 px-3 rounded-xl border text-xs">
        {view === 'table' ? 'Card view' : 'Table view'}
      </button>
      <button type="button" onClick={openNew} className="h-10 px-3 rounded-xl bg-[#047857] text-white text-xs font-semibold inline-flex items-center gap-1">
        <Plus size={15} /> Create Plan
      </button>
    </div>
    {query.isLoading && <div role="status" className="p-6 text-sm text-[#64748B]"><Loader2 className="inline animate-spin mr-2" />Loading plans…</div>}
    {query.error && <div role="alert" className="p-3 rounded-xl bg-red-50 text-red-700">{query.error instanceof Error ? query.error.message : 'Catalog unavailable.'}
      <button type="button" onClick={() => void query.refetch()} className="ml-3 underline">Retry</button></div>}
    {error && <div role="alert" className="p-3 rounded-xl bg-red-50 text-red-700">{error}</div>}
    {notice && <div role="status" className="p-3 rounded-xl bg-emerald-50 text-emerald-700">{notice}
      <button type="button" onClick={() => setNotice('')} className="ml-3 underline">Dismiss</button></div>}
    {!query.isLoading && filtered.length === 0 && <div className="p-6 text-center text-sm text-[#64748B]">No subscription plans found.</div>}
    {view === 'table' && filtered.length > 0 && <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] dark:border-[#374151]">
      <table className="w-full text-xs"><thead className="bg-[#F8FAFC] dark:bg-[#1F2937]"><tr>{['Plan','Code','Price','Validity','Features','Status','Created','Updated','Actions'].map((label) =>
        <th key={label} className="p-3 text-left">{label}</th>)}</tr></thead><tbody>{filtered.map((plan) =>
        <tr key={plan.id} className="border-t border-[#E2E8F0] dark:border-[#374151]">
          <td className="p-3 font-semibold">{plan.name}</td><td className="p-3 font-mono">{plan.code}</td>
          <td className="p-3">₹{(plan.selling_price_paise / 100).toFixed(2)}</td><td className="p-3">{duration(plan)}</td>
          <td className="p-3">{plan.feature_ids.length}</td><td className="p-3">{plan.status}</td>
          <td className="p-3">{new Date(plan.created_at).toLocaleDateString('en-IN')}</td>
          <td className="p-3">{new Date(plan.updated_at).toLocaleDateString('en-IN')}</td>
          <td className="p-3"><div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setDetails(plan)} className="underline">View Details</button>
            {plan.status !== 'ARCHIVED' && <button type="button" onClick={() => openEdit(plan)} className="underline">Edit</button>}
            {(plan.status !== 'PUBLISHED' && plan.status !== 'ARCHIVED' || (plan.status === 'PUBLISHED' && plan.pending_payload)) &&
              <button type="button" disabled={publish.isPending} onClick={() => publish.mutate(plan)} className="underline">Publish</button>}
            {plan.status === 'PUBLISHED' && <button type="button" onClick={() => setConfirm({ plan, action: 'DEACTIVATE' })} className="underline">Deactivate</button>}
            {plan.status !== 'ARCHIVED' && <button type="button" onClick={() => setConfirm({ plan, action: 'ARCHIVE' })} className="underline">Archive</button>}
            <button type="button" onClick={() => setConfirm({ plan, action: 'DUPLICATE' })} className="underline"><Copy size={13} className="inline" /> Duplicate</button>
            {plan.status === 'DRAFT' && plan.published_at === null && <button type="button" onClick={() => setConfirm({ plan, action: 'DELETE' })} className="text-red-600 underline"><Trash2 size={13} className="inline" /> Delete</button>}
          </div></td>
        </tr>)}</tbody></table>
    </div>}
    {view === 'cards' && <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">{filtered.map((plan) =>
      <article key={plan.id} className="rounded-2xl border border-[#E2E8F0] dark:border-[#374151] bg-white dark:bg-[#111827] p-4">
        <strong>{plan.name}</strong><p className="text-xs text-[#64748B]">{plan.code} · {plan.status}</p>
        <p className="text-lg font-bold text-[#047857]">₹{(plan.selling_price_paise / 100).toFixed(2)} / {duration(plan)}</p>
        <p className="text-xs mt-2">{plan.short_description}</p>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          <button type="button" onClick={() => setDetails(plan)} className="underline">View Details</button>
          {plan.status !== 'ARCHIVED' && <button type="button" onClick={() => openEdit(plan)} className="underline">Edit</button>}
          {(plan.status !== 'PUBLISHED' && plan.status !== 'ARCHIVED' || (plan.status === 'PUBLISHED' && plan.pending_payload)) &&
            <button type="button" onClick={() => publish.mutate(plan)} className="underline">Publish</button>}
          {plan.status === 'PUBLISHED' && <button type="button" onClick={() => setConfirm({ plan, action: 'DEACTIVATE' })} className="underline">Deactivate</button>}
          {plan.status !== 'ARCHIVED' && <button type="button" onClick={() => setConfirm({ plan, action: 'ARCHIVE' })} className="underline">Archive</button>}
          <button type="button" onClick={() => setConfirm({ plan, action: 'DUPLICATE' })} className="underline">Duplicate</button>
          {plan.status === 'DRAFT' && plan.published_at === null && <button type="button" onClick={() => setConfirm({ plan, action: 'DELETE' })} className="text-red-600 underline">Delete</button>}
        </div>
      </article>)}</div>}

    <ModalSheet open={formOpen} onClose={() => setFormOpen(false)} title={editing ? 'Edit Subscription Plan' : 'Create Subscription Plan'} subtitle="Catalog configuration only. Payment activation is not performed.">
      <form onSubmit={submit} className="space-y-5 text-xs">
        <section className="space-y-2"><h3 className="font-semibold">Basic information</h3>
          <input required value={payload.name} onChange={(e) => setField('name', e.target.value)} placeholder="Plan name" className="w-full h-10 rounded-lg border px-3" />
          <input required disabled={Boolean(editing && editing.status !== 'DRAFT')} value={payload.code} onChange={(e) => setField('code', e.target.value.toUpperCase())} placeholder="Stable plan code" className="w-full h-10 rounded-lg border px-3 font-mono disabled:bg-[#F1F5F9]" />
          <input value={payload.short_description} onChange={(e) => setField('short_description', e.target.value)} placeholder="Short description" className="w-full h-10 rounded-lg border px-3" />
          <textarea value={payload.detailed_description} onChange={(e) => setField('detailed_description', e.target.value)} placeholder="Detailed description" className="w-full rounded-lg border p-3" />
          <input value={payload.display_badge ?? ''} onChange={(e) => setField('display_badge', e.target.value || null)} placeholder="Optional badge" className="w-full h-10 rounded-lg border px-3" />
          <label className="flex gap-2 items-center"><input type="checkbox" checked={payload.recommended} onChange={(e) => setField('recommended', e.target.checked)} /> Recommended plan</label>
          <input type="number" value={payload.display_order} onChange={(e) => setField('display_order', Number(e.target.value))} placeholder="Display order" className="w-full h-10 rounded-lg border px-3" />
        </section>
        <section className="space-y-3"><h3 className="font-semibold">Pricing options</h3>
          {payload.pricing_options.map((option, index) => <div key={option.id ?? option.option_id} className="rounded-xl border p-3 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <input value={option.option_id} disabled={Boolean(option.id && editing && editing.status !== 'DRAFT')} onChange={(e) => setField('pricing_options', payload.pricing_options.map((item, itemIndex) => itemIndex === index ? {...item, option_id: e.target.value.toUpperCase()} : item))} placeholder="Stable option ID" className="h-9 rounded-lg border px-3 font-mono disabled:bg-[#F1F5F9]" />
              <input value={option.display_label ?? ''} onChange={(e) => setField('pricing_options', payload.pricing_options.map((item, itemIndex) => itemIndex === index ? {...item, display_label: e.target.value || null} : item))} placeholder="Display label" className="h-9 rounded-lg border px-3" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input type="number" min="1" value={option.duration_value} onChange={(e) => setField('pricing_options', payload.pricing_options.map((item, itemIndex) => itemIndex === index ? {...item, duration_value: Number(e.target.value)} : item))} className="h-9 rounded-lg border px-3" />
              <select value={option.duration_unit} onChange={(e) => setField('pricing_options', payload.pricing_options.map((item, itemIndex) => itemIndex === index ? {...item, duration_unit: e.target.value as DurationUnit} : item))} className="h-9 rounded-lg border px-3">
                <option value="DAYS">Days</option><option value="MONTHS">Months</option><option value="YEARS">Years</option>
              </select>
            </div>
            <label className="flex items-center justify-between gap-3"><span>Display order</span>
              <input type="number" value={option.display_order} onChange={(e) => setField('pricing_options', payload.pricing_options.map((item, itemIndex) => itemIndex === index ? {...item, display_order: Number(e.target.value)} : item))} className="w-32 h-9 rounded-lg border px-3" />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <input value={option.original_price_paise == null ? '' : (option.original_price_paise / 100).toFixed(2)} onChange={(e) => setField('pricing_options', payload.pricing_options.map((item, itemIndex) => itemIndex === index ? {...item, original_price_paise: e.target.value.trim() ? toPaise(e.target.value) : null} : item))} placeholder="Original ₹" className="h-9 rounded-lg border px-3" />
              <input value={(option.selling_price_paise / 100).toFixed(2)} onChange={(e) => setField('pricing_options', payload.pricing_options.map((item, itemIndex) => itemIndex === index ? {...item, selling_price_paise: toPaise(e.target.value)} : item))} placeholder="Selling ₹" className="h-9 rounded-lg border px-3" />
            </div>
            <div className="flex flex-wrap gap-3">
              <label><input type="checkbox" checked={option.enabled} onChange={(e) => setField('pricing_options', payload.pricing_options.map((item, itemIndex) => itemIndex === index ? {...item, enabled: e.target.checked} : item))} /> Enabled</label>
              <label><input type="radio" name="default-option" checked={option.is_default} onChange={() => setField('pricing_options', payload.pricing_options.map((item, itemIndex) => ({...item, is_default: itemIndex === index})))} /> Default</label>
              <label><input type="checkbox" checked={option.is_recommended} onChange={(e) => setField('pricing_options', payload.pricing_options.map((item, itemIndex) => itemIndex === index ? {...item, is_recommended: e.target.checked} : item))} /> Recommended</label>
              <button type="button" onClick={() => setField('pricing_options', payload.pricing_options.filter((_, itemIndex) => itemIndex !== index))} className="text-red-600 underline">Remove</button>
            </div>
            <p>{option.original_price_paise != null && option.original_price_paise > option.selling_price_paise
              ? `${Math.round((1 - option.selling_price_paise / option.original_price_paise) * 100)}% discount · ₹${((option.original_price_paise - option.selling_price_paise) / 100).toFixed(2)} savings`
              : 'No discount'}</p>
          </div>)}
          <button type="button" onClick={() => setField('pricing_options', [...payload.pricing_options, {
            option_id: `OPTION_${payload.pricing_options.length + 1}`, display_label: null, duration_value: 1, duration_unit: 'MONTHS',
            original_price_paise: null, selling_price_paise: 0, is_default: false, is_recommended: false,
            display_order: payload.pricing_options.length, enabled: true,
          }])} className="underline">Add Pricing Option</button>
        </section>
        <section className="space-y-2"><h3 className="font-semibold">Usage limits (blank means Unlimited)</h3>
          {([
            ['max_properties','Properties'],['max_floors','Floors'],['max_rooms','Rooms'],['max_beds','Beds'],['max_tenants','Tenants'],['max_staff','Staff']
          ] as const).map(([key,label]) => <label key={key} className="flex items-center justify-between gap-3"><span>{label}</span>
            <input type="number" min="0" value={payload[key] ?? ''} onChange={(e) => setField(key, e.target.value === '' ? null : Number(e.target.value))} placeholder="Unlimited" className="w-32 h-9 rounded-lg border px-3" /></label>)}
        </section>
        <section className="space-y-2"><h3 className="font-semibold">Features ({payload.feature_ids.length} selected)</h3>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => setField('feature_ids', SUBSCRIPTION_FEATURES.map((feature) => feature.id))} className="underline">Select All Features</button>
            <button type="button" onClick={() => setField('feature_ids', [])} className="underline">Deselect All</button>
          </div>
          {[...new Set(SUBSCRIPTION_FEATURES.map((feature) => feature.category))].map((category) => {
            const ids = SUBSCRIPTION_FEATURES.filter((feature) => feature.category === category).map((feature) => feature.id);
            const selected = ids.every((id) => payload.feature_ids.some((value) => value === id));
            return <button key={category} type="button" onClick={() => setField('feature_ids', selected
              ? payload.feature_ids.filter((id) => !ids.some((value) => value === id))
              : [...new Set([...payload.feature_ids, ...ids])])} className="mr-3 underline">
              {selected ? `Deselect ${category}` : `Select ${category}`}
            </button>;
          })}
          {SUBSCRIPTION_FEATURES.map((feature) => <label key={feature.id} className="flex gap-2 items-center">
            <input type="checkbox" checked={payload.feature_ids.includes(feature.id)} onChange={(e) => setField('feature_ids', e.target.checked ? [...payload.feature_ids, feature.id] : payload.feature_ids.filter((id) => id !== feature.id))} />
            {feature.label}
          </label>)}
        </section>
        <section><h3 className="font-semibold mb-2">Additional benefits</h3><textarea value={benefits} onChange={(e) => setBenefits(e.target.value)} placeholder="One benefit per line" className="w-full rounded-lg border p-3" /></section>
        <section className="rounded-2xl border border-[#D1FAE5] bg-[#F0FDF4] p-4 text-[#172B24]">
          <h3 className="font-semibold">Live Owner Preview</h3>
          {payload.recommended && <span className="inline-block rounded-full bg-[#DCFCE7] text-[#047857] px-2 py-1 text-[10px] font-semibold mt-2">Recommended</span>}
          {payload.display_badge && <p className="text-xs font-semibold text-[#047857] mt-2">{payload.display_badge}</p>}
          <p className="text-lg font-bold mt-2">{payload.name || 'Plan name'}</p>
          <p className="text-xs">{payload.short_description || 'Short description'}</p>
          {payload.pricing_options.filter((option) => option.enabled).map((option) =>
            <button key={option.option_id} type="button" onClick={() => setPreviewOptionId(option.option_id)} className="mr-2 underline">{option.display_label || `${option.duration_value} ${option.duration_unit.toLowerCase()}`}</button>)}
          {previewOption && <>
            <p className="text-xl font-bold text-[#047857] mt-2">₹{(previewOption.selling_price_paise / 100).toFixed(2)} / {previewOption.duration_value} {previewOption.duration_unit.toLowerCase()}</p>
            {previewOption.original_price_paise != null && previewOption.original_price_paise > previewOption.selling_price_paise &&
              <p className="text-xs line-through">₹{(previewOption.original_price_paise / 100).toFixed(2)} · {Math.round((1 - previewOption.selling_price_paise / previewOption.original_price_paise) * 100)}% off</p>}
            <p className="text-xs">Effective monthly: ₹{effectiveMonthly.toFixed(2)}</p>
          </>}
          <p className="text-[11px] text-[#64748B] mt-2">
            Limits: Properties {limitLabel(payload.max_properties)} · Floors {limitLabel(payload.max_floors)} · Rooms {limitLabel(payload.max_rooms)} · Beds {limitLabel(payload.max_beds)} · Tenants {limitLabel(payload.max_tenants)} · Staff {limitLabel(payload.max_staff)}
          </p>
          <p className="text-xs mt-2">{payload.feature_ids.length} features selected</p>
          <ul className="text-xs mt-2">{payload.feature_ids.slice(0, 5).map((id) => <li key={id}><Check size={13} className="inline text-[#047857]" /> {featureLabel(id)}</li>)}</ul>
        </section>
        {error && <p role="alert" className="text-red-600">{error}</p>}
        <button type="submit" disabled={save.isPending} className="w-full h-11 rounded-xl bg-[#047857] text-white font-semibold">
          {save.isPending ? 'Saving…' : editing ? 'Save Changes' : 'Save Draft'}
        </button>
      </form>
    </ModalSheet>
    <ModalSheet open={Boolean(details)} onClose={() => setDetails(null)} title={details?.name ?? 'Plan Details'} subtitle={details?.code}>
      {details && <div className="space-y-3 text-sm">
        <p>{details.detailed_description || details.short_description}</p>
        <p><strong>Price:</strong> ₹{(details.selling_price_paise / 100).toFixed(2)} / {duration(details)}</p>
        <p><strong>Features:</strong> {details.feature_ids.map(featureLabel).join(', ') || 'None'}</p>
        <p><strong>Limits:</strong> Properties {limitLabel(details.max_properties)}, Floors {limitLabel(details.max_floors)}, Rooms {limitLabel(details.max_rooms)}, Beds {limitLabel(details.max_beds)}, Tenants {limitLabel(details.max_tenants)}, Staff {limitLabel(details.max_staff)}</p>
        <p><strong>Created:</strong> {new Date(details.created_at).toLocaleString('en-IN')} · <strong>Updated:</strong> {new Date(details.updated_at).toLocaleString('en-IN')}</p>
      </div>}
    </ModalSheet>
    <ModalSheet open={Boolean(confirm)} onClose={() => setConfirm(null)} title="Confirm plan action" subtitle="This action changes catalog lifecycle state.">
      <div className="space-y-4 text-sm"><p>{confirm?.plan.name}: {confirm?.action.toLowerCase()}</p>
        <button type="button" disabled={lifecycle.isPending} onClick={() => confirm && lifecycle.mutate({ plan: confirm.plan, action: confirm.action })} className="w-full h-11 rounded-xl bg-[#047857] text-white">
          {lifecycle.isPending ? 'Processing…' : 'Confirm'}
        </button>
      </div>
    </ModalSheet>
  </div>;
}
