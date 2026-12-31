-- Read-only hosted compatibility check for
-- 20270208000000_unified_edit_rent_and_stay_type.sql.
-- Run each SELECT block before any manual installation. This script makes no
-- schema or data changes.

-- 1. Existing hosted definitions and execution grants for affected functions.
with relevant_functions as (
  select p.*
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public'
    and p.proname=any(array[
      '_rent_apply_rental_modification_credit_v1',
      '_rent_cancel_reversed_payment_credit_v1',
      '_conversion_settlement_v1',
      '_rent_carry_forward_authorized_credit_v1',
      '_conversion_validate_proposal_v1',
      '_rent_credit_event_validate_v1',
      '_rent_credit_remaining_v1',
      '_rent_daily_invoice_calculation_v1',
      '_rent_release_invoice_excess_allocations_v1',
      '_rent_guard_unsettled_modification_credit_v1',
      '_rent_rental_modification_fingerprint_v1',
      '_rent_transfer_corrected_payment_credit_v1',
      '_conversion_invoice_discount_snapshot_v1',
      '_rent_apply_current_invoice_revision_v1',
      '_rent_apply_unified_invoice_revision_v1',
      '_rent_first_invoice_period',
      '_rent_issue_initial_invoice_v1',
      '_stay_conversion_execute_one_v1',
      '_stay_conversion_preview_v2',
      'owner_apply_rental_modification_credit_v1',
      'owner_edit_tenant_rent_v1',
      'owner_reconcile_rental_modification_credit_v1',
      'owner_preview_stay_conversion_v2',
      'owner_request_stay_conversion_v2',
      'process_scheduled_stay_conversions_v1',
      'rent_generate_due_invoices_v1',
      'rent_payment_correct_v1',
      'rent_payment_correction_preview_v1',
      '_rent_payment_correction_invoice_scope_v1',
      'rent_record_payment_v1',
      'rent_reverse_payment_v1',
      'tenant_accept_stay_conversion_v2'
    ])
)
select
  p.oid::regprocedure::text as signature,
  pg_catalog.pg_get_function_identity_arguments(p.oid) as identity_arguments,
  pg_catalog.pg_get_function_result(p.oid) as result_type,
  p.prosecdef as security_definer,
  pg_catalog.pg_get_functiondef(p.oid) as definition,
  coalesce((
    select jsonb_agg(jsonb_build_object(
      'grantee',case when acl.grantee=0 then 'PUBLIC'
        else pg_catalog.pg_get_userbyid(acl.grantee) end,
      'privilege',acl.privilege_type,
      'grantable',acl.is_grantable
    ) order by acl.grantee,acl.privilege_type)
    from pg_catalog.aclexplode(
      coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl
    where acl.privilege_type='EXECUTE'
  ),'[]'::jsonb) as execute_grants
from relevant_functions p
order by p.proname,p.oid::regprocedure::text;

-- 2. Exact columns, nullability, defaults and generated expressions.
select
  table_name,
  ordinal_position,
  column_name,
  data_type,
  is_nullable,
  column_default,
  is_generated,
  generation_expression
from information_schema.columns
where table_schema='public'
  and table_name=any(array[
    'property_billing_settings',
    'tenant_billing_agreements',
    'tenant_billing_events',
    'tenant_mutation_requests',
    'tenant_payment_allocations',
    'tenant_payment_corrections',
    'tenant_rent_credit_events',
    'tenant_rent_invoices',
    'tenant_rent_payments',
    'tenant_stay_conversion_requests',
    'tenant_stays'
  ])
order by table_name,ordinal_position;

-- 3. Exact constraints, indexes and triggers affecting the financial ledger.
select
  'constraint' as object_kind,
  c.conrelid::regclass::text as relation,
  c.conname as object_name,
  pg_catalog.pg_get_constraintdef(c.oid,true) as definition
from pg_catalog.pg_constraint c
where c.conrelid=any(array[
  'public.property_billing_settings'::regclass,
  'public.tenant_billing_agreements'::regclass,
  'public.tenant_payment_allocations'::regclass,
  'public.tenant_payment_corrections'::regclass,
  'public.tenant_rent_invoices'::regclass,
  'public.tenant_rent_payments'::regclass,
  'public.tenant_stay_conversion_requests'::regclass,
  'public.tenant_stays'::regclass
])
or c.conrelid=to_regclass('public.tenant_rent_credit_events')
union all
select
  'index',
  i.indrelid::regclass::text,
  ci.relname,
  pg_catalog.pg_get_indexdef(i.indexrelid)
from pg_catalog.pg_index i
join pg_catalog.pg_class ci on ci.oid=i.indexrelid
where i.indrelid=any(array[
  'public.tenant_payment_allocations'::regclass,
  'public.tenant_payment_corrections'::regclass,
  'public.tenant_rent_invoices'::regclass,
  'public.tenant_rent_payments'::regclass,
  'public.tenant_stay_conversion_requests'::regclass
])
or i.indrelid=to_regclass('public.tenant_rent_credit_events')
union all
select
  'trigger',
  t.tgrelid::regclass::text,
  t.tgname,
  pg_catalog.pg_get_triggerdef(t.oid,true)
    || E'\nfunction: '
    || pg_catalog.pg_get_functiondef(t.tgfoid)
from pg_catalog.pg_trigger t
where not t.tgisinternal
  and t.tgrelid=any(array[
    'public.tenant_payment_allocations'::regclass,
    'public.tenant_payment_corrections'::regclass,
    'public.tenant_rent_invoices'::regclass,
    'public.tenant_rent_payments'::regclass,
    'public.tenant_stay_conversion_requests'::regclass,
    'public.tenant_stays'::regclass
  ])
  or (
    not t.tgisinternal
    and t.tgrelid=to_regclass('public.tenant_rent_credit_events')
  )
order by object_kind,relation,object_name;

-- 4. Generated-column dependencies for tenant_stays.discount.
select
  a.attname as generated_column,
  pg_catalog.pg_get_expr(d.adbin,d.adrelid) as generation_expression,
  pg_catalog.pg_describe_object(dep.classid,dep.objid,dep.objsubid)
    as dependent_object,
  dep.deptype as dependency_type
from pg_catalog.pg_attribute a
join pg_catalog.pg_attrdef d
  on d.adrelid=a.attrelid and d.adnum=a.attnum
left join pg_catalog.pg_depend dep
  on dep.refclassid='pg_catalog.pg_class'::regclass
 and dep.refobjid=a.attrelid
 and dep.refobjsubid=a.attnum
 and dep.deptype<>'i'
where a.attrelid='public.tenant_stays'::regclass
  and a.attname='discount'
  and a.attnum>0
  and not a.attisdropped;

-- 5. Conversion request schema and existing allocation/correction invariants.
select
  r.id,
  r.stay_id,
  r.property_id,
  r.source_agreement_id,
  r.source_stay_type,
  r.target_stay_type,
  r.effective_date,
  r.request_version,
  r.status,
  r.tenant_consented_by,
  r.consent_version,
  r.financial_preview,
  r.settlement_details,
  r.proposed_terms_snapshot,
  r.execution_details
from public.tenant_stay_conversion_requests r
order by r.created_at desc,r.id
limit 100;

-- Active invoice totals deliberately exclude allocations backed by reversed
-- payments. Reversed rows are reported separately for reconciliation.
select
  i.id as invoice_id,
  i.stay_id,
  i.property_id,
  i.agreement_id,
  i.invoice_number,
  i.lifecycle_status,
  i.period_start,
  i.period_end,
  i.invoice_amount,
  coalesce(sum(a.amount) filter (
    where p.id is not null and p.reversed_at is null
      and p.property_id=i.property_id and p.stay_id=i.stay_id
  ),0)::numeric(12,2) as active_allocated,
  coalesce(sum(a.amount) filter (
    where p.id is not null and p.reversed_at is not null
  ),0)::numeric(12,2) as reversed_allocated_excluded,
  greatest(0,i.invoice_amount-coalesce(sum(a.amount) filter (
    where p.id is not null and p.reversed_at is null
      and p.property_id=i.property_id and p.stay_id=i.stay_id
  ),0))::numeric(12,2) as active_outstanding
from public.tenant_rent_invoices i
left join public.tenant_payment_allocations a on a.invoice_id=i.id
left join public.tenant_rent_payments p on p.id=a.payment_id
group by i.id
order by i.stay_id,i.period_start,i.id;

-- Payments overallocated against active allocations must be reviewed before
-- enabling any credit carry-forward behavior.
select
  p.id as payment_id,
  p.stay_id,
  p.property_id,
  p.amount as received_amount,
  coalesce(sum(a.amount) filter (where p.reversed_at is null),0)::numeric(12,2)
    as active_allocated,
  p.reversed_at
from public.tenant_rent_payments p
left join public.tenant_payment_allocations a on a.payment_id=p.id
group by p.id
having p.reversed_at is null
  and coalesce(sum(a.amount) filter (where p.reversed_at is null),0)>p.amount
order by p.stay_id,p.id;

-- Correction-chain and allocation audit rows are returned for source-level
-- reconciliation; inspect against the actual affected stays before install.
select
  c.id as correction_id,
  c.property_id,
  c.stay_id,
  c.logical_payment_id,
  c.previous_payment_id,
  c.replacement_payment_id,
  c.previous_allocations,
  c.updated_allocations,
  c.edited_at
from public.tenant_payment_corrections c
order by c.edited_at desc,c.id
limit 100;

-- Cross-stay/property allocation references are not valid financial scope.
select
  a.id as allocation_id,
  a.payment_id,
  p.stay_id as payment_stay_id,
  p.property_id as payment_property_id,
  a.invoice_id,
  i.stay_id as invoice_stay_id,
  i.property_id as invoice_property_id,
  a.amount
from public.tenant_payment_allocations a
join public.tenant_rent_payments p on p.id=a.payment_id
join public.tenant_rent_invoices i on i.id=a.invoice_id
where p.stay_id is distinct from i.stay_id
   or p.property_id is distinct from i.property_id
order by p.stay_id,p.id,a.id;
