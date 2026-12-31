begin;

-- Exact constraint correction:
-- tenant-specific agreed rent may exceed the configured bed price.
do $$
declare
  v_constraint_def text;
  v_normalized text;
begin
  select pg_catalog.pg_get_constraintdef(c.oid)
    into v_constraint_def
  from pg_catalog.pg_constraint c
  where c.conrelid='public.tenant_stays'::regclass
    and c.conname='tenant_stays_check'
    and c.contype='c';
  if found then
    v_normalized:=replace(
      regexp_replace(lower(v_constraint_def),'[[:space:]()]','','g'),
      '::numeric','');
    if v_normalized not in (
      'checkagreed_rent>=0andagreed_rent<=base_rent',
      'checkagreed_rent<=base_rentandagreed_rent>=0') then
      raise exception 'tenant_stays_check has an unexpected definition: %',
        v_constraint_def;
    end if;
    alter table public.tenant_stays drop constraint tenant_stays_check;
  end if;

  if exists (
    select 1
    from pg_catalog.pg_constraint c
    where c.conrelid='public.tenant_stays'::regclass
      and c.contype='c'
      and replace(
        regexp_replace(lower(pg_catalog.pg_get_constraintdef(c.oid)),
          '[[:space:]()]','','g'),
        '::numeric','') like '%agreed_rent<=base_rent%'
  ) then
    raise exception 'An unrecognized tenant_stays agreed-rent upper-bound constraint remains';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_constraint c
    where c.conrelid='public.tenant_stays'::regclass
      and c.contype='c'
      and replace(
        regexp_replace(lower(pg_catalog.pg_get_constraintdef(c.oid)),
          '[[:space:]()]','','g'),
        '::numeric','') like '%agreed_rent>=0%'
  ) then
    alter table public.tenant_stays
      add constraint tenant_stays_agreed_rent_nonnegative
      check (agreed_rent >= 0);
  end if;

  select pg_catalog.pg_get_constraintdef(c.oid)
    into v_constraint_def
  from pg_catalog.pg_constraint c
  where c.conrelid='public.tenant_stay_conversion_requests'::regclass
    and c.contype='c'
    and c.conname='tenant_stay_conversion_requests_check2';
  if found then
    v_normalized:=replace(
      regexp_replace(lower(v_constraint_def),'[[:space:]()]','','g'),
      '::numeric','');
    if v_normalized<>'checknew_agreed_rent<=new_base_rent' then
      raise exception 'tenant_stay_conversion_requests_check2 has an unexpected definition: %',
        v_constraint_def;
    end if;
    alter table public.tenant_stay_conversion_requests
      drop constraint tenant_stay_conversion_requests_check2;
  end if;

  if exists (
    select 1
    from pg_catalog.pg_constraint c
    where c.conrelid='public.tenant_stay_conversion_requests'::regclass
      and c.contype='c'
      and replace(
        regexp_replace(lower(pg_catalog.pg_get_constraintdef(c.oid)),
          '[[:space:]()]','','g'),
        '::numeric','') like '%new_agreed_rent<=new_base_rent%'
  ) then
    raise exception 'An unrecognized conversion agreed-rent upper-bound constraint remains';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_constraint c
    where c.conrelid='public.tenant_stay_conversion_requests'::regclass
      and c.contype='c'
      and replace(
        regexp_replace(lower(pg_catalog.pg_get_constraintdef(c.oid)),
          '[[:space:]()]','','g'),
        '::numeric','') like '%new_agreed_rent>=0%'
  ) then
    alter table public.tenant_stay_conversion_requests
      add constraint tenant_stay_conversion_agreed_rent_nonnegative
      check (new_agreed_rent >= 0);
  end if;
end
$$;

-- Preserve the discount expression, but make it nonnegative. Additional rent
-- is derived from agreed_rent and base_rent in RPC snapshots.
do $$
declare
  v_discount_attnum smallint;
  v_generated char;
  v_expression text;
  v_dependencies text;
begin
  select a.attnum,a.attgenerated,pg_catalog.pg_get_expr(d.adbin,d.adrelid)
    into v_discount_attnum,v_generated,v_expression
  from pg_catalog.pg_attribute a
  left join pg_catalog.pg_attrdef d
    on d.adrelid=a.attrelid and d.adnum=a.attnum
  where a.attrelid='public.tenant_stays'::regclass
    and a.attname='discount'
    and a.attnum>0
    and not a.attisdropped;

  if v_discount_attnum is not null then
    if v_generated<>'s'
      or v_expression is null
      or regexp_replace(lower(v_expression),'[[:space:]()]','','g')
        not in ('base_rent-agreed_rent','(base_rent-agreed_rent)') then
      raise exception 'tenant_stays.discount has an unexpected generated expression; review before replacing it';
    end if;

    select string_agg(dependency_name,', ' order by dependency_name)
      into v_dependencies
    from (
      select distinct coalesce(
        dependent_relation.oid::regclass::text,
        dependent_constraint.conname,
        dependent_rewrite.rulename,
        dependent_procedure.oid::regprocedure::text,
        dependent_trigger.tgrelid::regclass::text||'.'||dependent_trigger.tgname,
        dependent_policy.polrelid::regclass::text||'.'||dependent_policy.polname,
        dependent_default.adrelid::regclass::text||'.'||dependent_attribute.attname) AS dependency_name
      from pg_catalog.pg_depend dependency
      left join pg_catalog.pg_class dependent_relation
        on dependency.classid='pg_catalog.pg_class'::regclass
        and dependent_relation.oid=dependency.objid
      left join pg_catalog.pg_constraint dependent_constraint
        on dependency.classid='pg_catalog.pg_constraint'::regclass
        and dependent_constraint.oid=dependency.objid
      left join pg_catalog.pg_rewrite dependent_rewrite
        on dependency.classid='pg_catalog.pg_rewrite'::regclass
        and dependent_rewrite.oid=dependency.objid
      left join pg_catalog.pg_proc dependent_procedure
        on dependency.classid='pg_catalog.pg_proc'::regclass
        and dependent_procedure.oid=dependency.objid
      left join pg_catalog.pg_trigger dependent_trigger
        on dependency.classid='pg_catalog.pg_trigger'::regclass
        and dependent_trigger.oid=dependency.objid
      left join pg_catalog.pg_policy dependent_policy
        on dependency.classid='pg_catalog.pg_policy'::regclass
        and dependent_policy.oid=dependency.objid
      left join pg_catalog.pg_attrdef dependent_default
        on dependency.classid='pg_catalog.pg_attrdef'::regclass
        and dependent_default.oid=dependency.objid
      left join pg_catalog.pg_attribute dependent_attribute
        on dependent_attribute.attrelid=dependent_default.adrelid
        and dependent_attribute.attnum=dependent_default.adnum
      where dependency.refclassid='pg_catalog.pg_class'::regclass
        and dependency.refobjid='public.tenant_stays'::regclass
        and dependency.refobjsubid=v_discount_attnum
        and dependency.deptype<>'i'
        and dependency.classid in (
          'pg_catalog.pg_class'::regclass,
          'pg_catalog.pg_constraint'::regclass,
          'pg_catalog.pg_rewrite'::regclass,
          'pg_catalog.pg_proc'::regclass,
          'pg_catalog.pg_trigger'::regclass,
          'pg_catalog.pg_policy'::regclass,
          'pg_catalog.pg_attrdef'::regclass)
    ) dependencies;
    if v_dependencies is not null then
      raise exception 'tenant_stays.discount has dependent objects (%); review and migrate them before replacing the generated column',
        v_dependencies;
    end if;
  end if;
end
$$;
alter table public.tenant_stays drop column if exists discount;
alter table public.tenant_stays
  add column discount numeric(12,2)
    generated always as (greatest(base_rent-agreed_rent,0::numeric)) stored;

create table if not exists public.tenant_rent_credit_events (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id),
  stay_id uuid not null,
  agreement_id uuid not null references public.tenant_billing_agreements(id),
  payment_id uuid not null references public.tenant_rent_payments(id),
  modification_reference text not null,
  effective_date date not null,
  event_type text not null check(event_type in ('RELEASED','APPLIED','CANCELLED')),
  amount numeric(12,2) not null check(amount>0),
  source_invoice_id uuid references public.tenant_rent_invoices(id),
  destination_invoice_id uuid references public.tenant_rent_invoices(id),
  source_credit_event_id uuid references public.tenant_rent_credit_events(id),
  actor_id uuid not null references public.profiles(id),
  idempotency_key text not null
    check(char_length(btrim(idempotency_key)) between 8 and 180),
  created_at timestamptz not null default now(),
  foreign key(stay_id) references public.tenant_stays(id),
  check(
    (event_type='RELEASED' and source_invoice_id is not null
      and destination_invoice_id is null)
    or (event_type='APPLIED' and source_invoice_id is null
      and destination_invoice_id is not null and source_credit_event_id is not null)
    or (event_type='CANCELLED' and source_invoice_id is null
      and destination_invoice_id is null and source_credit_event_id is not null)
  ),
  unique(property_id,stay_id,idempotency_key)
);
create index if not exists tenant_rent_credit_events_release_idx
  on public.tenant_rent_credit_events(
    property_id,stay_id,agreement_id,modification_reference,payment_id,created_at,id)
  where event_type='RELEASED';
create index if not exists tenant_rent_credit_events_source_idx
  on public.tenant_rent_credit_events(source_credit_event_id,created_at,id)
  where source_credit_event_id is not null;
create index if not exists tenant_rent_credit_events_payment_idx
  on public.tenant_rent_credit_events(property_id,stay_id,payment_id,created_at,id);

alter table public.tenant_rent_credit_events enable row level security;
revoke all on public.tenant_rent_credit_events from public,anon,authenticated;

create or replace function public._rent_credit_event_immutable_v1()
returns trigger
language plpgsql
set search_path=''
as $$
begin
  raise exception 'Rental credit events are append-only';
end
$$;
revoke all on function public._rent_credit_event_immutable_v1()
  from public,anon,authenticated;
create trigger tenant_rent_credit_events_immutable
  before update or delete on public.tenant_rent_credit_events
  for each row execute function public._rent_credit_event_immutable_v1();

create or replace function public._rent_credit_event_validate_v1()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
declare
  v_payment public.tenant_rent_payments%rowtype;
  v_invoice public.tenant_rent_invoices%rowtype;
  v_agreement public.tenant_billing_agreements%rowtype;
  v_source public.tenant_rent_credit_events%rowtype;
  v_consumed numeric(12,2);
begin
  select * into v_payment
  from public.tenant_rent_payments payment
  where payment.id=new.payment_id
  for key share;
  if not found or v_payment.property_id is distinct from new.property_id
    or v_payment.stay_id is distinct from new.stay_id then
    raise exception 'Credit event payment does not belong to its property and stay';
  end if;
  select * into v_agreement
  from public.tenant_billing_agreements agreement
  where agreement.id=new.agreement_id;
  if not found or v_agreement.property_id is distinct from new.property_id
    or v_agreement.stay_id is distinct from new.stay_id then
    raise exception 'Credit event agreement does not belong to its property and stay';
  end if;
  if new.source_invoice_id is not null then
    select * into v_invoice
    from public.tenant_rent_invoices invoice
    where invoice.id=new.source_invoice_id;
    if not found or v_invoice.property_id is distinct from new.property_id
      or v_invoice.stay_id is distinct from new.stay_id
      or v_invoice.agreement_id is distinct from new.agreement_id then
      raise exception 'Credit source invoice does not belong to its property, stay and agreement';
    end if;
  end if;
  if new.destination_invoice_id is not null then
    select * into v_invoice
    from public.tenant_rent_invoices invoice
    where invoice.id=new.destination_invoice_id;
    if not found or v_invoice.property_id is distinct from new.property_id
      or v_invoice.stay_id is distinct from new.stay_id
      or v_invoice.agreement_id is distinct from new.agreement_id then
      raise exception 'Credit destination invoice does not belong to its property, stay and agreement';
    end if;
  end if;
  if new.source_credit_event_id is not null then
    select * into v_source
    from public.tenant_rent_credit_events source
    where source.id=new.source_credit_event_id
    for update;
    if not found or v_source.event_type is distinct from 'RELEASED'
      or v_source.property_id is distinct from new.property_id
      or v_source.stay_id is distinct from new.stay_id
      or v_source.agreement_id is distinct from new.agreement_id
      or v_source.modification_reference is distinct from new.modification_reference then
      raise exception 'Credit event source must be a release in the same rental scope';
    end if;
    if new.event_type in ('APPLIED','CANCELLED')
      and v_source.payment_id is distinct from new.payment_id then
      raise exception 'Applied or cancelled credit must preserve its source payment';
    end if;
    if new.event_type in ('APPLIED','CANCELLED') then
      select coalesce(sum(consumed.amount),0)::numeric(12,2)
      into v_consumed
      from public.tenant_rent_credit_events consumed
      where consumed.source_credit_event_id=v_source.id
        and consumed.event_type in ('APPLIED','CANCELLED');
      if v_consumed+new.amount>v_source.amount then
        raise exception 'Consumed credit exceeds its originating release';
      end if;
    end if;
    if new.event_type='RELEASED' and not exists(
      select 1
      from public.tenant_payment_corrections correction
      where correction.property_id=new.property_id
        and correction.stay_id=new.stay_id
        and correction.previous_payment_id=v_source.payment_id
        and correction.replacement_payment_id=new.payment_id
    ) then
      raise exception 'Transferred credit must follow the recorded payment correction chain';
    end if;
  elsif new.event_type in ('APPLIED','CANCELLED') then
    raise exception 'Applied or cancelled credit must reference its originating release';
  end if;
  return new;
end
$$;
revoke all on function public._rent_credit_event_validate_v1()
  from public,anon,authenticated;
create trigger tenant_rent_credit_events_validate
  before insert on public.tenant_rent_credit_events
  for each row execute function public._rent_credit_event_validate_v1();

create or replace function public._rent_discount_additional_v1(
  p_base_rent numeric,
  p_agreed_rent numeric
) returns jsonb
language sql immutable set search_path=''
as $$
  select jsonb_build_object(
    'discount',round(greatest(coalesce(p_base_rent,0)-coalesce(p_agreed_rent,0),0),2),
    'additionalRent',round(greatest(coalesce(p_agreed_rent,0)-coalesce(p_base_rent,0),0),2)
  )
$$;
revoke all on function public._rent_discount_additional_v1(numeric,numeric)
  from public,anon,authenticated;

create or replace function public._rent_daily_invoice_calculation_v1(
  p_invoice_id uuid,
  p_effective_date date,
  p_new_daily_rate numeric default null
) returns jsonb
language plpgsql
stable
security definer
set search_path=pg_catalog,public
as $$
declare
  v_invoice public.tenant_rent_invoices%rowtype;
  v_segments jsonb;
  v_segment jsonb;
  v_updated_segments jsonb:='[]'::jsonb;
  v_original_total numeric(12,2):=0;
  v_completed_total numeric(12,2):=0;
  v_new_total numeric(12,2):=0;
  v_cursor date;
  v_start date;
  v_end date;
  v_rate numeric(12,2);
begin
  if p_invoice_id is null or p_effective_date is null
    or (p_new_daily_rate is not null and (
      p_new_daily_rate::text in ('NaN','Infinity','-Infinity')
      or p_new_daily_rate<0
      or p_new_daily_rate<>round(p_new_daily_rate,2))) then
    raise exception 'Invalid daily invoice calculation input';
  end if;
  select * into v_invoice
  from public.tenant_rent_invoices invoice
  where invoice.id=p_invoice_id;
  if not found or v_invoice.billing_model<>'DAILY'
    or v_invoice.period_end<=v_invoice.period_start
    or p_effective_date<v_invoice.period_start
    or p_effective_date>v_invoice.period_end then
    raise exception 'Daily invoice calculation period is invalid';
  end if;
  v_segments:=v_invoice.calculation_snapshot->'rateSegments';
  if v_segments is null then
    v_segments:=jsonb_build_array(jsonb_build_object(
      'startDate',v_invoice.period_start,
      'endDate',v_invoice.period_end,
      'dailyRate',v_invoice.agreed_rent));
  else
    if jsonb_typeof(v_segments) is distinct from 'array' then
      raise exception 'Daily invoice rate history is invalid';
    end if;
    if jsonb_array_length(v_segments)=0 then
      raise exception 'Daily invoice rate history is invalid';
    end if;
  end if;

  v_cursor:=v_invoice.period_start;
  for v_segment in select value from jsonb_array_elements(v_segments)
  loop
    if jsonb_typeof(v_segment) is distinct from 'object'
      or nullif(v_segment->>'startDate','') is null
      or nullif(v_segment->>'endDate','') is null
      or nullif(v_segment->>'dailyRate','') is null then
      raise exception 'Daily invoice rate history contains null or missing values';
    end if;
    v_start:=(v_segment->>'startDate')::date;
    v_end:=(v_segment->>'endDate')::date;
    v_rate:=(v_segment->>'dailyRate')::numeric;
    if v_start is null or v_end is null or v_rate is null
      or v_start is distinct from v_cursor
      or v_end<=v_start
      or v_start<v_invoice.period_start
      or v_end>v_invoice.period_end
      or v_rate<0
      or v_rate::text in ('NaN','Infinity','-Infinity') then
      raise exception 'Daily invoice rate history is invalid or noncontiguous';
    end if;
    v_original_total:=v_original_total+(v_end-v_start)*v_rate;
    if v_start<p_effective_date then
      v_updated_segments:=v_updated_segments||jsonb_build_array(jsonb_build_object(
        'startDate',v_start,
        'endDate',least(v_end,p_effective_date),
        'dailyRate',v_rate));
      v_completed_total:=v_completed_total+
        (least(v_end,p_effective_date)-v_start)*v_rate;
    end if;
    v_cursor:=v_end;
  end loop;
  if v_cursor is distinct from v_invoice.period_end then
    raise exception 'Daily invoice rate history does not cover the complete period';
  end if;
  if round(v_original_total,2) is distinct from round(v_invoice.invoice_amount,2) then
    raise exception 'Daily invoice rate history does not match the recorded invoice amount';
  end if;
  v_completed_total:=round(v_completed_total,2);
  if p_new_daily_rate is not null and p_effective_date<v_invoice.period_end then
    v_updated_segments:=v_updated_segments||jsonb_build_array(jsonb_build_object(
      'startDate',p_effective_date,
      'endDate',v_invoice.period_end,
      'dailyRate',round(p_new_daily_rate,2)));
    v_new_total:=round(v_completed_total
      +(v_invoice.period_end-p_effective_date)*round(p_new_daily_rate,2),2);
  else
    v_new_total:=v_completed_total;
  end if;
  return jsonb_build_object(
    'originalAmount',round(v_original_total,2),
    'completedCharges',v_completed_total,
    'remainingOriginalCharges',round(v_original_total-v_completed_total,2),
    'revisedAmount',v_new_total,
    'rateSegments',v_updated_segments);
end
$$;
revoke all on function public._rent_daily_invoice_calculation_v1(uuid,date,numeric)
  from public,anon,authenticated;

-- Internal only. No EXECUTE grant is issued to public, anon or authenticated.
create or replace function public._rent_release_invoice_excess_allocations_v1(
  p_invoice_id uuid,
  p_revised_amount numeric,
  p_modification_reference text,
  p_reason text,
  p_actor_id uuid,
  p_consenting_tenant_id uuid,
  p_execution_context text,
  p_effective_date date
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $$
declare
  v_invoice public.tenant_rent_invoices%rowtype;
  v_allocated numeric(12,2);
  v_excess numeric(12,2);
  v_released numeric(12,2):=0;
  v_total_released numeric(12,2):=0;
  v_row record;
  v_previous numeric(12,2);
  v_new numeric(12,2);
  v_payment_received numeric(12,2);
  v_payment_snapshot jsonb;
  v_payment_allocated numeric(12,2);
begin
  if p_invoice_id is null
    or p_revised_amount is null
    or p_revised_amount::text in ('NaN','Infinity','-Infinity')
    or p_revised_amount<0
    or p_revised_amount<>round(p_revised_amount,2)
    or nullif(btrim(coalesce(p_modification_reference,'')),'') is null
    or char_length(btrim(coalesce(p_reason,''))) not between 3 and 2000
    or p_actor_id is null
    or p_effective_date is null
    or p_execution_context is null
    or p_execution_context not in ('OWNER','SYSTEM')
    or (p_execution_context='SYSTEM' and p_consenting_tenant_id is null)
    or (p_execution_context='OWNER' and p_consenting_tenant_id is not null) then
    raise exception 'Invalid rental allocation adjustment';
  end if;

  select * into v_invoice
  from public.tenant_rent_invoices
  where id=p_invoice_id
  for update;

  if not found then
    raise exception 'Invoice unavailable';
  end if;

  if public._rent_owner_authorized_actor(v_invoice.property_id,p_actor_id)
    is distinct from true then
    raise exception 'Validated rental modification owner required' using errcode='42501';
  end if;

  select coalesce(sum(event.amount),0)::numeric(12,2) into v_released
  from public.tenant_rent_credit_events event
  where stay_id=v_invoice.stay_id
    and event.property_id=v_invoice.property_id
    and event.agreement_id=v_invoice.agreement_id
    and event.modification_reference=p_modification_reference
    and event.source_invoice_id=p_invoice_id
    and event.event_type='RELEASED';
  if v_released>0 then
    select coalesce(sum(a.amount),0)::numeric(12,2) into v_allocated
    from public.tenant_payment_allocations a
    join public.tenant_rent_payments p on p.id=a.payment_id
    where a.invoice_id=p_invoice_id
      and p.reversed_at is null;
    return jsonb_build_object(
      'released',v_released,
      'activeAllocated',v_allocated,
      'remainingCredit',v_released
    );
  end if;

  select coalesce(sum(a.amount),0)::numeric(12,2) into v_allocated
  from public.tenant_payment_allocations a
  join public.tenant_rent_payments p on p.id=a.payment_id
  where a.invoice_id=p_invoice_id
    and p.reversed_at is null;

  v_excess:=greatest(0,v_allocated-round(p_revised_amount,2));
  if v_excess=0 then
    return jsonb_build_object(
      'released',0,
      'activeAllocated',v_allocated,
      'remainingCredit',0
    );
  end if;

  for v_row in
    select a.id,a.payment_id,a.amount,a.created_at
    from public.tenant_payment_allocations a
    join public.tenant_rent_payments p on p.id=a.payment_id
    where a.invoice_id=p_invoice_id
      and p.reversed_at is null
    order by a.created_at,a.id
    for update of a
  loop
    exit when v_excess<=0;

    v_previous:=v_row.amount;
    v_released:=least(v_previous,v_excess);
    v_new:=v_previous-v_released;

    select p.amount,to_jsonb(p) into v_payment_received,v_payment_snapshot
    from public.tenant_rent_payments p
    where p.id=v_row.payment_id
      and p.reversed_at is null
    for update;
    if not found then
      raise exception 'Payment allocation references a reversed or missing payment';
    end if;

    select coalesce(sum(a.amount),0)::numeric(12,2) into v_payment_allocated
    from public.tenant_payment_allocations a
    join public.tenant_rent_payments p on p.id=a.payment_id
    where a.payment_id=v_row.payment_id
      and p.reversed_at is null;

    if v_payment_allocated>v_payment_received then
      raise exception 'Payment % is overallocated before rental modification',
        v_row.payment_id;
    end if;

    if v_new>0 then
      update public.tenant_payment_allocations
      set amount=v_new
      where id=v_row.id;
    else
      delete from public.tenant_payment_allocations
      where id=v_row.id;
    end if;

    insert into public.tenant_rent_credit_events(
      property_id,stay_id,agreement_id,payment_id,modification_reference,
      effective_date,event_type,amount,source_invoice_id,actor_id,idempotency_key
    )
    values(
      v_invoice.property_id,v_invoice.stay_id,v_invoice.agreement_id,
      v_row.payment_id,p_modification_reference,p_effective_date,
      'RELEASED',v_released,
      p_invoice_id,p_actor_id,
      'release:'||p_modification_reference||':'||v_row.id::text
    );

    insert into public.tenant_billing_events(
      property_id,stay_id,agreement_id,invoice_id,actor_id,event,detail
    )
    values(
      v_invoice.property_id,v_invoice.stay_id,v_invoice.agreement_id,
      p_invoice_id,p_actor_id,'RENT_MODIFICATION_ALLOCATION_RELEASED',
      jsonb_build_object(
        'modificationReference',p_modification_reference,
        'reason',btrim(p_reason),
        'paymentId',v_row.payment_id,
        'sourceInvoiceId',p_invoice_id,
        'sourceAllocationId',v_row.id,
        'previousAllocationAmount',v_previous,
        'releasedAmount',v_released,
        'newAllocationAmount',v_new,
        'allocationCreatedAt',v_row.created_at,
        'paymentAmount',v_payment_received,
        'paymentSnapshot',v_payment_snapshot,
        'paymentCorrections',coalesce((
          select jsonb_agg(to_jsonb(c) order by c.edited_at,c.id)
          from public.tenant_payment_corrections c
          where c.stay_id=v_invoice.stay_id
            and c.property_id=v_invoice.property_id
            and (c.previous_payment_id=v_row.payment_id
              or c.replacement_payment_id=v_row.payment_id)
        ),'[]'::jsonb)));

    v_excess:=v_excess-v_released;
    v_total_released:=v_total_released+v_released;
  end loop;

  return jsonb_build_object(
    'released',v_total_released,
    'activeAllocated',greatest(0,round(p_revised_amount,2)),
    'remainingCredit',v_total_released
  );
end
$$;
revoke all on function public._rent_release_invoice_excess_allocations_v1(
  uuid,numeric,text,text,uuid,uuid,text,date) from public,anon,authenticated;

create or replace function public._rent_rental_modification_fingerprint_v1(
  p_stay_id uuid,
  p_effective_date date
) returns text
language sql
stable
security definer
set search_path=pg_catalog,public
as $$
  select md5(jsonb_build_object(
    'effectiveDate',p_effective_date,
    'stay',to_jsonb(s),
    'agreement',to_jsonb(a),
    'invoices',coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'invoice',to_jsonb(i),
          'allocations',coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'allocation',to_jsonb(pa),
                'payment',to_jsonb(rp))
              order by pa.id)
            from public.tenant_payment_allocations pa
            join public.tenant_rent_payments rp on rp.id=pa.payment_id
            where pa.invoice_id=i.id
          ),'[]'::jsonb))
        order by i.period_start,i.id)
      from public.tenant_rent_invoices i
      where i.stay_id=s.id and i.lifecycle_status='ISSUED'
    ),'[]'::jsonb),
    'paymentCorrections',coalesce((
      select jsonb_agg(to_jsonb(pc) order by pc.edited_at,pc.id)
      from public.tenant_payment_corrections pc
      where pc.stay_id=s.id
    ),'[]'::jsonb),
    'creditEvents',coalesce((
      select jsonb_agg(to_jsonb(credit) order by credit.created_at,credit.id)
      from public.tenant_rent_credit_events credit
      where credit.stay_id=s.id
        and credit.property_id=s.property_id
    ),'[]'::jsonb)
  )::text)
  from public.tenant_stays s
  left join public.tenant_billing_agreements a
    on a.stay_id=s.id and a.property_id=s.property_id and a.status='ACTIVE'
  where s.id=p_stay_id and s.status='ACTIVE'
$$;
revoke all on function public._rent_rental_modification_fingerprint_v1(uuid,date)
  from public,anon,authenticated;

-- Internal only: applies credit already released by a rental modification.
-- It never uses arbitrary total stay credit.
create or replace function public._rent_credit_remaining_v1(p_release_event_id uuid)
returns numeric(12,2)
language sql
stable
security definer
set search_path=pg_catalog,public
as $$
  select greatest(0,release.amount-coalesce(sum(consumed.amount),0))::numeric(12,2)
  from public.tenant_rent_credit_events release
  left join public.tenant_rent_credit_events consumed
    on consumed.source_credit_event_id=release.id
   and consumed.event_type in ('APPLIED','CANCELLED')
   and consumed.property_id=release.property_id
   and consumed.stay_id=release.stay_id
   and consumed.agreement_id=release.agreement_id
   and consumed.modification_reference=release.modification_reference
  where release.id=p_release_event_id
    and release.event_type='RELEASED'
  group by release.id,release.amount
$$;
revoke all on function public._rent_credit_remaining_v1(uuid)
  from public,anon,authenticated;

create or replace function public._rent_apply_rental_modification_credit_v1(
  p_stay_id uuid,
  p_destination_invoice_id uuid,
  p_modification_reference text,
  p_actor_id uuid,
  p_allow_initial_conversion_invoice boolean
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $$
declare
  v_stay public.tenant_stays%rowtype;
  v_agreement public.tenant_billing_agreements%rowtype;
  v_invoice public.tenant_rent_invoices%rowtype;
  v_release public.tenant_rent_credit_events%rowtype;
  v_payment public.tenant_rent_payments%rowtype;
  v_consenting_tenant_id uuid;
  v_remaining numeric(12,2);
  v_payment_allocated numeric(12,2);
  v_invoice_allocated numeric(12,2);
  v_available numeric(12,2);
  v_outstanding numeric(12,2);
  v_apply numeric(12,2);
  v_applied numeric(12,2):=0;
  v_remaining_total numeric(12,2):=0;
  v_request_id uuid;
begin
  if p_stay_id is null or p_destination_invoice_id is null
    or nullif(btrim(coalesce(p_modification_reference,'')),'') is null
    or p_actor_id is null
    or p_allow_initial_conversion_invoice is null then
    raise exception 'Invalid rental modification credit application';
  end if;

  select * into v_stay
  from public.tenant_stays stay
  where stay.id=p_stay_id and stay.status='ACTIVE'
  for update;
  if not found then
    raise exception 'Active tenant stay not found';
  end if;
  select * into v_invoice
  from public.tenant_rent_invoices invoice
  where invoice.id=p_destination_invoice_id
    and invoice.stay_id=v_stay.id
    and invoice.property_id=v_stay.property_id
    and invoice.lifecycle_status='ISSUED';
  if not found then
    raise exception 'Destination invoice unavailable';
  end if;
  select * into v_agreement
  from public.tenant_billing_agreements agreement
  where agreement.id=v_invoice.agreement_id
    and agreement.stay_id=v_stay.id
    and agreement.property_id=v_stay.property_id
    and agreement.status='ACTIVE'
  for update;
  if not found then
    raise exception 'Destination invoice agreement is not active';
  end if;
  select * into v_invoice
  from public.tenant_rent_invoices invoice
  where invoice.id=p_destination_invoice_id
    and invoice.stay_id=v_stay.id
    and invoice.property_id=v_stay.property_id
    and invoice.agreement_id=v_agreement.id
    and invoice.lifecycle_status='ISSUED'
  for update;
  if not found then
    raise exception 'Destination invoice changed while locking its agreement';
  end if;
  if public._rent_owner_authorized_actor(v_stay.property_id,p_actor_id)
    is distinct from true then
    raise exception 'Validated rental modification owner required'
      using errcode='42501';
  end if;

  if p_modification_reference like 'stay-conversion:%' then
    begin
      v_request_id:=substring(p_modification_reference from 17)::uuid;
    exception when invalid_text_representation then
      raise exception 'Conversion credit reference is invalid';
    end;
    select request.tenant_user_id into v_consenting_tenant_id
    from public.tenant_stay_conversion_requests request
    where request.id=v_request_id
      and request.property_id=v_stay.property_id
      and request.stay_id=v_stay.id
      and request.source_agreement_id=v_agreement.id
      and request.status in ('ACCEPTED','EXECUTED')
      and request.tenant_consented_by=request.tenant_user_id
      and request.consent_version=request.request_version;
    if not found then
      raise exception 'Tenant consent for this conversion credit could not be verified';
    end if;
  end if;

  select greatest(0,v_invoice.invoice_amount-coalesce(sum(allocation.amount)
      filter(where payment.reversed_at is null),0))::numeric(12,2)
  into v_outstanding
  from public.tenant_payment_allocations allocation
  join public.tenant_rent_payments payment on payment.id=allocation.payment_id
  where allocation.invoice_id=v_invoice.id;

  for v_release in
    select release.*
    from public.tenant_rent_credit_events release
    where release.property_id=v_stay.property_id
      and release.stay_id=v_stay.id
      and release.agreement_id=v_agreement.id
      and release.modification_reference=p_modification_reference
      and release.event_type='RELEASED'
      and release.effective_date<=v_invoice.period_start
      and release.source_invoice_id<>v_invoice.id
      and not exists (
        select 1
        from public.tenant_rent_credit_events applied
        where applied.source_credit_event_id=release.id
          and applied.event_type='APPLIED'
          and applied.destination_invoice_id=v_invoice.id
      )
    order by release.created_at,release.id
  loop
    if p_allow_initial_conversion_invoice then
      if p_modification_reference not like 'stay-conversion:%'
        or v_invoice.period_start is distinct from v_release.effective_date
        or v_invoice.calculation_snapshot->>'conversionRequestId'
          is distinct from v_request_id::text then
        raise exception 'Only the approved conversion invoice may use initial conversion credit';
      end if;
    elsif v_invoice.created_at<=v_release.created_at then
      continue;
    end if;

    select * into v_payment
    from public.tenant_rent_payments payment
    where payment.id=v_release.payment_id
      and payment.stay_id=v_stay.id
      and payment.property_id=v_stay.property_id
    for update;
    if not found or v_payment.reversed_at is not null then
      continue;
    end if;
    select * into v_release
    from public.tenant_rent_credit_events release
    where release.id=v_release.id
      and release.event_type='RELEASED'
    for update;
    if not found then
      continue;
    end if;
    v_remaining:=public._rent_credit_remaining_v1(v_release.id);
    if v_remaining<=0 then
      continue;
    end if;
    select coalesce(sum(allocation.amount),0)::numeric(12,2)
    into v_payment_allocated
    from public.tenant_payment_allocations allocation
    where allocation.payment_id=v_payment.id;
    if v_payment_allocated>v_payment.amount then
      raise exception 'Payment % is overallocated',v_payment.id;
    end if;
    v_available:=greatest(0,v_payment.amount-v_payment_allocated);
    v_apply:=least(v_remaining,v_available,v_outstanding);
    if v_apply<=0 then
      continue;
    end if;

    select coalesce(sum(allocation.amount),0)::numeric(12,2)
    into v_invoice_allocated
    from public.tenant_payment_allocations allocation
    where allocation.payment_id=v_payment.id
      and allocation.invoice_id=v_invoice.id;
    insert into public.tenant_payment_allocations(payment_id,invoice_id,amount)
    values(v_payment.id,v_invoice.id,v_apply)
    on conflict(payment_id,invoice_id) do update
      set amount=public.tenant_payment_allocations.amount+excluded.amount;

    insert into public.tenant_rent_credit_events(
      property_id,stay_id,agreement_id,payment_id,modification_reference,
      effective_date,event_type,amount,destination_invoice_id,
      source_credit_event_id,actor_id,idempotency_key
    )
    values(
      v_stay.property_id,v_stay.id,v_agreement.id,v_payment.id,
      v_release.modification_reference,v_release.effective_date,'APPLIED',
      v_apply,v_invoice.id,v_release.id,p_actor_id,
      'apply:'||v_release.id::text||':'||v_invoice.id::text);

    insert into public.tenant_billing_events(
      property_id,stay_id,agreement_id,invoice_id,actor_id,event,detail
    )
    values(
      v_stay.property_id,v_stay.id,v_agreement.id,v_invoice.id,p_actor_id,
      'RENT_MODIFICATION_CREDIT_APPLIED',
      jsonb_build_object(
        'modificationReference',v_release.modification_reference,
        'paymentId',v_payment.id,
        'sourceInvoiceId',v_release.source_invoice_id,
        'destinationInvoiceId',v_invoice.id,
        'sourceCreditEventId',v_release.id,
        'previousDestinationAllocation',v_invoice_allocated,
        'appliedAmount',v_apply,
        'reason','Authorized rental modification credit applied'));
    v_applied:=v_applied+v_apply;
    v_outstanding:=v_outstanding-v_apply;
  end loop;

  select coalesce(sum(public._rent_credit_remaining_v1(release.id)),0)::numeric(12,2)
  into v_remaining_total
  from public.tenant_rent_credit_events release
  where release.property_id=v_stay.property_id
    and release.stay_id=v_stay.id
    and release.agreement_id=v_agreement.id
    and release.modification_reference=p_modification_reference
    and release.event_type='RELEASED';

  return jsonb_build_object(
    'applied',v_applied,
    'remainingCredit',v_remaining_total,
    'invoiceOutstanding',v_outstanding);
end
$$;
revoke all on function public._rent_apply_rental_modification_credit_v1(
  uuid,uuid,text,uuid,boolean) from public,anon,authenticated;
create or replace function public._rent_apply_unified_invoice_revision_v1(
  p_stay_id uuid,
  p_agreement_id uuid,
  p_effective_date date,
  p_agreed_rent numeric,
  p_revision_reason text,
  p_modification_reference text
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $$
declare
  v_stay public.tenant_stays%rowtype;
  v_agreement public.tenant_billing_agreements%rowtype;
  v_invoice public.tenant_rent_invoices%rowtype;
  v_count integer;
  v_allocated numeric(12,2);
  v_new_amount numeric(12,2);
  v_discount numeric(12,2);
  v_additional numeric(12,2);
  v_snapshot jsonb;
  v_release jsonb;
  v_daily_calculation jsonb;
begin
  if p_effective_date is null then
    raise exception 'Effective date is required';
  end if;

  select * into v_stay
  from public.tenant_stays
  where id=p_stay_id and status='ACTIVE'
  for update;
  if not found or public._rent_owner_authorized(v_stay.property_id) is distinct from true then
    raise exception 'Active tenant stay not found or owner access required' using errcode='42501';
  end if;

  if p_effective_date<>timezone('Asia/Kolkata',now())::date
    or p_effective_date<v_stay.joining_date
    or (v_stay.planned_checkout is not null and p_effective_date>=v_stay.planned_checkout) then
    raise exception 'Effective date must be today and within the active stay';
  end if;

  select * into v_agreement
  from public.tenant_billing_agreements
  where id=p_agreement_id
    and stay_id=p_stay_id
    and property_id=v_stay.property_id
    and status='ACTIVE'
  for update;
  if not found then
    return jsonb_build_object('status','NO_ACTIVE_AGREEMENT');
  end if;

  select count(*) into v_count
  from public.tenant_rent_invoices i
  where i.agreement_id=v_agreement.id
    and i.stay_id=p_stay_id
    and i.lifecycle_status='ISSUED'
    and i.period_start<=p_effective_date
    and i.period_end>p_effective_date;
  if v_count=0 then
    return jsonb_build_object('status','NO_ELIGIBLE_INVOICE');
  end if;
  if v_count>1 then
    raise exception 'More than one issued invoice covers the effective date';
  end if;

  select * into v_invoice
  from public.tenant_rent_invoices i
  where i.agreement_id=v_agreement.id
    and i.stay_id=p_stay_id
    and i.lifecycle_status='ISSUED'
    and i.period_start<=p_effective_date
    and i.period_end>p_effective_date
  for update;

  v_discount:=greatest(0,v_stay.base_rent-round(p_agreed_rent,2));
  v_additional:=greatest(0,round(p_agreed_rent,2)-v_stay.base_rent);

  if v_invoice.billing_model='DAILY' then
    v_daily_calculation:=public._rent_daily_invoice_calculation_v1(
      v_invoice.id,p_effective_date,round(p_agreed_rent,2));
    v_new_amount:=(v_daily_calculation->>'revisedAmount')::numeric;
    v_snapshot:=v_daily_calculation->'rateSegments';
  elsif v_invoice.invoice_type='MONTHLY_FULL' then
    v_new_amount:=round(p_agreed_rent,2);
  elsif v_invoice.invoice_type='MONTHLY_PRORATED' then
    if v_agreement.proration_method='STANDARD_30' then
      v_new_amount:=round(
        p_agreed_rent*v_invoice.chargeable_days/30,2);
    elsif v_agreement.proration_method='ACTUAL_CALENDAR' then
      v_new_amount:=public._rent_actual_proration(
        p_agreed_rent,v_invoice.period_start,v_invoice.period_end);
    else
      raise exception 'Monthly invoice proration method is invalid';
    end if;
  else
    raise exception 'Issued invoice type is incompatible';
  end if;

  select coalesce(sum(a.amount),0)::numeric(12,2) into v_allocated
  from public.tenant_payment_allocations a
  join public.tenant_rent_payments p on p.id=a.payment_id
  where a.invoice_id=v_invoice.id
    and p.reversed_at is null;

  if v_allocated>v_new_amount then
    v_release:=public._rent_release_invoice_excess_allocations_v1(
      v_invoice.id,v_new_amount,p_modification_reference,
      btrim(p_revision_reason),auth.uid(),null,'OWNER',p_effective_date);
  end if;

  update public.tenant_rent_invoices
  set agreed_rent=round(p_agreed_rent,2),
      discount_snapshot=v_discount,
      invoice_amount=v_new_amount,
      calculation_snapshot=
        case when v_invoice.billing_model='DAILY'
          then v_invoice.calculation_snapshot||jsonb_build_object(
            'method','DAILY','rent',round(p_agreed_rent,2),
            'rateSegments',v_snapshot,
            'rentRevisionEffectiveDate',p_effective_date,
            'rentRevisionReason',btrim(p_revision_reason),
            'additionalRent',v_additional)
          else v_invoice.calculation_snapshot||jsonb_build_object(
            'method',v_agreement.proration_method,
            'rent',round(p_agreed_rent,2),
            'rentRevisionEffectiveDate',p_effective_date,
            'rentRevisionReason',btrim(p_revision_reason),
            'additionalRent',v_additional)
        end
  where id=v_invoice.id;

  insert into public.tenant_billing_events(
    property_id,stay_id,agreement_id,invoice_id,actor_id,event,detail
  )
  values(
    v_stay.property_id,p_stay_id,v_agreement.id,v_invoice.id,auth.uid(),
    'CURRENT_CYCLE_INVOICE_REVISED',
    jsonb_build_object(
      'effectiveDate',p_effective_date,
      'reason',btrim(p_revision_reason),
      'modificationReference',p_modification_reference,
      'previousInvoiceAmount',v_invoice.invoice_amount,
      'revisedInvoiceAmount',v_new_amount,
      'activeAllocatedPayments',least(v_allocated,v_new_amount),
      'releasedExcessAllocation',
        coalesce((v_release->>'released')::numeric,0),
      'discount',v_discount,'additionalRent',v_additional));

  return jsonb_build_object(
    'status','REVISED',
    'invoiceId',v_invoice.id,
    'previousInvoiceAmount',v_invoice.invoice_amount,
    'revisedInvoiceAmount',v_new_amount,
    'releasedExcessAllocation',
      coalesce((v_release->>'released')::numeric,0),
    'discount',v_discount,
    'additionalRent',v_additional
  );
end
$$;
revoke all on function public._rent_apply_unified_invoice_revision_v1(
  uuid,uuid,date,numeric,text,text) from public,anon,authenticated;

-- Replace owner same-type rent RPC only. The M27 shared Transfer Tenant helper
-- is not replaced and retains its original authorization and blocking behavior.
create or replace function public.owner_edit_tenant_rent_v1(
  p_stay_id uuid,
  p_agreed_rent numeric,
  p_effective_date date,
  p_revision_reason text,
  p_idempotency_key text,
  p_expected_stay_type text,
  p_preview_fingerprint text
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $$
declare
  v_property uuid;
  v_stay public.tenant_stays%rowtype;
  v_agreement public.tenant_billing_agreements%rowtype;
  v_existing public.tenant_mutation_requests%rowtype;
  v_payload jsonb;
  v_result jsonb;
  v_invoice_result jsonb;
  v_discount jsonb;
  v_modification_reference text;
  v_preview_fingerprint text;
begin
  if p_stay_id is null
    or p_agreed_rent is null
    or p_agreed_rent::text in ('NaN','Infinity','-Infinity')
    or p_agreed_rent<0
    or p_agreed_rent<>round(p_agreed_rent,2)
    or p_idempotency_key is null
    or char_length(btrim(p_idempotency_key)) not between 8 and 100
    or p_revision_reason is null
    or char_length(btrim(p_revision_reason)) not between 3 and 500
    or p_effective_date is null
    or p_expected_stay_type is null
    or p_preview_fingerprint is null
    or char_length(btrim(p_preview_fingerprint))<>32 then
    raise exception 'Invalid rent revision request';
  end if;

  select property_id into v_property
  from public.tenant_stays
  where id=p_stay_id
  for update;
  if not found or public._rent_owner_authorized(v_property) is distinct from true then
    raise exception 'Active tenant stay not found or owner access required'
      using errcode='42501';
  end if;

  select * into v_stay
  from public.tenant_stays
  where id=p_stay_id and property_id=v_property
  for update;
  if not found then
    raise exception 'Tenant stay not found';
  end if;

  v_payload:=jsonb_build_object(
    'agreedRent',round(p_agreed_rent,2),
    'effectiveDate',p_effective_date,
    'expectedStayType',p_expected_stay_type,
    'previewFingerprint',p_preview_fingerprint,
    'reason',btrim(p_revision_reason));

  select * into v_existing
  from public.tenant_mutation_requests
  where kind='RENT_REVISION'
    and stay_id=p_stay_id
    and idempotency_key=btrim(p_idempotency_key)
  for update;
  if found then
    if v_existing.property_id is distinct from v_property
      or v_existing.payload is distinct from v_payload then
      raise exception 'Idempotency key reused with different rent revision data';
    end if;
    return v_existing.result||jsonb_build_object('status','RECOVERED');
  end if;

  if v_stay.status is distinct from 'ACTIVE'
    or p_expected_stay_type is distinct from v_stay.stay_type then
    raise exception 'The tenant stay type changed. Refresh the rental preview';
  end if;
  if p_effective_date<>timezone('Asia/Kolkata',now())::date
    or p_effective_date<v_stay.joining_date
    or (v_stay.planned_checkout is not null
      and p_effective_date>=v_stay.planned_checkout) then
    raise exception 'Effective date must be today and within the active stay';
  end if;

  select * into v_agreement
  from public.tenant_billing_agreements
  where stay_id=p_stay_id
    and property_id=v_property
    and status='ACTIVE'
  for update;

  perform 1
  from public.tenant_rent_payments payment
  where payment.stay_id=p_stay_id
  order by payment.id
  for update;
  perform 1
  from public.tenant_payment_allocations allocation
  join public.tenant_rent_invoices invoice
    on invoice.id=allocation.invoice_id
  where invoice.stay_id=p_stay_id and invoice.lifecycle_status='ISSUED'
  order by allocation.id
  for update of allocation;
  perform 1
  from public.tenant_rent_invoices i
  where i.stay_id=p_stay_id and i.lifecycle_status='ISSUED'
  order by i.period_start,i.id
  for update;
  v_preview_fingerprint:=
    public._rent_rental_modification_fingerprint_v1(
      p_stay_id,p_effective_date);
  if v_preview_fingerprint is null
    or p_preview_fingerprint is distinct from v_preview_fingerprint then
    raise exception 'The financial preview is stale. Refresh before submitting';
  end if;

  v_modification_reference:='rent-revision:'||btrim(p_idempotency_key);
  insert into public.tenant_mutation_requests(
    kind,stay_id,property_id,idempotency_key,payload,result,actor_id
  )
  values(
    'RENT_REVISION',p_stay_id,v_property,btrim(p_idempotency_key),
    v_payload,'{}'::jsonb,auth.uid());

  update public.tenant_stays
  set agreed_rent=round(p_agreed_rent,2),
      terms=terms||jsonb_build_object(
        'agreedRent',round(p_agreed_rent,2)::text,
        'discount',greatest(0,base_rent-round(p_agreed_rent,2))::text,
        'additionalRent',greatest(0,round(p_agreed_rent,2)-base_rent)::text,
        'discountPercent',
          case when base_rent>0
            then round(greatest(0,base_rent-round(p_agreed_rent,2))/base_rent*100,2)::text
            else '0' end,
        'additionalRentPercent',
          case when base_rent>0
            then round(greatest(0,round(p_agreed_rent,2)-base_rent)/base_rent*100,2)::text
            else '0' end),
      updated_at=now()
  where id=p_stay_id;

  v_discount:=public._rent_discount_additional_v1(
    v_stay.base_rent,p_agreed_rent);

  if v_agreement.id is not null then
    update public.tenant_billing_agreements
    set agreed_rent=round(p_agreed_rent,2),
        terms_snapshot=terms_snapshot||jsonb_build_object(
          'baseRent',v_stay.base_rent,
          'previousAgreedRent',v_agreement.agreed_rent,
          'agreedRent',round(p_agreed_rent,2),
          'previousDiscount',
            greatest(0,v_stay.base_rent-v_agreement.agreed_rent),
          'discount',(v_discount->>'discount')::numeric,
          'additionalRent',(v_discount->>'additionalRent')::numeric,
          'rentRevisionReason',btrim(p_revision_reason),
          'rentRevisionEffectiveDate',p_effective_date),
        updated_by=auth.uid(),
        updated_at=now()
    where id=v_agreement.id
      and status='ACTIVE';

    v_invoice_result:=public._rent_apply_unified_invoice_revision_v1(
      p_stay_id,v_agreement.id,p_effective_date,
      round(p_agreed_rent,2),p_revision_reason,
      v_modification_reference);
  else
    v_invoice_result:=jsonb_build_object(
      'status','NO_ACTIVE_AGREEMENT');
  end if;

  if v_agreement.id is not null then
    insert into public.tenant_billing_events(
      property_id,stay_id,agreement_id,actor_id,event,detail
    )
    values(
      v_property,p_stay_id,v_agreement.id,auth.uid(),'TENANT_RENT_REVISED',
      jsonb_build_object(
        'previousAgreedRent',
          coalesce(v_agreement.agreed_rent,v_stay.agreed_rent),
        'revisedAgreedRent',round(p_agreed_rent,2),
        'previousDiscount',
          greatest(0,v_stay.base_rent-
            coalesce(v_agreement.agreed_rent,v_stay.agreed_rent)),
        'revisedDiscount',(v_discount->>'discount')::numeric,
        'effectiveDate',p_effective_date,
        'previewFingerprint',v_preview_fingerprint,
        'modificationReference',v_modification_reference,
        'subsequentBillingOnly',
          v_invoice_result->>'status'='NO_ELIGIBLE_INVOICE',
        'billingNotCommenced',false,
        'reason',btrim(p_revision_reason),
        'currentInvoiceCorrection',v_invoice_result));
  end if;

  insert into public.tenant_onboarding_events(
    onboarding_id,actor_id,event,detail
  )
  values(
    v_stay.onboarding_id,auth.uid(),'TENANT_RENT_REVISED',
    jsonb_build_object(
      'stayId',p_stay_id,
      'previousAgreedRent',
        coalesce(v_agreement.agreed_rent,v_stay.agreed_rent),
      'revisedAgreedRent',round(p_agreed_rent,2),
      'previousDiscount',
        greatest(0,v_stay.base_rent-
          coalesce(v_agreement.agreed_rent,v_stay.agreed_rent)),
      'revisedDiscount',(v_discount->>'discount')::numeric,
      'additionalRent',(v_discount->>'additionalRent')::numeric,
      'effectiveDate',p_effective_date,
      'currentInvoiceCorrection',v_invoice_result,
      'reason',btrim(p_revision_reason)));

  v_result:=jsonb_build_object(
    'stayId',p_stay_id,
    'previousAgreedRent',
      coalesce(v_agreement.agreed_rent,v_stay.agreed_rent),
    'revisedAgreedRent',round(p_agreed_rent,2),
    'effectiveDate',p_effective_date,
    'modificationReference',v_modification_reference,
    'discount',(v_discount->>'discount')::numeric,
    'additionalRent',(v_discount->>'additionalRent')::numeric,
    'currentInvoiceCorrection',v_invoice_result,
    'status','RECORDED');

  update public.tenant_mutation_requests
  set result=v_result,updated_at=now()
  where kind='RENT_REVISION'
    and stay_id=p_stay_id
    and idempotency_key=btrim(p_idempotency_key);

  return v_result;
end
$$;
revoke all on function public.owner_edit_tenant_rent_v1(
  uuid,numeric,date,text,text,text,text) from public,anon,authenticated;
grant execute on function public.owner_edit_tenant_rent_v1(
  uuid,numeric,date,text,text,text,text) to authenticated;

-- Legacy callers may recover a completed matching operation, but cannot create
-- a new revision without the authoritative preview contract.
create or replace function public.owner_edit_tenant_rent_v1(
  p_stay_id uuid,
  p_agreed_rent numeric,
  p_effective_date date,
  p_revision_reason text,
  p_idempotency_key text
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $$
declare
  v_property uuid;
  v_existing public.tenant_mutation_requests%rowtype;
begin
  if p_stay_id is null
    or p_agreed_rent is null
    or p_agreed_rent::text in ('NaN','Infinity','-Infinity')
    or p_agreed_rent<0
    or p_agreed_rent<>round(p_agreed_rent,2)
    or p_effective_date is null
    or p_idempotency_key is null
    or char_length(btrim(p_idempotency_key)) not between 8 and 100
    or p_revision_reason is null
    or char_length(btrim(p_revision_reason)) not between 3 and 500 then
    raise exception 'Invalid legacy Edit Rent recovery request';
  end if;

  select stay.property_id into v_property
  from public.tenant_stays stay
  where stay.id=p_stay_id
  for update;
  if not found
    or public._rent_owner_authorized(v_property) is distinct from true then
    raise exception 'Active tenant stay not found or owner access required'
      using errcode='42501';
  end if;

  select * into v_existing
  from public.tenant_mutation_requests mutation
  where mutation.kind='RENT_REVISION'
    and mutation.stay_id=p_stay_id
    and mutation.property_id=v_property
    and mutation.idempotency_key=btrim(p_idempotency_key)
  for update;
  if not found then
    raise exception 'Edit Rent preview is required; refresh and submit with the updated RPC contract';
  end if;
  if v_existing.actor_id is distinct from auth.uid()
    or v_existing.payload->'agreedRent'
      is distinct from to_jsonb(round(p_agreed_rent,2))
    or v_existing.payload->'effectiveDate'
      is distinct from to_jsonb(p_effective_date)
    or v_existing.payload->>'reason'
      is distinct from btrim(p_revision_reason) then
    raise exception 'Idempotency key reused with different rent revision data';
  end if;
  if v_existing.result is null or v_existing.result='{}'::jsonb then
    raise exception 'Rent revision is not complete; refresh the Edit Rent preview and retry';
  end if;

  return v_existing.result||jsonb_build_object('status','RECOVERED');
end
$$;
revoke all on function public.owner_edit_tenant_rent_v1(
  uuid,numeric,date,text,text) from public,anon,authenticated;
grant execute on function public.owner_edit_tenant_rent_v1(
  uuid,numeric,date,text,text) to authenticated;

-- Explicit owner fallback for authorized same-type or conversion credit.
-- Normal invoice generation is handled by the scoped trigger below.
create or replace function public.owner_apply_rental_modification_credit_v1(
  p_stay_id uuid,
  p_destination_invoice_id uuid
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $$
declare
  v_property uuid;
  v_invoice public.tenant_rent_invoices%rowtype;
  v_modification_reference text;
  v_result jsonb;
  v_applied numeric(12,2):=0;
  v_remaining numeric(12,2):=0;
begin
  if p_stay_id is null or p_destination_invoice_id is null then
    raise exception 'Stay and destination invoice are required';
  end if;
  select stay.property_id into v_property
  from public.tenant_stays stay
  where stay.id=p_stay_id
  for update;
  if not found or public._rent_owner_authorized(v_property) is distinct from true then
    raise exception 'Tenant stay not found or owner access required'
      using errcode='42501';
  end if;
  select * into v_invoice
  from public.tenant_rent_invoices invoice
  where invoice.id=p_destination_invoice_id
    and invoice.stay_id=p_stay_id
    and invoice.property_id=v_property
    and invoice.lifecycle_status='ISSUED';
  if not found then
    raise exception 'Destination invoice unavailable or owner access required'
      using errcode='42501';
  end if;
  perform 1
  from public.tenant_billing_agreements agreement
  where agreement.id=v_invoice.agreement_id
    and agreement.stay_id=p_stay_id
    and agreement.property_id=v_property
    and agreement.status='ACTIVE'
  for update;
  if not found then
    raise exception 'Destination invoice agreement is not active';
  end if;
  select * into v_invoice
  from public.tenant_rent_invoices invoice
  where invoice.id=p_destination_invoice_id
    and invoice.stay_id=p_stay_id
    and invoice.property_id=v_property
    and invoice.lifecycle_status='ISSUED'
  for update;
  if not found then
    raise exception 'Destination invoice changed while locking its agreement';
  end if;

  for v_modification_reference in
    select distinct credit.modification_reference
    from public.tenant_rent_credit_events credit
    where credit.property_id=v_property
      and credit.stay_id=p_stay_id
      and credit.agreement_id=v_invoice.agreement_id
      and credit.event_type='RELEASED'
      and credit.effective_date<=v_invoice.period_start
      and credit.source_invoice_id is distinct from v_invoice.id
      and exists (
        select 1
        from public.tenant_rent_credit_events released
        where released.id=credit.id
          and public._rent_credit_remaining_v1(released.id)>0)
      and v_invoice.created_at>credit.created_at
    order by credit.modification_reference
  loop
    v_result:=public._rent_apply_rental_modification_credit_v1(
      p_stay_id,p_destination_invoice_id,v_modification_reference,auth.uid(),false);
    v_applied:=v_applied+coalesce((v_result->>'applied')::numeric,0);
    v_remaining:=v_remaining+coalesce((v_result->>'remainingCredit')::numeric,0);
  end loop;
  return jsonb_build_object(
    'applied',v_applied,'remainingCredit',v_remaining,'invoiceId',v_invoice.id);
end
$$;
revoke all on function public.owner_apply_rental_modification_credit_v1(uuid,uuid)
  from public,anon,authenticated;
grant execute on function public.owner_apply_rental_modification_credit_v1(uuid,uuid)
  to authenticated;

create or replace function public._rent_carry_forward_authorized_credit_v1()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $$
declare
  v_owner_id uuid;
  v_modification_reference text;
begin
  if new.lifecycle_status is distinct from 'ISSUED' then
    return new;
  end if;
  select property.owner_id into v_owner_id
  from public.properties property
  where property.id=new.property_id and property.deleted_at is null;
  if v_owner_id is null then
    return new;
  end if;
  for v_modification_reference in
    select distinct release.modification_reference
    from public.tenant_rent_credit_events release
    where release.property_id=new.property_id
      and release.stay_id=new.stay_id
      and release.agreement_id=new.agreement_id
      and release.event_type='RELEASED'
      and release.effective_date<=new.period_start
      and release.source_invoice_id is distinct from new.id
      and release.created_at<new.created_at
      and public._rent_credit_remaining_v1(release.id)>0
    order by release.modification_reference
  loop
    perform public._rent_apply_rental_modification_credit_v1(
      new.stay_id,new.id,v_modification_reference,v_owner_id,false);
  end loop;
  return new;
end
$$;
revoke all on function public._rent_carry_forward_authorized_credit_v1()
  from public,anon,authenticated;

do $install_rental_credit_trigger$
begin
  if exists (
    select 1 from pg_catalog.pg_trigger
    where tgrelid='public.tenant_rent_invoices'::regclass
      and tgname='rent_invoice_authorized_credit_carry_forward'
      and not tgisinternal
  ) then
    raise exception 'rent_invoice_authorized_credit_carry_forward already exists; reconcile it before installing';
  end if;
  execute 'create trigger rent_invoice_authorized_credit_carry_forward
    after insert on public.tenant_rent_invoices
    for each row execute function public._rent_carry_forward_authorized_credit_v1()';
end
$install_rental_credit_trigger$;

create or replace function public._rent_cancel_reversed_payment_credit_v1()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $$
declare
  v_release public.tenant_rent_credit_events%rowtype;
  v_remaining numeric(12,2);
begin
  if old.reversed_at is not null or new.reversed_at is null then
    return new;
  end if;
  for v_release in
    select release.*
    from public.tenant_rent_credit_events release
    where release.payment_id=old.id
      and release.property_id=old.property_id
      and release.stay_id=old.stay_id
      and release.event_type='RELEASED'
    order by release.created_at,release.id
    for update
  loop
    v_remaining:=public._rent_credit_remaining_v1(v_release.id);
    if v_remaining>0 then
      insert into public.tenant_rent_credit_events(
        property_id,stay_id,agreement_id,payment_id,modification_reference,
        effective_date,event_type,amount,source_credit_event_id,actor_id,idempotency_key
      ) values (
        old.property_id,old.stay_id,v_release.agreement_id,old.id,
        v_release.modification_reference,v_release.effective_date,
        'CANCELLED',v_remaining,v_release.id,
        coalesce(new.reversed_by,auth.uid()),
        'cancel-reversal:'||v_release.id::text);
    end if;
  end loop;
  return new;
end
$$;
revoke all on function public._rent_cancel_reversed_payment_credit_v1()
  from public,anon,authenticated;
create trigger rent_payment_credit_cancel_on_reversal
  before update of reversed_at on public.tenant_rent_payments
  for each row execute function public._rent_cancel_reversed_payment_credit_v1();

create or replace function public._rent_transfer_corrected_payment_credit_v1()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $$
declare
  v_release public.tenant_rent_credit_events%rowtype;
  v_replacement public.tenant_rent_payments%rowtype;
  v_remaining numeric(12,2);
  v_available numeric(12,2);
  v_transfer numeric(12,2);
begin
  if new.property_id is null or new.stay_id is null then
    raise exception 'Payment correction has invalid property or stay identity';
  end if;
  select * into v_replacement
  from public.tenant_rent_payments payment
  where payment.id=new.replacement_payment_id
    and payment.property_id=new.property_id
    and payment.stay_id=new.stay_id
    and payment.reversed_at is null
  for update;
  if not found then
    raise exception 'Payment correction replacement is not an active payment for this stay';
  end if;
  select greatest(0,v_replacement.amount-coalesce(sum(allocation.amount),0))::numeric(12,2)
  into v_available
  from public.tenant_payment_allocations allocation
  where allocation.payment_id=v_replacement.id;

  for v_release in
    select release.*
    from public.tenant_rent_credit_events release
    where release.payment_id=new.previous_payment_id
      and release.property_id=new.property_id
      and release.stay_id=new.stay_id
      and release.event_type='RELEASED'
    order by release.created_at,release.id
    for update
  loop
    v_remaining:=public._rent_credit_remaining_v1(v_release.id);
    if v_remaining<=0 then
      continue;
    end if;
    insert into public.tenant_rent_credit_events(
      property_id,stay_id,agreement_id,payment_id,modification_reference,
      effective_date,event_type,amount,source_credit_event_id,actor_id,idempotency_key
    ) values (
      new.property_id,new.stay_id,v_release.agreement_id,new.previous_payment_id,
      v_release.modification_reference,v_release.effective_date,
      'CANCELLED',v_remaining,v_release.id,new.edited_by,
      'cancel-correction:'||new.id::text||':'||v_release.id::text);

    v_transfer:=least(v_remaining,v_available);
    if v_transfer>0 then
      insert into public.tenant_rent_credit_events(
        property_id,stay_id,agreement_id,payment_id,modification_reference,
        effective_date,event_type,amount,source_invoice_id,source_credit_event_id,
        actor_id,idempotency_key
      ) values (
        new.property_id,new.stay_id,v_release.agreement_id,new.replacement_payment_id,
        v_release.modification_reference,v_release.effective_date,'RELEASED',
        v_transfer,v_release.source_invoice_id,v_release.id,new.edited_by,
        'transfer-credit:'||new.id::text||':'||v_release.id::text);
      v_available:=v_available-v_transfer;
    end if;
    insert into public.tenant_billing_events(
      property_id,stay_id,agreement_id,actor_id,event,detail
    ) values (
      new.property_id,new.stay_id,v_release.agreement_id,new.edited_by,
      'RENT_MODIFICATION_CREDIT_PAYMENT_CORRECTED',
      jsonb_build_object(
        'correctionId',new.id,
        'modificationReference',v_release.modification_reference,
        'previousPaymentId',new.previous_payment_id,
        'replacementPaymentId',new.replacement_payment_id,
        'cancelledCredit',v_remaining,
        'transferredCredit',v_transfer,
        'sourceCreditEventId',v_release.id));
  end loop;
  return new;
end
$$;
revoke all on function public._rent_transfer_corrected_payment_credit_v1()
  from public,anon,authenticated;
create trigger rent_payment_correction_credit_transfer
  after insert on public.tenant_payment_corrections
  for each row execute function public._rent_transfer_corrected_payment_credit_v1();

create or replace function public._rent_payment_correction_invoice_scope_v1(
  p_payment_id uuid,
  p_property_id uuid,
  p_stay_id uuid
) returns uuid[]
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  v_root_payment uuid;
  v_payment_ids uuid[];
  v_invoice_ids uuid[];
begin
  if p_payment_id is null or p_property_id is null or p_stay_id is null then
    raise exception 'Payment correction invoice scope requires payment, property and stay';
  end if;
  if not exists(
    select 1
    from public.tenant_rent_payments payment
    where payment.id=p_payment_id
      and payment.property_id=p_property_id
      and payment.stay_id=p_stay_id
  ) then
    raise exception 'Payment correction scope does not match the payment property and stay';
  end if;

  select coalesce(
    (select correction.logical_payment_id
      from public.tenant_payment_corrections correction
      where correction.property_id=p_property_id
        and correction.stay_id=p_stay_id
        and correction.replacement_payment_id=p_payment_id
      order by correction.edited_at,correction.id limit 1),
    (select correction.logical_payment_id
      from public.tenant_payment_corrections correction
      where correction.property_id=p_property_id
        and correction.stay_id=p_stay_id
        and correction.previous_payment_id=p_payment_id
      order by correction.edited_at,correction.id limit 1),
    p_payment_id)
  into v_root_payment;

  if not exists(
    select 1
    from public.tenant_rent_payments root_payment
    where root_payment.id=v_root_payment
      and root_payment.property_id=p_property_id
      and root_payment.stay_id=p_stay_id
  ) then
    raise exception 'Logical root payment does not belong to this property and stay';
  end if;
  if exists(
    select 1
    from public.tenant_payment_corrections correction
    left join public.tenant_rent_payments previous_payment
      on previous_payment.id=correction.previous_payment_id
    left join public.tenant_rent_payments replacement_payment
      on replacement_payment.id=correction.replacement_payment_id
    where correction.logical_payment_id=v_root_payment
      and (
        correction.property_id is distinct from p_property_id
        or correction.stay_id is distinct from p_stay_id
        or previous_payment.property_id is distinct from p_property_id
        or previous_payment.stay_id is distinct from p_stay_id
        or replacement_payment.property_id is distinct from p_property_id
        or replacement_payment.stay_id is distinct from p_stay_id
      )
  ) then
    raise exception 'Payment correction lineage contains a cross-property or cross-stay record';
  end if;

  select coalesce(array_agg(payment.id order by payment.id),'{}'::uuid[])
  into v_payment_ids
  from public.tenant_rent_payments payment
  where payment.id=v_root_payment
    or exists(
      select 1
      from public.tenant_payment_corrections correction
      where correction.logical_payment_id=v_root_payment
        and correction.property_id=p_property_id
        and correction.stay_id=p_stay_id
        and payment.id in (
          correction.previous_payment_id,correction.replacement_payment_id));
  if not (p_payment_id=any(v_payment_ids)) then
    raise exception 'Payment is not part of its validated correction lineage';
  end if;

  if exists(
    select 1
    from public.tenant_payment_allocations allocation
    join public.tenant_rent_payments payment
      on payment.id=allocation.payment_id
    join public.tenant_rent_invoices invoice
      on invoice.id=allocation.invoice_id
    where payment.id=any(v_payment_ids)
      and (
        payment.property_id is distinct from p_property_id
        or payment.stay_id is distinct from p_stay_id
        or invoice.property_id is distinct from p_property_id
        or invoice.stay_id is distinct from p_stay_id
      )
  ) then
    raise exception 'Payment correction lineage has an allocation outside its property and stay';
  end if;

  if exists(
    select 1
    from public.tenant_rent_credit_events release
    where release.payment_id=any(v_payment_ids)
      and release.event_type='RELEASED'
      and (
        release.property_id is distinct from p_property_id
        or release.stay_id is distinct from p_stay_id
        or not exists(
          select 1
          from public.tenant_billing_agreements agreement
          where agreement.id=release.agreement_id
            and agreement.property_id=p_property_id
            and agreement.stay_id=p_stay_id)
        or (
          release.source_invoice_id is not null
          and not exists(
            select 1
            from public.tenant_rent_invoices source_invoice
            where source_invoice.id=release.source_invoice_id
              and source_invoice.property_id=p_property_id
              and source_invoice.stay_id=p_stay_id
              and source_invoice.agreement_id=release.agreement_id))
      )
  ) then
    raise exception 'Authorized credit release has invalid property, stay, agreement or source invoice provenance';
  end if;

  if exists(
    select 1
    from public.tenant_rent_credit_events release
    join public.tenant_rent_credit_events applied
      on applied.source_credit_event_id=release.id
     and applied.event_type='APPLIED'
    left join public.tenant_rent_invoices destination_invoice
      on destination_invoice.id=applied.destination_invoice_id
    where release.payment_id=any(v_payment_ids)
      and release.event_type='RELEASED'
      and (
        applied.payment_id is distinct from release.payment_id
        or applied.property_id is distinct from p_property_id
        or applied.stay_id is distinct from p_stay_id
        or applied.agreement_id is distinct from release.agreement_id
        or applied.modification_reference is distinct from release.modification_reference
        or destination_invoice.id is null
        or destination_invoice.property_id is distinct from p_property_id
        or destination_invoice.stay_id is distinct from p_stay_id
        or destination_invoice.agreement_id is distinct from release.agreement_id
      )
  ) then
    raise exception 'Applied credit has invalid release lineage or destination invoice provenance';
  end if;

  with lineage_invoice_ids as (
    select invoice.id
    from public.tenant_payment_allocations allocation
    join public.tenant_rent_invoices invoice
      on invoice.id=allocation.invoice_id
    where allocation.payment_id in (v_root_payment,p_payment_id)
      and invoice.property_id=p_property_id
      and invoice.stay_id=p_stay_id
      and invoice.lifecycle_status='ISSUED'
    union
    select source_invoice.id
    from public.tenant_rent_credit_events release
    join public.tenant_rent_invoices source_invoice
      on source_invoice.id=release.source_invoice_id
     and source_invoice.property_id=release.property_id
     and source_invoice.stay_id=release.stay_id
     and source_invoice.agreement_id=release.agreement_id
    where release.payment_id=any(v_payment_ids)
      and release.property_id=p_property_id
      and release.stay_id=p_stay_id
      and release.event_type='RELEASED'
      and source_invoice.lifecycle_status='ISSUED'
    union
    select destination_invoice.id
    from public.tenant_rent_credit_events release
    join public.tenant_rent_credit_events applied
      on applied.source_credit_event_id=release.id
     and applied.event_type='APPLIED'
     and applied.payment_id=release.payment_id
     and applied.property_id=release.property_id
     and applied.stay_id=release.stay_id
     and applied.agreement_id=release.agreement_id
     and applied.modification_reference=release.modification_reference
    join public.tenant_rent_invoices destination_invoice
      on destination_invoice.id=applied.destination_invoice_id
     and destination_invoice.property_id=release.property_id
     and destination_invoice.stay_id=release.stay_id
     and destination_invoice.agreement_id=release.agreement_id
    where release.payment_id=any(v_payment_ids)
      and release.property_id=p_property_id
      and release.stay_id=p_stay_id
      and release.event_type='RELEASED'
      and destination_invoice.lifecycle_status='ISSUED'
  )
  select coalesce(array_agg(eligible.id order by eligible.period_start,eligible.id),
    '{}'::uuid[])
  into v_invoice_ids
  from (
    select distinct invoice.id,invoice.period_start
    from lineage_invoice_ids scope
    join public.tenant_rent_invoices invoice on invoice.id=scope.id
    where invoice.property_id=p_property_id
      and invoice.stay_id=p_stay_id
      and invoice.lifecycle_status='ISSUED'
  ) eligible;
  return v_invoice_ids;
end
$$;
revoke all on function public._rent_payment_correction_invoice_scope_v1(
  uuid,uuid,uuid) from public,anon,authenticated;

-- A correction may retain only the unallocated portion of credit already
-- released from this exact payment. Normal payment recording stays unchanged.
create or replace function public.rent_payment_correction_preview_v1(
  p_payment_id uuid,
  p_new_amount numeric
) returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  v_payment public.tenant_rent_payments%rowtype;
  v_invoice_ids uuid[];
  v_invoice record;
  v_partial boolean;
  v_remaining numeric(12,2):=p_new_amount;
  v_capacity numeric(12,2);
  v_allocated numeric(12,2);
  v_payment_allocated numeric(12,2):=0;
  v_release_credit numeric(12,2):=0;
  v_previous_credit numeric(12,2):=0;
  v_updated_credit numeric(12,2):=0;
  v_total_available numeric(12,2):=0;
  v_total_allocated numeric(12,2):=0;
  v_previous_outstanding numeric(12,2):=0;
  v_updated_outstanding numeric(12,2):=0;
  v_previous_total_outstanding numeric(12,2):=0;
  v_updated_total_outstanding numeric(12,2):=0;
  v_allocations jsonb:='[]'::jsonb;
  v_invoice_changes jsonb:='[]'::jsonb;
  v_previous_allocations jsonb:='[]'::jsonb;
  v_result jsonb;
begin
  if p_payment_id is null or p_new_amount is null
    or p_new_amount::text in ('NaN','Infinity','-Infinity')
    or p_new_amount<=0 or p_new_amount<>round(p_new_amount,2) then
    raise exception 'Corrected payment amount must be positive with no more than two decimal places';
  end if;

  select * into v_payment
  from public.tenant_rent_payments payment
  where payment.id=p_payment_id;
  if not found or public._rent_owner_authorized(v_payment.property_id)
    is distinct from true then
    raise exception 'Payment not found or owner access required' using errcode='42501';
  end if;
  if v_payment.reversed_at is not null or exists(
    select 1
    from public.tenant_payment_corrections correction
    where correction.previous_payment_id=p_payment_id
  ) then
    raise exception 'This payment is no longer current and cannot be corrected';
  end if;

  v_invoice_ids:=public._rent_payment_correction_invoice_scope_v1(
    p_payment_id,v_payment.property_id,v_payment.stay_id);

  select coalesce(jsonb_agg(jsonb_build_object(
    'invoiceId',invoice.id,
    'invoiceNumber',invoice.invoice_number,
    'periodStart',invoice.period_start,
    'periodEnd',invoice.period_end,
    'amount',allocation.amount
  ) order by invoice.period_start,invoice.id),'[]'::jsonb)
  into v_previous_allocations
  from public.tenant_payment_allocations allocation
  join public.tenant_rent_invoices invoice
    on invoice.id=allocation.invoice_id
  where allocation.payment_id=p_payment_id;

  select coalesce(sum(allocation.amount),0)::numeric(12,2)
  into v_payment_allocated
  from public.tenant_payment_allocations allocation
  join public.tenant_rent_payments payment
    on payment.id=allocation.payment_id
  where allocation.payment_id=p_payment_id
    and payment.reversed_at is null
    and payment.property_id=v_payment.property_id
    and payment.stay_id=v_payment.stay_id;
  if v_payment_allocated>v_payment.amount then
    raise exception 'Current payment allocations exceed the recorded payment amount';
  end if;

  select coalesce(sum(public._rent_credit_remaining_v1(release.id)),0)::numeric(12,2)
  into v_release_credit
  from public.tenant_rent_credit_events release
  where release.property_id=v_payment.property_id
    and release.stay_id=v_payment.stay_id
    and release.payment_id=p_payment_id
    and release.event_type='RELEASED';
  v_previous_credit:=least(
    v_release_credit,
    greatest(0,v_payment.amount-v_payment_allocated));

  select coalesce(s.partial_payments_enabled,true)
  into v_partial
  from public.property_billing_settings s
  where s.property_id=v_payment.property_id;
  v_partial:=coalesce(v_partial,true);

  for v_invoice in
    select
      invoice.id,
      invoice.invoice_number,
      invoice.period_start,
      invoice.period_end,
      invoice.invoice_amount,
      coalesce((
        select sum(allocation.amount)
        from public.tenant_payment_allocations allocation
        join public.tenant_rent_payments payment
          on payment.id=allocation.payment_id
        where allocation.invoice_id=invoice.id
          and payment.reversed_at is null
          and payment.id<>p_payment_id
          and payment.property_id=invoice.property_id
          and payment.stay_id=invoice.stay_id
      ),0)::numeric(12,2) as paid_without_payment,
      coalesce((
        select sum(allocation.amount)
        from public.tenant_payment_allocations allocation
        join public.tenant_rent_payments payment
          on payment.id=allocation.payment_id
        where allocation.invoice_id=invoice.id
          and payment.reversed_at is null
          and payment.property_id=invoice.property_id
          and payment.stay_id=invoice.stay_id
      ),0)::numeric(12,2) as paid_before_correction,
      coalesce((
        select sum(allocation.amount)
        from public.tenant_payment_allocations allocation
        where allocation.invoice_id=invoice.id
          and allocation.payment_id=p_payment_id
      ),0)::numeric(12,2) as current_payment_allocation
    from public.tenant_rent_invoices invoice
    where invoice.id=any(v_invoice_ids)
      and invoice.stay_id=v_payment.stay_id
      and invoice.property_id=v_payment.property_id
      and invoice.lifecycle_status='ISSUED'
    order by invoice.period_start,invoice.id
  loop
    v_capacity:=greatest(
      0,v_invoice.invoice_amount-v_invoice.paid_without_payment);
    v_total_available:=v_total_available+v_capacity;
    v_previous_outstanding:=v_previous_outstanding+
      greatest(0,v_invoice.invoice_amount-v_invoice.paid_before_correction);
    v_allocated:=least(v_remaining,v_capacity);
    if v_allocated>0 then
      v_allocations:=v_allocations||jsonb_build_array(jsonb_build_object(
        'invoiceId',v_invoice.id,
        'invoiceNumber',v_invoice.invoice_number,
        'periodStart',v_invoice.period_start,
        'periodEnd',v_invoice.period_end,
        'amount',v_allocated));
      v_remaining:=v_remaining-v_allocated;
    end if;
    v_updated_outstanding:=v_updated_outstanding+v_capacity-v_allocated;
    v_invoice_changes:=v_invoice_changes||jsonb_build_array(jsonb_build_object(
      'invoiceId',v_invoice.id,
      'invoiceNumber',v_invoice.invoice_number,
      'periodStart',v_invoice.period_start,
      'periodEnd',v_invoice.period_end,
      'previousAllocation',v_invoice.current_payment_allocation,
      'updatedAllocation',v_allocated,
      'previousOutstanding',greatest(
        0,v_invoice.invoice_amount-v_invoice.paid_before_correction),
      'updatedOutstanding',v_capacity-v_allocated,
      'outstandingChange',
        (v_capacity-v_allocated)
        -greatest(0,v_invoice.invoice_amount-v_invoice.paid_before_correction)));
  end loop;

  v_total_allocated:=p_new_amount-v_remaining;
  if p_new_amount>v_total_available+v_previous_credit then
    raise exception 'Corrected amount exceeds invoice capacity plus this payment''s authorized rental credit';
  end if;
  if not v_partial and v_total_allocated<>v_total_available then
    raise exception 'Partial payments are disabled; the correction must fully cover eligible invoice balances';
  end if;
  v_updated_credit:=v_remaining;

  select coalesce(sum(greatest(
    0,invoice.invoice_amount-coalesce(active.total_paid,0))),0)::numeric(12,2)
  into v_previous_total_outstanding
  from public.tenant_rent_invoices invoice
  left join lateral (
    select sum(allocation.amount) as total_paid
    from public.tenant_payment_allocations allocation
    join public.tenant_rent_payments payment
      on payment.id=allocation.payment_id
    where allocation.invoice_id=invoice.id
      and payment.reversed_at is null
      and payment.property_id=invoice.property_id
      and payment.stay_id=invoice.stay_id
  ) active on true
  where invoice.property_id=v_payment.property_id
    and invoice.stay_id=v_payment.stay_id
    and invoice.lifecycle_status='ISSUED';

  select coalesce(sum(greatest(
    0,invoice.invoice_amount
      -coalesce(other_paid.total_paid,0)
      -coalesce(replacement_allocated.total_allocated,0))),0)::numeric(12,2)
  into v_updated_total_outstanding
  from public.tenant_rent_invoices invoice
  left join lateral (
    select sum(allocation.amount) as total_paid
    from public.tenant_payment_allocations allocation
    join public.tenant_rent_payments payment
      on payment.id=allocation.payment_id
    where allocation.invoice_id=invoice.id
      and payment.reversed_at is null
      and payment.id<>p_payment_id
      and payment.property_id=invoice.property_id
      and payment.stay_id=invoice.stay_id
  ) other_paid on true
  left join lateral (
    select sum((item.value->>'amount')::numeric) as total_allocated
    from jsonb_array_elements(v_allocations) item(value)
    where item.value->>'invoiceId'=invoice.id::text
  ) replacement_allocated on true
  where invoice.property_id=v_payment.property_id
    and invoice.stay_id=v_payment.stay_id
    and invoice.lifecycle_status='ISSUED';

  v_result:=jsonb_build_object(
    'originalAmount',v_payment.amount,
    'correctedAmount',p_new_amount,
    'difference',p_new_amount-v_payment.amount,
    'previousAffectedInvoiceOutstanding',v_previous_outstanding,
    'updatedAffectedInvoiceOutstanding',v_updated_outstanding,
    'previousTotalOutstanding',v_previous_total_outstanding,
    'updatedTotalOutstanding',v_updated_total_outstanding,
    'availableAfterCorrection',v_total_available,
    'replacementAllocationsTotal',v_total_allocated,
    'correctedAmountUnallocated',v_remaining,
    'previousAuthorizedCredit',v_previous_credit,
    'updatedAuthorizedCredit',v_updated_credit,
    'separatelyValidatedPreexistingUnallocated',0,
    'previousAllocations',v_previous_allocations,
    'allocations',v_allocations,
    'invoiceChanges',v_invoice_changes);
  return v_result||jsonb_build_object(
    'previewFingerprint',md5(v_result::text));
end
$$;
revoke all on function public.rent_payment_correction_preview_v1(uuid,numeric)
  from public,anon;
grant execute on function public.rent_payment_correction_preview_v1(uuid,numeric)
  to authenticated;

drop function if exists public.rent_payment_correct_v1(
  uuid,numeric,text,date,text,text,timestamptz,uuid,numeric,text,date,text,text,
  uuid,text,text,uuid,uuid);
create or replace function public.rent_payment_correct_v1(
  p_payment_id uuid,
  p_expected_amount numeric,
  p_expected_method text,
  p_expected_received_date date,
  p_expected_reference text,
  p_expected_notes text,
  p_expected_recorded_at timestamptz,
  p_expected_media_id uuid,
  p_new_amount numeric,
  p_new_method text,
  p_new_received_date date,
  p_new_reference text,
  p_new_notes text,
  p_replacement_media_id uuid,
  p_reason text,
  p_explanation text,
  p_correction_idempotency_key uuid,
  p_replacement_payment_idempotency_key uuid,
  p_expected_preview_fingerprint text
) returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare
  v_payment public.tenant_rent_payments%rowtype;
  v_replacement_record public.tenant_rent_payments%rowtype;
  v_existing public.tenant_payment_corrections%rowtype;
  v_property uuid;
  v_stay uuid;
  v_root_payment uuid;
  v_invoice_ids uuid[];
  v_payload jsonb;
  v_payment_payload jsonb;
  v_preview jsonb;
  v_reverse_result jsonb;
  v_replacement_payment uuid;
  v_replacement_receipt text;
  v_payment_idempotency_key text;
  v_correction_id uuid;
  v_previous_effective_media uuid;
  v_updated_media uuid;
  v_previous_allocations jsonb;
  v_updated_allocations jsonb;
  v_transferred_credit numeric(12,2);
  v_actual_total_outstanding numeric(12,2);
begin
  select payment.property_id,payment.stay_id
  into v_property,v_stay
  from public.tenant_rent_payments payment
  where payment.id=p_payment_id;
  if not found or public._rent_owner_authorized(v_property)
    is distinct from true then
    raise exception 'Payment not found or owner access required' using errcode='42501';
  end if;

  perform 1
  from public.properties property
  where property.id=v_property and property.deleted_at is null
  for update;
  perform 1
  from public.tenant_stays stay
  where stay.id=v_stay and stay.property_id=v_property
  for update;
  if not found then
    raise exception 'Payment stay was not found';
  end if;
  if public._rent_owner_authorized(v_property) is distinct from true then
    raise exception 'Owner access is no longer valid' using errcode='42501';
  end if;

  perform 1
  from public.tenant_billing_agreements agreement
  where agreement.stay_id=v_stay
    and agreement.property_id=v_property
  order by agreement.id
  for update;
  select * into v_payment
  from public.tenant_rent_payments payment
  where payment.id=p_payment_id
  for update;
  if not found then
    raise exception 'Payment was not found';
  end if;

  v_payload:=jsonb_build_object(
    'paymentId',p_payment_id,
    'expectedAmount',p_expected_amount,
    'expectedMethod',p_expected_method,
    'expectedReceivedDate',p_expected_received_date,
    'expectedReference',p_expected_reference,
    'expectedNotes',p_expected_notes,
    'expectedRecordedAt',p_expected_recorded_at,
    'expectedMediaId',p_expected_media_id,
    'newAmount',p_new_amount,
    'newMethod',p_new_method,
    'newReceivedDate',p_new_received_date,
    'newReference',p_new_reference,
    'newNotes',p_new_notes,
    'replacementMediaId',p_replacement_media_id,
    'reason',p_reason,
    'explanation',p_explanation,
    'replacementPaymentIdempotencyKey',p_replacement_payment_idempotency_key,
    'expectedPreviewFingerprint',p_expected_preview_fingerprint);

  select * into v_existing
  from public.tenant_payment_corrections correction
  where correction.stay_id=v_stay
    and correction.correction_idempotency_key=p_correction_idempotency_key
  for update;
  if found then
    if v_existing.idempotency_payload is distinct from v_payload
      and v_existing.idempotency_payload is distinct from
        (v_payload-'expectedPreviewFingerprint') then
      raise exception 'Correction idempotency key was reused with different correction data';
    end if;
    return jsonb_build_object(
      'correctionId',v_existing.id,
      'previousPaymentId',v_existing.previous_payment_id,
      'paymentId',v_existing.replacement_payment_id,
      'receiptNumber',(
        select payment.receipt_number
        from public.tenant_rent_payments payment
        where payment.id=v_existing.replacement_payment_id),
      'amount',(
        select payment.amount
        from public.tenant_rent_payments payment
        where payment.id=v_existing.replacement_payment_id),
      'previousAffectedInvoiceOutstanding',
        v_existing.previous_affected_invoice_outstanding,
      'updatedAffectedInvoiceOutstanding',
        v_existing.updated_affected_invoice_outstanding,
      'previousTotalOutstanding',v_existing.previous_total_outstanding,
      'updatedTotalOutstanding',v_existing.updated_total_outstanding,
      'previousAuthorizedCredit',coalesce((
        select (event.detail->>'previousAuthorizedCredit')::numeric
        from public.tenant_billing_events event
        where event.property_id=v_property
          and event.stay_id=v_stay
          and event.event='PAYMENT_CORRECTED'
          and event.detail->>'correctionIdempotencyKey'
            =p_correction_idempotency_key::text
        order by event.created_at desc
        limit 1),0),
      'updatedAuthorizedCredit',coalesce((
        select (event.detail->>'updatedAuthorizedCredit')::numeric
        from public.tenant_billing_events event
        where event.property_id=v_property
          and event.stay_id=v_stay
          and event.event='PAYMENT_CORRECTED'
          and event.detail->>'correctionIdempotencyKey'
            =p_correction_idempotency_key::text
        order by event.created_at desc
        limit 1),0),
      'status','RECOVERED');
  end if;

  if p_correction_idempotency_key is null
    or p_replacement_payment_idempotency_key is null
    or p_expected_amount is null or p_expected_method is null
    or p_expected_received_date is null or p_expected_recorded_at is null
    or p_new_amount is null or p_new_method is null
    or p_expected_preview_fingerprint is null
    or char_length(p_expected_preview_fingerprint)<>32
    or p_new_method not in ('UPI','CASH','BANK_TRANSFER','CARD','OTHER')
    or p_new_received_date is null
    or p_reason is null
    or p_reason not in (
      'AMOUNT_ERROR','PAYMENT_METHOD_ERROR','RECEIVED_DATE_ERROR',
      'REFERENCE_OR_NOTES_ERROR','PAYMENT_PROOF_REPLACEMENT','OTHER')
    or char_length(btrim(coalesce(p_explanation,''))) not between 3 and 500
    or char_length(coalesce(p_new_reference,''))>120
    or char_length(coalesce(p_new_notes,''))>500 then
    raise exception 'Invalid payment correction request';
  end if;
  if v_payment.amount is distinct from p_expected_amount
    or v_payment.method is distinct from p_expected_method
    or v_payment.received_date is distinct from p_expected_received_date
    or v_payment.reference is distinct from p_expected_reference
    or v_payment.notes is distinct from p_expected_notes
    or v_payment.recorded_at is distinct from p_expected_recorded_at
    or v_payment.media_id is distinct from p_expected_media_id then
    raise exception 'Payment data has changed. Refresh the history and review the current payment';
  end if;
  if v_payment.reversed_at is not null or exists(
    select 1 from public.tenant_payment_corrections correction
    where correction.previous_payment_id=p_payment_id
  ) then
    raise exception 'This payment is no longer current. Refresh the history before correcting it';
  end if;
  if p_new_received_date>timezone('Asia/Kolkata',now())::date
    or p_new_amount<=0 or p_new_amount<>round(p_new_amount,2) then
    raise exception 'Select a valid corrected amount and received date';
  end if;

  select coalesce(
    (select correction.logical_payment_id
      from public.tenant_payment_corrections correction
      where correction.replacement_payment_id=p_payment_id
      order by correction.edited_at,correction.id limit 1),
    (select correction.logical_payment_id
      from public.tenant_payment_corrections correction
      where correction.previous_payment_id=p_payment_id
      order by correction.edited_at,correction.id limit 1),
    p_payment_id)
  into v_root_payment;
  if not exists(
    select 1 from public.tenant_rent_payments root_payment
    where root_payment.id=v_root_payment
      and root_payment.property_id=v_property
      and root_payment.stay_id=v_stay
  ) then
    raise exception 'Logical root payment does not belong to this property and stay';
  end if;
  v_invoice_ids:=public._rent_payment_correction_invoice_scope_v1(
    p_payment_id,v_property,v_stay);

  perform 1
  from public.tenant_payment_allocations allocation
  where allocation.payment_id=v_root_payment
     or allocation.payment_id in (
       select correction.previous_payment_id
       from public.tenant_payment_corrections correction
       where correction.logical_payment_id=v_root_payment
         and correction.property_id=v_property
         and correction.stay_id=v_stay
       union
       select correction.replacement_payment_id
       from public.tenant_payment_corrections correction
       where correction.logical_payment_id=v_root_payment
         and correction.property_id=v_property
         and correction.stay_id=v_stay)
  order by allocation.id
  for update of allocation;
  perform 1
  from public.tenant_rent_invoices invoice
  where invoice.id=any(v_invoice_ids)
    and invoice.stay_id=v_stay
    and invoice.property_id=v_property
    and invoice.lifecycle_status='ISSUED'
  order by invoice.period_start,invoice.id
  for update;
  perform 1
  from public.tenant_rent_credit_events credit
  where credit.property_id=v_property
    and credit.stay_id=v_stay
    and (credit.payment_id=v_root_payment or credit.payment_id in (
      select correction.previous_payment_id
      from public.tenant_payment_corrections correction
      where correction.logical_payment_id=v_root_payment
        and correction.property_id=v_property
        and correction.stay_id=v_stay
      union
      select correction.replacement_payment_id
      from public.tenant_payment_corrections correction
      where correction.logical_payment_id=v_root_payment
        and correction.property_id=v_property
        and correction.stay_id=v_stay))
  order by credit.id
  for update;

  v_preview:=public.rent_payment_correction_preview_v1(
    p_payment_id,p_new_amount);
  if p_expected_preview_fingerprint is distinct from
      (v_preview->>'previewFingerprint') then
    raise exception 'Payment correction preview is stale. Refresh and review the updated allocations and credit';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'invoiceId',invoice.id,
    'invoiceNumber',invoice.invoice_number,
    'periodStart',invoice.period_start,
    'periodEnd',invoice.period_end,
    'amount',allocation.amount
  ) order by invoice.period_start,invoice.id),'[]'::jsonb)
  into v_previous_allocations
  from public.tenant_payment_allocations allocation
  join public.tenant_rent_invoices invoice
    on invoice.id=allocation.invoice_id
  where allocation.payment_id=p_payment_id;

  v_payment_idempotency_key:=
    'correction-payment:'||p_replacement_payment_idempotency_key::text;
  if exists(
    select 1 from public.tenant_rent_payments payment
    where payment.stay_id=v_stay
      and payment.idempotency_key=v_payment_idempotency_key
  ) then
    raise exception 'Correction payment key is already in use; refresh and retry with new keys';
  end if;
  v_payment_payload:=jsonb_build_object(
    'stayId',v_stay,
    'invoiceIds',to_jsonb(v_invoice_ids),
    'amount',p_new_amount,
    'method',p_new_method,
    'receivedDate',p_new_received_date,
    'reference',p_new_reference,
    'notes',p_new_notes,
    'mediaId',p_replacement_media_id);
  v_replacement_receipt:=
    concat('PG-RCP-',nextval('public.rent_receipt_seq')::text);
  insert into public.tenant_rent_payments(
    property_id,stay_id,amount,method,received_date,reference,notes,
    receipt_number,idempotency_key,idempotency_payload,media_id,recorded_by)
  values(
    v_property,v_stay,p_new_amount,p_new_method,p_new_received_date,
    p_new_reference,p_new_notes,v_replacement_receipt,
    v_payment_idempotency_key,v_payment_payload,p_replacement_media_id,
    auth.uid())
  returning id into v_replacement_payment;

  insert into public.tenant_payment_allocations(payment_id,invoice_id,amount)
  select v_replacement_payment,
    (item.value->>'invoiceId')::uuid,
    (item.value->>'amount')::numeric(12,2)
  from jsonb_array_elements(v_preview->'allocations') item(value)
  where (item.value->>'amount')::numeric>0
  order by (item.value->>'periodStart')::date,
    (item.value->>'invoiceId')::uuid;
  insert into public.tenant_billing_events(
    property_id,stay_id,actor_id,event,detail)
  values(
    v_property,v_stay,auth.uid(),'PAYMENT_RECORDED',
    jsonb_build_object(
      'paymentId',v_replacement_payment,
      'amount',p_new_amount,
      'receiptNumber',v_replacement_receipt));

  select * into v_replacement_record
  from public.tenant_rent_payments payment
  where payment.id=v_replacement_payment
  for update;
  select coalesce(jsonb_agg(jsonb_build_object(
    'invoiceId',invoice.id,
    'invoiceNumber',invoice.invoice_number,
    'periodStart',invoice.period_start,
    'periodEnd',invoice.period_end,
    'amount',allocation.amount
  ) order by invoice.period_start,invoice.id),'[]'::jsonb)
  into v_updated_allocations
  from public.tenant_payment_allocations allocation
  join public.tenant_rent_invoices invoice
    on invoice.id=allocation.invoice_id
  where allocation.payment_id=v_replacement_payment;
  if v_updated_allocations is distinct from v_preview->'allocations' then
    raise exception 'Replacement allocations differ from the correction preview';
  end if;

  select coalesce(v_payment.media_id,(
    select correction.updated_media_id
    from public.tenant_payment_corrections correction
    where correction.replacement_payment_id=p_payment_id
    order by correction.edited_at desc,correction.id desc limit 1))
  into v_previous_effective_media;
  v_updated_media:=coalesce(p_replacement_media_id,v_previous_effective_media);

  insert into public.tenant_payment_corrections(
    property_id,stay_id,logical_payment_id,
    previous_payment_id,replacement_payment_id,
    previous_media_id,updated_media_id,
    correction_idempotency_key,replacement_payment_idempotency_key,
    idempotency_payload,previous_values,updated_values,
    previous_allocations,updated_allocations,
    previous_affected_invoice_outstanding,updated_affected_invoice_outstanding,
    previous_total_outstanding,updated_total_outstanding,
    correction_reason,explanation,edited_by)
  values(
    v_property,v_stay,v_root_payment,p_payment_id,v_replacement_payment,
    v_previous_effective_media,v_updated_media,
    p_correction_idempotency_key,v_payment_idempotency_key,v_payload,
    jsonb_build_object(
      'amount',v_payment.amount,'method',v_payment.method,
      'receivedDate',v_payment.received_date,'reference',v_payment.reference,
      'notes',v_payment.notes,'receiptNumber',v_payment.receipt_number,
      'recordedAt',v_payment.recorded_at,'recordedBy',v_payment.recorded_by,
      'mediaId',v_previous_effective_media),
    jsonb_build_object(
      'amount',p_new_amount,'method',p_new_method,
      'receivedDate',p_new_received_date,'reference',p_new_reference,
      'notes',p_new_notes,'receiptNumber',v_replacement_record.receipt_number,
      'recordedAt',v_replacement_record.recorded_at,
      'recordedBy',v_replacement_record.recorded_by,'mediaId',v_updated_media),
    v_previous_allocations,v_updated_allocations,
    (v_preview->>'previousAffectedInvoiceOutstanding')::numeric,
    (v_preview->>'updatedAffectedInvoiceOutstanding')::numeric,
    (v_preview->>'previousTotalOutstanding')::numeric,
    (v_preview->>'updatedTotalOutstanding')::numeric,
    p_reason,btrim(p_explanation),auth.uid())
  returning id into v_correction_id;

  select coalesce(sum(transferred.amount),0)::numeric(12,2)
  into v_transferred_credit
  from public.tenant_rent_credit_events transferred
  join public.tenant_rent_credit_events source
    on source.id=transferred.source_credit_event_id
   and source.event_type='RELEASED'
  where transferred.property_id=v_property
    and transferred.stay_id=v_stay
    and transferred.payment_id=v_replacement_payment
    and transferred.event_type='RELEASED'
    and source.payment_id=p_payment_id
    and transferred.idempotency_key=
      'transfer-credit:'||v_correction_id::text||':'||source.id::text;
  if v_transferred_credit is distinct from
      (v_preview->>'updatedAuthorizedCredit')::numeric(12,2) then
    raise exception 'Transferred authorized credit differs from the correction preview';
  end if;

  v_reverse_result:=public.rent_reverse_payment_v1(
    p_payment_id,left('Payment corrected: '||p_reason,500));
  if v_reverse_result->>'status' is distinct from 'REVERSED' then
    raise exception 'Original payment was not reversed; no correction was recorded';
  end if;

  select coalesce(sum(greatest(
    0,invoice.invoice_amount-coalesce(active.total_paid,0))),0)::numeric(12,2)
  into v_actual_total_outstanding
  from public.tenant_rent_invoices invoice
  left join lateral (
    select sum(allocation.amount) as total_paid
    from public.tenant_payment_allocations allocation
    join public.tenant_rent_payments payment
      on payment.id=allocation.payment_id
    where allocation.invoice_id=invoice.id
      and payment.reversed_at is null
      and payment.property_id=invoice.property_id
      and payment.stay_id=invoice.stay_id
  ) active on true
  where invoice.property_id=v_property
    and invoice.stay_id=v_stay
    and invoice.lifecycle_status='ISSUED';
  if v_actual_total_outstanding is distinct from
      (v_preview->>'updatedTotalOutstanding')::numeric then
    raise exception 'Updated outstanding differs from the correction preview';
  end if;

  insert into public.tenant_billing_events(
    property_id,stay_id,actor_id,event,detail)
  values(
    v_property,v_stay,auth.uid(),'PAYMENT_CORRECTED',
    jsonb_build_object(
      'correctionIdempotencyKey',p_correction_idempotency_key,
      'previousPaymentId',p_payment_id,
      'replacementPaymentId',v_replacement_payment,
      'previousReceiptNumber',v_payment.receipt_number,
      'replacementReceiptNumber',v_replacement_record.receipt_number,
      'previousAuthorizedCredit',v_preview->'previousAuthorizedCredit',
      'updatedAuthorizedCredit',v_preview->'updatedAuthorizedCredit',
      'reason',p_reason));

  return jsonb_build_object(
    'correctionId',(
      select correction.id
      from public.tenant_payment_corrections correction
      where correction.replacement_payment_id=v_replacement_payment),
    'previousPaymentId',p_payment_id,
    'paymentId',v_replacement_payment,
    'receiptNumber',v_replacement_record.receipt_number,
    'amount',p_new_amount,
    'status','CORRECTED',
    'previousAffectedInvoiceOutstanding',
      v_preview->'previousAffectedInvoiceOutstanding',
    'updatedAffectedInvoiceOutstanding',
      v_preview->'updatedAffectedInvoiceOutstanding',
    'previousTotalOutstanding',v_preview->'previousTotalOutstanding',
    'updatedTotalOutstanding',v_preview->'updatedTotalOutstanding',
    'previousAuthorizedCredit',v_preview->'previousAuthorizedCredit',
    'updatedAuthorizedCredit',v_preview->'updatedAuthorizedCredit');
end
$$;
revoke all on function public.rent_payment_correct_v1(
  uuid,numeric,text,date,text,text,timestamptz,uuid,numeric,text,date,text,text,
  uuid,text,text,uuid,uuid,text) from public,anon;
grant execute on function public.rent_payment_correct_v1(
  uuid,numeric,text,date,text,text,timestamptz,uuid,numeric,text,date,text,text,
  uuid,text,text,uuid,uuid,text) to authenticated,service_role;
create or replace function public.owner_preview_rental_modification_v1(
  p_stay_id uuid,
  p_target_stay_type text,
  p_agreed_rent numeric,
  p_effective_date date default null,
  p_daily_stay_days integer default 1,
  p_daily_deadline_policy text default null,
  p_daily_deadline_date date default null,
  p_grace_days integer default null,
  p_collection_day integer default null,
  p_owner_notes text default null
) returns jsonb
language plpgsql
stable
security definer
set search_path=pg_catalog,public,auth
as $$
declare
  v_stay public.tenant_stays%rowtype;
  v_agreement public.tenant_billing_agreements%rowtype;
  v_invoice public.tenant_rent_invoices%rowtype;
  v_current_invoice_count integer;
  v_stay_allocated numeric(12,2):=0;
  v_invoice_allocated numeric(12,2):=0;
  v_original_aggregate_outstanding numeric(12,2):=0;
  v_original_current_outstanding numeric(12,2):=0;
  v_other_outstanding numeric(12,2):=0;
  v_received numeric(12,2):=0;
  v_available_credit numeric(12,2):=0;
  v_new_amount numeric(12,2):=0;
  v_outstanding numeric(12,2):=0;
  v_historical_outstanding numeric(12,2):=0;
  v_released numeric(12,2):=0;
  v_base numeric(12,2);
  v_discount numeric(12,2);
  v_additional numeric(12,2);
  v_today date:=timezone('Asia/Kolkata',now())::date;
  v_effective date;
  v_target_base numeric(12,2);
  v_target_pricing_source text;
  v_bed_id uuid;
  v_room_id uuid;
  v_room_label text;
  v_bed_label text;
  v_settlement jsonb;
  v_proposed jsonb;
  v_current_stay jsonb;
  v_preview_fingerprint text;
  v_period_start date;
  v_period_end date;
  v_period_days integer;
  v_period_amount numeric(12,2);
  v_period_type text;
  v_target_model text;
  v_target_anchor integer;
  v_target_proration text;
  v_target_collection_day integer;
  v_target_grace_days integer;
  v_target_deadline_policy text;
  v_target_deadline_date date;
  v_settings_grace_days integer;
  v_settings_fixed_billing_day integer;
  v_settings_daily_deadline_policy text;
  v_settings_daily_deadline_date date;
  v_daily_calculation jsonb;
begin
  if p_target_stay_type is null
    or p_target_stay_type not in ('DAILY','MONTHLY')
    or p_agreed_rent is null
    or p_agreed_rent::text in ('NaN','Infinity','-Infinity')
    or p_agreed_rent<0
    or p_agreed_rent<>round(p_agreed_rent,2) then
    raise exception 'Invalid rental modification';
  end if;

  select * into v_stay
  from public.tenant_stays
  where id=p_stay_id and status='ACTIVE';
  if not found or public._rent_owner_authorized(v_stay.property_id) is distinct from true then
    raise exception 'Active tenant stay not found or owner access required'
      using errcode='42501';
  end if;

  select * into v_agreement
  from public.tenant_billing_agreements
  where stay_id=v_stay.id
    and property_id=v_stay.property_id
    and status='ACTIVE';
  if not found then
    raise exception 'An active billing agreement is required';
  end if;
  if (v_stay.stay_type='DAILY' and v_agreement.billing_model<>'DAILY')
    or (v_stay.stay_type='MONTHLY'
      and v_agreement.billing_model='DAILY') then
    raise exception 'Stay type and active billing agreement do not match';
  end if;

  select coalesce(sum(p.amount),0)::numeric(12,2) into v_received
  from public.tenant_rent_payments p
  where p.stay_id=v_stay.id
    and p.reversed_at is null;
  select coalesce(sum(a.amount),0)::numeric(12,2) into v_stay_allocated
  from public.tenant_payment_allocations a
  join public.tenant_rent_payments p on p.id=a.payment_id
  where p.stay_id=v_stay.id
    and p.reversed_at is null;
  select coalesce(sum(greatest(0,i.invoice_amount-coalesce(paid.amount,0))),0)::numeric(12,2)
  into v_historical_outstanding
  from public.tenant_rent_invoices i
  left join lateral (
    select sum(a.amount) amount
    from public.tenant_payment_allocations a
    join public.tenant_rent_payments p on p.id=a.payment_id
    where a.invoice_id=i.id
      and p.reversed_at is null
  ) paid on true
  where i.stay_id=v_stay.id
    and i.lifecycle_status='ISSUED'
    and i.period_end<=v_today;

  if p_target_stay_type=v_stay.stay_type then
    v_effective:=v_today;
    v_base:=v_stay.base_rent;
    v_discount:=greatest(0,v_base-round(p_agreed_rent,2));
    v_additional:=greatest(0,round(p_agreed_rent,2)-v_base);

    select count(*) into v_current_invoice_count
    from public.tenant_rent_invoices i
    where i.stay_id=v_stay.id
      and i.lifecycle_status='ISSUED'
      and i.period_start<=v_effective
      and i.period_end>v_effective;
    if v_current_invoice_count>1 then
      raise exception 'More than one issued invoice covers the effective date';
    end if;

    select * into v_invoice
    from public.tenant_rent_invoices i
    where i.stay_id=v_stay.id
      and i.lifecycle_status='ISSUED'
      and i.period_start<=v_effective
      and i.period_end>v_effective
    order by i.period_start desc
    limit 1;

    if found then
      select coalesce(sum(a.amount),0)::numeric(12,2)
        into v_invoice_allocated
      from public.tenant_payment_allocations a
      join public.tenant_rent_payments p on p.id=a.payment_id
      where a.invoice_id=v_invoice.id
        and p.reversed_at is null;

      if v_invoice.billing_model='DAILY' then
        v_daily_calculation:=public._rent_daily_invoice_calculation_v1(
          v_invoice.id,v_effective,round(p_agreed_rent,2));
        v_new_amount:=(v_daily_calculation->>'revisedAmount')::numeric;
      elsif v_invoice.invoice_type='MONTHLY_FULL' then
        v_new_amount:=round(p_agreed_rent,2);
      elsif v_invoice.invoice_type='MONTHLY_PRORATED' then
        if v_agreement.proration_method='STANDARD_30' then
          v_new_amount:=round(
            p_agreed_rent*v_invoice.chargeable_days/30,2);
        elsif v_agreement.proration_method='ACTUAL_CALENDAR' then
          v_new_amount:=public._rent_actual_proration(
            p_agreed_rent,v_invoice.period_start,v_invoice.period_end);
        else
          raise exception 'Monthly invoice proration method is invalid';
        end if;
      else
        raise exception 'Issued invoice type is incompatible';
      end if;
      v_released:=greatest(0,v_invoice_allocated-v_new_amount);
      v_original_current_outstanding:=greatest(0,
        v_invoice.invoice_amount-v_invoice_allocated);
      v_outstanding:=greatest(0,v_new_amount-v_invoice_allocated);
    else
      v_new_amount:=0;
      v_outstanding:=0;
    end if;

    select coalesce(sum(greatest(0,i.invoice_amount-coalesce(paid.amount,0))),0)::numeric(12,2)
    into v_original_aggregate_outstanding
    from public.tenant_rent_invoices i
    left join lateral (
      select sum(a.amount) amount
      from public.tenant_payment_allocations a
      join public.tenant_rent_payments p on p.id=a.payment_id
      where a.invoice_id=i.id
        and p.reversed_at is null
    ) paid on true
    where i.stay_id=v_stay.id
      and i.lifecycle_status='ISSUED';
    select coalesce(sum(greatest(0,i.invoice_amount-coalesce(paid.amount,0))),0)::numeric(12,2)
    into v_other_outstanding
    from public.tenant_rent_invoices i
    left join lateral (
      select sum(a.amount) amount
      from public.tenant_payment_allocations a
      join public.tenant_rent_payments p on p.id=a.payment_id
      where a.invoice_id=i.id
        and p.reversed_at is null
    ) paid on true
    where i.stay_id=v_stay.id
      and i.lifecycle_status='ISSUED'
      and i.period_end>v_today
      and i.id is distinct from v_invoice.id;

    v_preview_fingerprint:=
      public._rent_rental_modification_fingerprint_v1(
        v_stay.id,v_effective);

    return jsonb_build_object(
      'stayId',v_stay.id,
      'propertyId',v_stay.property_id,
      'sourceStayType',v_stay.stay_type,
      'targetStayType',p_target_stay_type,
      'effectiveDate',v_effective,
      'previewFingerprint',v_preview_fingerprint,
      'currentStay',jsonb_build_object(
        'stayType',v_stay.stay_type,
        'baseRent',v_stay.base_rent,
        'agreedRent',v_stay.agreed_rent,
        'discount',greatest(0,v_stay.base_rent-v_stay.agreed_rent),
        'additionalRent',greatest(0,v_stay.agreed_rent-v_stay.base_rent)),
      'proposedStay',jsonb_build_object(
        'stayType',p_target_stay_type,
        'baseRent',v_base,
        'agreedRent',round(p_agreed_rent,2),
        'discount',v_discount,
        'additionalRent',v_additional,
        'newInvoiceAmount',v_new_amount),
      'settlement',jsonb_build_object(
        'originalInvoiceAmount',coalesce(v_invoice.invoice_amount,0),
        'revisedInvoiceAmount',v_new_amount,
        'actualReceived',v_received,
        'existingAggregateOutstanding',v_original_aggregate_outstanding,
        'originalCurrentInvoiceOutstanding',v_original_current_outstanding,
        'historicalOutstanding',v_historical_outstanding,
        'otherUnchangedInvoiceOutstanding',v_other_outstanding,
        'activeAllocationsBefore',v_invoice_allocated,
        'activeAllocationsAfter',least(v_invoice_allocated,v_new_amount),
        'releasedExcessAllocation',v_released,
        'existingAvailableCredit',greatest(0,v_received-v_stay_allocated),
        'creditAppliedToNewInvoice',0,
        'remainingCredit',v_released,
        'revisedCurrentOutstanding',v_outstanding,
        'newInvoiceOutstanding',0,
        'totalOutstanding',
          v_historical_outstanding+v_outstanding+v_other_outstanding,
        'requiresTenantApproval',false)
    );
  end if;

  v_effective:=coalesce(p_effective_date,v_today);
  if v_effective<v_today
    or v_effective<v_stay.joining_date
    or v_effective<v_agreement.effective_date
    or (v_stay.stay_type='DAILY'
      and (v_stay.planned_checkout is null
        or v_effective>v_stay.planned_checkout)) then
    raise exception 'Conversion effective date is outside the supported stay period';
  end if;

  select x.bed_id into v_bed_id
  from public.tenant_bed_assignments x
  where x.stay_id=v_stay.id
    and x.property_id=v_stay.property_id
    and x.ended_at is null;
  if not found then
    raise exception 'Exactly one active bed assignment is required';
  end if;
  select room.id,bp.room_number,bp.label
    into v_room_id,v_room_label,v_bed_label
  from public._property_bed_pricing bp
  join public.property_rooms room
    on room.id=bp.room_id and room.property_id=bp.property_id
  where bp.id=v_bed_id
    and bp.property_id=v_stay.property_id
    and bp.effective_status='OCCUPIED';
  if not found then
    raise exception 'The assigned bed pricing is unavailable';
  end if;

  select
    case when p_target_stay_type='DAILY'
      then bp.effective_daily_rent
      else bp.effective_monthly_rent end,
    case when p_target_stay_type='DAILY'
      then bp.daily_source
      else bp.monthly_source end
  into v_target_base,v_target_pricing_source
  from public._property_bed_pricing bp
  where bp.id=v_bed_id
    and bp.property_id=v_stay.property_id
    and bp.effective_status='OCCUPIED';
  if not found or v_target_base is null or v_target_base<0 then
    raise exception 'Configured target stay rent is unavailable';
  end if;

  v_target_base:=round(v_target_base,2);
  v_discount:=greatest(0,v_target_base-round(p_agreed_rent,2));
  v_additional:=greatest(0,round(p_agreed_rent,2)-v_target_base);

  v_settlement:=public._conversion_settlement_v1(
    v_stay.id,v_agreement.id,v_effective);
  v_current_stay:=jsonb_build_object(
    'stayType',v_stay.stay_type,
    'joiningDate',v_stay.joining_date,
    'stayTypeEffectiveDate',v_stay.stay_type_effective_date,
    'days',v_stay.days,
    'plannedCheckout',v_stay.planned_checkout,
    'billingModel',v_agreement.billing_model,
    'billingStartDate',v_agreement.billing_start_date,
    'effectiveDate',v_agreement.effective_date,
    'anchorDay',v_agreement.anchor_day,
    'agreedRent',v_agreement.agreed_rent,
    'baseRent',v_stay.base_rent,
    'discount',v_stay.discount,
    'graceDays',v_agreement.grace_days,
    'prorationMethod',v_agreement.proration_method,
    'deadlinePolicy',v_agreement.deadline_policy,
    'deadlineDate',v_agreement.deadline_date,
    'collectionDay',v_agreement.collection_day,
    'securityDeposit',v_stay.security_deposit,
    'outstandingBalance',
      coalesce((v_settlement->>'outstandingBefore')::numeric,0),
    'room',v_room_label,
    'roomId',v_room_id,
    'bed',v_bed_label,
    'bedId',v_bed_id,
    'sourceAgreementId',v_agreement.id);

  if p_target_stay_type='DAILY' then
    if p_daily_stay_days is null
      or p_daily_stay_days not between 1 and 3650 then
      raise exception 'Daily stay duration must be between 1 and 3650';
    end if;
    v_period_amount:=round(p_agreed_rent*p_daily_stay_days,2);
    v_period_start:=v_effective;
    v_period_end:=v_effective+p_daily_stay_days;
  else
    select
      case when s.monthly_model='FIXED_DATE'
        then 'MONTHLY_FIXED_DATE'
        else 'MONTHLY_JOINING_DATE' end,
      case when s.monthly_model='FIXED_DATE'
        then s.fixed_billing_day
        else extract(day from v_effective)::integer end,
      s.proration_method,
      s.grace_days,
      s.fixed_billing_day,
      s.daily_deadline_policy,
      s.daily_deadline_date
    into v_target_model,v_target_anchor,v_target_proration,
      v_settings_grace_days,v_settings_fixed_billing_day,
      v_settings_daily_deadline_policy,v_settings_daily_deadline_date
    from public.property_billing_settings s
    where s.property_id=v_stay.property_id;
    v_target_model:=coalesce(v_target_model,
      case when v_agreement.billing_model='MONTHLY_FIXED_DATE'
        then 'MONTHLY_FIXED_DATE'
        else 'MONTHLY_JOINING_DATE' end);
    v_target_anchor:=coalesce(v_target_anchor,
      case when v_target_model='MONTHLY_FIXED_DATE'
        then coalesce(v_agreement.anchor_day,extract(day from v_effective)::integer)
        else extract(day from v_effective)::integer end);
    v_target_proration:=coalesce(v_target_proration,
      v_agreement.proration_method,'ACTUAL_CALENDAR');

    select *
    into v_period_start,v_period_end,v_period_days,v_period_amount,v_period_type
    from public._rent_first_invoice_period(
      v_target_model,
      v_target_anchor,
      v_target_proration,
      v_effective,
      round(p_agreed_rent,2),
      null::date)
    as calculated_period(
      period_start date,
      period_end date,
      chargeable_days integer,
      amount numeric,
      invoice_type text);
  end if;

  v_target_grace_days:=coalesce(
    p_grace_days,v_settings_grace_days,v_agreement.grace_days,5);
  if v_target_grace_days not between 0 and 31 then
    raise exception 'Grace days must be between 0 and 31';
  end if;
  if p_target_stay_type='MONTHLY' then
    v_target_collection_day:=coalesce(
      p_collection_day,v_settings_fixed_billing_day,v_target_anchor);
    if v_target_collection_day not between 1 and 31 then
      raise exception 'Monthly collection day must be between 1 and 31';
    end if;
    v_target_deadline_policy:=coalesce(
      v_settings_daily_deadline_policy,v_agreement.deadline_policy,
      'JOINING_DATE');
    v_target_deadline_date:=coalesce(
      v_settings_daily_deadline_date,v_agreement.deadline_date);
  else
    v_target_deadline_policy:=coalesce(
      p_daily_deadline_policy,v_settings_daily_deadline_policy,
      v_agreement.deadline_policy,'JOINING_DATE');
    v_target_deadline_date:=coalesce(
      p_daily_deadline_date,v_settings_daily_deadline_date,
      v_agreement.deadline_date);
    if v_target_deadline_policy not in (
      'JOINING_DATE','CHECKOUT_DATE','CUSTOM_DATE') then
      raise exception 'A valid daily payment deadline policy is required';
    end if;
    if v_target_deadline_policy='CUSTOM_DATE'
      and (v_target_deadline_date is null
        or v_target_deadline_date<v_effective
        or v_target_deadline_date>v_period_end) then
      raise exception 'A valid daily rent collection date is required';
    end if;
  end if;

  v_released:=coalesce((v_settlement->>'releasedExcessAllocation')::numeric,0);
  v_available_credit:=v_released;
  v_additional:=greatest(0,round(p_agreed_rent,2)-v_target_base);

  v_proposed:=jsonb_build_object(
    'stayType',p_target_stay_type,
    'billingModel',
      case when p_target_stay_type='DAILY'
        then 'DAILY'
        else v_target_model end,
    'anchorDay',
      case when p_target_stay_type='MONTHLY' then v_target_anchor else null end,
    'prorationMethod',
      case when p_target_stay_type='MONTHLY' then v_target_proration else null end,
    'effectiveDate',v_effective,
    'baseRent',v_target_base,
    'agreedRent',round(p_agreed_rent,2),
    'discount',v_discount,
    'additionalRent',v_additional,
    'dailyDurationDays',
      case when p_target_stay_type='DAILY' then p_daily_stay_days else null end,
    'plannedCheckout',
      case when p_target_stay_type='DAILY'
        then v_period_end else null end,
    'monthlyBillingPeriod',
      case when p_target_stay_type='MONTHLY'
        then jsonb_build_object(
          'periodStart',v_period_start,
          'periodEnd',v_period_end,
          'chargeableDays',v_period_days,
          'amount',v_period_amount,
          'invoiceType',v_period_type)
        else null end,
    'newInvoiceAmount',v_period_amount,
    'graceDays',v_target_grace_days,
    'deadlinePolicy',
      v_target_deadline_policy,
    'deadlineDate',
      v_target_deadline_date,
    'collectionDay',
      case when p_target_stay_type='MONTHLY'
        then v_target_collection_day
        else null end,
    'billingStartDate',v_effective,
    'originalDueDate',
      case when p_target_stay_type='MONTHLY'
        then public._rent_anchor_on_or_after(
          v_effective,v_target_collection_day)
        when v_target_deadline_policy='JOINING_DATE' then v_effective
        when v_target_deadline_policy='CHECKOUT_DATE' then v_period_end
        else v_target_deadline_date end,
    'finalPaymentDeadline',
      (case when p_target_stay_type='MONTHLY'
        then public._rent_anchor_on_or_after(
          v_effective,v_target_collection_day)
        when v_target_deadline_policy='JOINING_DATE' then v_effective
        when v_target_deadline_policy='CHECKOUT_DATE' then v_period_end
        else v_target_deadline_date end)+v_target_grace_days,
    'pricingSource',v_target_pricing_source,
    'ownerNotes',nullif(btrim(coalesce(p_owner_notes,'')),''));

  return jsonb_build_object(
    'stayId',v_stay.id,
    'propertyId',v_stay.property_id,
    'sourceStayType',v_stay.stay_type,
    'targetStayType',p_target_stay_type,
    'effectiveDate',v_effective,
    'currentStay',v_current_stay,
    'proposedStay',v_proposed,
    'settlement',v_settlement||
      jsonb_build_object(
        'creditAppliedToNewInvoice',
          least(v_period_amount,
            greatest(0,v_available_credit)),
        'remainingCredit',
          greatest(0,v_available_credit
            -least(v_period_amount,greatest(0,v_available_credit))),
        'newInvoiceOutstanding',
          greatest(0,v_period_amount-
            least(v_period_amount,greatest(0,v_available_credit))),
        'requiresTenantApproval',true),
    'requiresTenantApproval',true
  );
end
$$;
revoke all on function public.owner_preview_rental_modification_v1(
  uuid,text,numeric,date,integer,text,date,integer,integer,text)
  from public,anon,authenticated;
grant execute on function public.owner_preview_rental_modification_v1(
  uuid,text,numeric,date,integer,text,date,integer,integer,text)
  to authenticated;

-- Replace conversion settlement while preserving completed historical invoices.
create or replace function public._conversion_settlement_v1(
  p_stay uuid,
  p_agreement uuid,
  p_date date
) returns jsonb
language plpgsql
stable
security definer
set search_path=pg_catalog,public
as $$
declare
  v_agreement public.tenant_billing_agreements%rowtype;
  v_invoice public.tenant_rent_invoices%rowtype;
  v_allocated numeric(12,2);
  v_revised numeric(12,2);
  v_received numeric(12,2);
  v_active numeric(12,2);
  v_available numeric(12,2);
  v_released numeric(12,2):=0;
  v_historical_outstanding numeric(12,2):=0;
  v_future_outstanding_before numeric(12,2):=0;
  v_overlapping_outstanding numeric(12,2):=0;
  v_plan jsonb:='[]'::jsonb;
  v_fingerprint jsonb:='[]'::jsonb;
  v_settled_segments jsonb;
  v_daily_calculation jsonb;
begin
  select * into v_agreement
  from public.tenant_billing_agreements
  where id=p_agreement
    and stay_id=p_stay
    and status='ACTIVE';
  if not found then
    raise exception 'Active billing agreement not found';
  end if;

  for v_invoice in
    select * from public.tenant_rent_invoices
    where stay_id=p_stay
      and lifecycle_status='ISSUED'
    order by period_start,id
  loop
    v_settled_segments:='[]'::jsonb;
    select coalesce(sum(a.amount),0)::numeric(12,2) into v_allocated
    from public.tenant_payment_allocations a
    join public.tenant_rent_payments p on p.id=a.payment_id
    where a.invoice_id=v_invoice.id
      and p.reversed_at is null;

    if v_invoice.period_end<=p_date then
      v_historical_outstanding:=v_historical_outstanding+
        greatest(0,v_invoice.invoice_amount-v_allocated);
      v_fingerprint:=v_fingerprint||jsonb_build_array(jsonb_build_object(
        'invoiceId',v_invoice.id,
        'invoiceNumber',v_invoice.invoice_number,
        'agreementId',v_invoice.agreement_id,
        'billingModel',v_invoice.billing_model,
        'invoiceType',v_invoice.invoice_type,
        'periodStart',v_invoice.period_start,
        'periodEnd',v_invoice.period_end,
        'chargeableDays',v_invoice.chargeable_days,
        'previousAmount',v_invoice.invoice_amount,
        'revisedAmount',v_invoice.invoice_amount,
        'discountSnapshot',v_invoice.discount_snapshot,
        'agreedRent',v_invoice.agreed_rent,
        'originalDueDate',v_invoice.original_due_date,
        'finalPaymentDeadline',v_invoice.final_payment_deadline,
        'snapshot',v_invoice.calculation_snapshot,
        'rate',v_invoice.agreed_rent));
      continue;
    end if;

    if v_invoice.agreement_id is distinct from v_agreement.id then
      raise exception 'A different agreement has future issued charges; review billing first';
    end if;

    v_future_outstanding_before:=v_future_outstanding_before+
      greatest(0,v_invoice.invoice_amount-v_allocated);
    v_revised:=0;
    if v_invoice.period_start>=p_date then
      v_revised:=0;
    elsif v_invoice.billing_model='DAILY' then
      v_daily_calculation:=public._rent_daily_invoice_calculation_v1(
        v_invoice.id,p_date,null);
      v_revised:=(v_daily_calculation->>'revisedAmount')::numeric;
      v_settled_segments:=v_daily_calculation->'rateSegments';
    elsif v_agreement.proration_method='STANDARD_30' then
      v_revised:=round(
        v_invoice.agreed_rent*(p_date-v_invoice.period_start)/30,2);
    elsif v_agreement.proration_method='ACTUAL_CALENDAR' then
      v_revised:=public._rent_actual_proration(
        v_invoice.agreed_rent,v_invoice.period_start,p_date);
    else
      raise exception 'Unsupported monthly proration policy';
    end if;

    v_released:=v_released+greatest(0,v_allocated-v_revised);
    v_overlapping_outstanding:=v_overlapping_outstanding+
      greatest(0,v_revised-v_allocated);

    v_plan:=v_plan||jsonb_build_array(jsonb_build_object(
      'invoiceId',v_invoice.id,
      'invoiceNumber',v_invoice.invoice_number,
      'periodStart',v_invoice.period_start,
      'periodEnd',v_invoice.period_end,
      'chargeableDays',greatest(0,p_date-v_invoice.period_start),
      'previousAmount',v_invoice.invoice_amount,
      'revisedAmount',v_revised,
      'activeAllocations',v_allocated,
      'void',v_invoice.period_start>=p_date,
      'rateSegments',
        case when v_invoice.billing_model='DAILY'
          then v_settled_segments
          else coalesce(v_invoice.calculation_snapshot->'rateSegments','[]'::jsonb)
        end));
    v_fingerprint:=v_fingerprint||jsonb_build_array(jsonb_build_object(
      'invoiceId',v_invoice.id,
      'invoiceNumber',v_invoice.invoice_number,
      'agreementId',v_invoice.agreement_id,
      'billingModel',v_invoice.billing_model,
      'invoiceType',v_invoice.invoice_type,
      'periodStart',v_invoice.period_start,
      'periodEnd',v_invoice.period_end,
      'chargeableDays',v_invoice.chargeable_days,
      'previousAmount',v_invoice.invoice_amount,
      'revisedAmount',v_revised,
      'discountSnapshot',v_invoice.discount_snapshot,
      'agreedRent',v_invoice.agreed_rent,
      'originalDueDate',v_invoice.original_due_date,
      'finalPaymentDeadline',v_invoice.final_payment_deadline,
      'snapshot',v_invoice.calculation_snapshot,
      'rate',v_invoice.agreed_rent));
  end loop;

  select coalesce(sum(p.amount),0)::numeric(12,2) into v_received
  from public.tenant_rent_payments p
  where p.stay_id=p_stay
    and p.reversed_at is null;
  select coalesce(sum(a.amount),0)::numeric(12,2) into v_active
  from public.tenant_payment_allocations a
  join public.tenant_rent_payments p on p.id=a.payment_id
  where p.stay_id=p_stay
    and p.reversed_at is null;
  v_available:=greatest(0,v_received-v_active)+v_released;

  return jsonb_build_object(
    'invoices',v_plan,
    'fingerprint',v_fingerprint,
    'integrityFingerprint',
      public._rent_rental_modification_fingerprint_v1(p_stay,p_date),
    'actualPayments',v_received,
    'activeAllocationsBefore',v_active,
    'activeAllocationsAfter',
      greatest(0,v_active-v_released),
    'existingAvailableCredit',greatest(0,v_received-v_active),
    'releasedExcessAllocation',v_released,
    'availableCredit',v_available,
    'historicalOutstanding',v_historical_outstanding,
    'revisedCurrentOutstanding',v_overlapping_outstanding,
    'outstandingBefore',
      v_historical_outstanding+v_future_outstanding_before,
    'outstandingAfterSettlement',
      v_historical_outstanding+v_overlapping_outstanding
  );
end
$$;
revoke all on function public._conversion_settlement_v1(uuid,uuid,date)
  from public,anon,authenticated;

create or replace function public._conversion_validate_proposal_v1(p_id uuid)
returns void
language plpgsql
stable
security definer
set search_path=pg_catalog,public
as $$
declare
  r public.tenant_stay_conversion_requests%rowtype;
  s public.tenant_stays%rowtype;
  a public.tenant_billing_agreements%rowtype;
  price numeric;
  pricing_source text;
  current_settlement jsonb;
begin
  select * into strict r
  from public.tenant_stay_conversion_requests
  where id=p_id;
  perform public._conversion_conflicts_v1(r.stay_id);

  if not exists (
    select 1
    from public.properties p
    join public.profiles u on u.id=p.owner_id
    join public.user_roles ur on ur.user_id=u.id and ur.role='OWNER'
    where p.id=r.property_id
      and p.owner_id=r.created_by
      and p.deleted_at is null
      and p.approval_status='APPROVED'
      and u.account_status='ACTIVE'
      and u.registration_status='COMPLETED'
  ) then
    raise exception 'The proposing owner is no longer authorized';
  end if;

  select * into strict s
  from public.tenant_stays
  where id=r.stay_id;
  select * into strict a
  from public.tenant_billing_agreements
  where id=r.source_agreement_id
    and stay_id=r.stay_id
    and status='ACTIVE';
  select
    case when r.target_stay_type='DAILY'
      then p.effective_daily_rent
      else p.effective_monthly_rent end,
    case when r.target_stay_type='DAILY'
      then p.daily_source else p.monthly_source end
  into price,pricing_source
  from public._property_bed_pricing p
  where p.id=(r.source_terms_snapshot->>'bedId')::uuid
    and p.property_id=r.property_id
    and p.effective_status='OCCUPIED';
  if price is distinct from r.new_base_rent
    or pricing_source is distinct from r.proposed_terms_snapshot->>'pricingSource' then
    raise exception 'Configured accommodation pricing changed. Fresh tenant approval is required';
  end if;

  if s.user_id is distinct from r.tenant_user_id
    or s.stay_type is distinct from r.source_stay_type
    or s.joining_date is distinct from
      (r.source_terms_snapshot->>'joiningDate')::date
    or s.stay_type_effective_date is distinct from
      nullif(r.source_terms_snapshot->>'stayTypeEffectiveDate','')::date
    or s.days is distinct from
      nullif(r.source_terms_snapshot->>'days','')::integer
    or s.planned_checkout is distinct from
      nullif(r.source_terms_snapshot->>'plannedCheckout','')::date
    or s.base_rent is distinct from r.old_base_rent
    or s.agreed_rent is distinct from r.old_agreed_rent
    or s.security_deposit is distinct from
      nullif(r.source_terms_snapshot->>'securityDeposit','')::numeric
    or a.billing_model is distinct from
      r.source_terms_snapshot->>'billingModel'
    or a.agreed_rent is distinct from r.old_agreed_rent
    or a.billing_start_date is distinct from
      (r.source_terms_snapshot->>'billingStartDate')::date
    or a.effective_date is distinct from
      (r.source_terms_snapshot->>'effectiveDate')::date
    or a.anchor_day is distinct from
      nullif(r.source_terms_snapshot->>'anchorDay','')::smallint
    or a.grace_days is distinct from
      (r.source_terms_snapshot->>'graceDays')::smallint
    or a.proration_method is distinct from
      r.source_terms_snapshot->>'prorationMethod'
    or a.deadline_policy is distinct from
      r.source_terms_snapshot->>'deadlinePolicy'
    or a.deadline_date is distinct from
      nullif(r.source_terms_snapshot->>'deadlineDate','')::date
    or a.collection_day is distinct from
      nullif(r.source_terms_snapshot->>'collectionDay','')::smallint
    or not exists (
      select 1
      from public.tenant_bed_assignments ba
      where ba.stay_id=r.stay_id
        and ba.property_id=r.property_id
        and ba.ended_at is null
        and ba.bed_id=(r.source_terms_snapshot->>'bedId')::uuid
    ) then
    raise exception 'The source stay or billing terms changed. Fresh tenant approval is required';
  end if;

  current_settlement:=public._conversion_settlement_v1(
    r.stay_id,r.source_agreement_id,r.effective_date);
  if not public._conversion_fingerprint_matches_v1(
    r.settlement_details->'fingerprint',
    current_settlement->'fingerprint') then
    raise exception 'Existing invoice financial terms changed. Fresh tenant approval is required';
  end if;
  if r.settlement_details ? 'integrityFingerprint'
    and r.settlement_details->>'integrityFingerprint'
      is distinct from current_settlement->>'integrityFingerprint' then
    raise exception 'Payment allocations or rental terms changed. Fresh tenant approval is required';
  end if;
end
$$;
revoke all on function public._conversion_validate_proposal_v1(uuid)
  from public,anon,authenticated;

-- Unified conversion request RPC. Legacy Stay Type request RPCs remain intact.
create or replace function public.owner_request_rental_modification_v1(
  p_stay_id uuid,
  p_target_stay_type text,
  p_agreed_rent numeric,
  p_effective_date date,
  p_daily_stay_days integer default 1,
  p_daily_deadline_policy text default null,
  p_daily_deadline_date date default null,
  p_owner_notes text default null,
  p_idempotency_key text default null,
  p_grace_days integer default null,
  p_collection_day integer default null
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $$
declare
  v_stay public.tenant_stays%rowtype;
  v_agreement public.tenant_billing_agreements%rowtype;
  v_preview jsonb;
  v_proposed jsonb;
  v_existing public.tenant_stay_conversion_requests%rowtype;
  v_request_id uuid;
  v_version integer;
  v_payload jsonb;
begin
  if public._stay_conversion_actor_v1('OWNER') is distinct from true
    or p_idempotency_key is null
    or char_length(btrim(p_idempotency_key)) not between 8 and 100
    or nullif(btrim(coalesce(p_owner_notes,'')),'') is null
    or char_length(p_owner_notes)>2000
    or p_stay_id is null
    or p_effective_date is null
    or p_target_stay_type is null
    or p_target_stay_type not in ('DAILY','MONTHLY')
    or p_agreed_rent is null
    or p_agreed_rent::text in ('NaN','Infinity','-Infinity')
    or p_agreed_rent<0
    or p_agreed_rent<>round(p_agreed_rent,2) then
    raise exception 'A valid rental modification request is required'
      using errcode='42501';
  end if;

  select * into v_stay
  from public.tenant_stays
  where id=p_stay_id and status='ACTIVE'
  for update;
  if not found
    or v_stay.user_id is null
    or public._rent_owner_authorized(v_stay.property_id) is distinct from true
    or p_target_stay_type=v_stay.stay_type then
    raise exception 'Active associated tenant stay not found';
  end if;

  select * into v_agreement
  from public.tenant_billing_agreements
  where stay_id=v_stay.id
    and property_id=v_stay.property_id
    and status='ACTIVE'
  for update;
  if not found then
    raise exception 'An active billing agreement is required';
  end if;

  v_payload:=jsonb_build_object(
    'stayId',p_stay_id,
    'targetStayType',p_target_stay_type,
    'agreedRent',round(p_agreed_rent,2),
    'effectiveDate',p_effective_date,
    'dailyStayDays',p_daily_stay_days,
    'dailyDeadlinePolicy',p_daily_deadline_policy,
    'dailyDeadlineDate',p_daily_deadline_date,
    'graceDays',p_grace_days,
    'collectionDay',p_collection_day,
    'ownerNotes',btrim(p_owner_notes));

  select * into v_existing
  from public.tenant_stay_conversion_requests
  where stay_id=p_stay_id
    and idempotency_key=btrim(p_idempotency_key)
  for update;
  if found then
    if v_existing.proposed_terms_snapshot->'requestPayload'
      is distinct from v_payload then
      raise exception 'Idempotency key reused with different rental modification terms';
    end if;
    return jsonb_build_object(
      'requestId',v_existing.id,
      'status',v_existing.status,
      'requestVersion',v_existing.request_version,
      'idempotent',true);
  end if;

  v_preview:=public.owner_preview_rental_modification_v1(
    p_stay_id,p_target_stay_type,p_agreed_rent,p_effective_date,
    p_daily_stay_days,p_daily_deadline_policy,p_daily_deadline_date,
    p_grace_days,p_collection_day,p_owner_notes);
  v_proposed:=coalesce(v_preview->'proposedStay','{}'::jsonb)
    ||jsonb_build_object('requestPayload',v_payload);

  if exists (
    select 1
    from public.tenant_stay_conversion_requests
    where stay_id=p_stay_id
      and status='ACCEPTED'
  ) then
    raise exception 'An accepted conversion is scheduled. Cancel it before proposing new terms';
  end if;

  update public.tenant_stay_conversion_requests
  set status='SUPERSEDED',
      updated_at=now(),
      conversion_history=conversion_history||jsonb_build_array(jsonb_build_object(
        'event','SUPERSEDED',
        'detail',jsonb_build_object('supersededByNewProposal',true),
        'createdAt',now()))
  where stay_id=p_stay_id
    and status='PENDING_TENANT';

  select coalesce(max(request_version),0)+1 into v_version
  from public.tenant_stay_conversion_requests
  where stay_id=p_stay_id;

  insert into public.tenant_stay_conversion_requests(
    stay_id,property_id,tenant_user_id,
    source_stay_type,target_stay_type,source_agreement_id,
    effective_date,request_version,status,
    old_stay_type,new_stay_type,
    old_base_rent,old_agreed_rent,old_discount,
    new_base_rent,new_agreed_rent,new_discount,
    old_billing_terms,new_billing_terms,
    collection_date,collection_day,daily_stay_duration,planned_checkout,
    grace_days,financial_preview,settlement_details,owner_notes,
    source_terms_snapshot,proposed_terms_snapshot,
    idempotency_key,created_by,conversion_history
  )
  values(
    v_stay.id,v_stay.property_id,v_stay.user_id,
    v_stay.stay_type,p_target_stay_type,v_agreement.id,
    (v_preview->>'effectiveDate')::date,v_version,'PENDING_TENANT',
    v_stay.stay_type,p_target_stay_type,
    v_stay.base_rent,v_stay.agreed_rent,
      greatest(0,v_stay.base_rent-v_stay.agreed_rent),
    (v_proposed->>'baseRent')::numeric,
      round(p_agreed_rent,2),
      greatest(0,(v_proposed->>'baseRent')::numeric-round(p_agreed_rent,2)),
    v_preview->'currentStay',v_proposed,
    coalesce((v_proposed->>'originalDueDate')::date,
      (v_preview->>'effectiveDate')::date),
    nullif(v_proposed->>'collectionDay','')::smallint,
    nullif(v_proposed->>'dailyDurationDays','')::integer,
    nullif(v_proposed->>'plannedCheckout','')::date,
    coalesce((v_proposed->>'graceDays')::smallint,v_agreement.grace_days,5),
    v_proposed,v_preview->'settlement',
    btrim(p_owner_notes),
    v_preview->'currentStay',v_proposed,
    btrim(p_idempotency_key),auth.uid(),
    jsonb_build_array(jsonb_build_object(
      'event','REQUESTED',
      'detail',jsonb_build_object(
        'requestVersion',v_version,
        'sourceStayType',v_stay.stay_type,
        'targetStayType',p_target_stay_type,
        'effectiveDate',v_preview->>'effectiveDate',
        'agreedRent',round(p_agreed_rent,2)),
      'createdAt',now())))
  returning id into v_request_id;

  perform public._stay_conversion_notify_v1(
    v_stay.user_id,'TENANT',v_request_id,'REQUESTED',
    'Your owner proposed a '||v_stay.stay_type||' -> '||p_target_stay_type||
      ' stay change with revised rent. Review and respond.',
    '/tenant/requests/stay-conversion/'||v_request_id);

  return jsonb_build_object(
    'requestId',v_request_id,
    'status','PENDING_TENANT',
    'requestVersion',v_version,
    'idempotent',false);
end
$$;
revoke all on function public.owner_request_rental_modification_v1(
  uuid,text,numeric,date,integer,text,date,text,text,integer,integer)
  from public,anon,authenticated;
grant execute on function public.owner_request_rental_modification_v1(
  uuid,text,numeric,date,integer,text,date,text,text,integer,integer)
  to authenticated;

-- Replace scheduled conversion execution. It preserves status, consent,
-- fingerprint, reservation, audit and notification safeguards.
create or replace function public._stay_conversion_execute_one_v1(
  p_request_id uuid
) returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public,auth
as $$
declare
  r public.tenant_stay_conversion_requests%rowtype;
  s public.tenant_stays%rowtype;
  a public.tenant_billing_agreements%rowtype;
  prop public.properties%rowtype;
  settlement jsonb;
  item jsonb;
  previous_invoice jsonb;
  target_terms jsonb;
  target_model text;
  anchor integer;
  proration text;
  deadline_policy text;
  deadline_date date;
  rent numeric(12,2);
  discount numeric(12,2);
  grace integer;
  due_date date;
  deadline date;
  start_date date;
  end_date date;
  chargeable_days integer;
  amount numeric(12,2);
  invoice_type text;
  v_invoice_number text;
  v_invoice_id uuid;
  v_credit_applied numeric(12,2):=0;
  v_credit_remaining numeric(12,2):=0;
  today date:=timezone('Asia/Kolkata',now())::date;
begin
  select * into r
  from public.tenant_stay_conversion_requests
  where id=p_request_id;
  if not found then
    return jsonb_build_object('skipped',true);
  end if;

  perform 1 from public.properties where id=r.property_id for update;
  select * into s
  from public.tenant_stays
  where id=r.stay_id and property_id=r.property_id
  for update;
  select * into r
  from public.tenant_stay_conversion_requests
  where id=p_request_id
  for update;

  if r.status='EXECUTED' then
    return r.execution_details||
      jsonb_build_object('requestId',r.id,'status',r.status);
  end if;
  if r.status<> 'ACCEPTED' or r.effective_date>today then
    return jsonb_build_object('skipped',true);
  end if;
  if r.effective_date<>today then
    raise exception 'Scheduled conversion date was missed. Fresh terms and tenant approval are required';
  end if;
  if r.tenant_consented_by is distinct from r.tenant_user_id
    or r.consent_version is distinct from r.request_version then
    raise exception 'Current tenant approval is required';
  end if;

  perform 1 from public.tenant_billing_agreements
  where id=r.source_agreement_id and stay_id=s.id
  for update;
  perform 1 from public.tenant_bed_assignments
  where stay_id=s.id
    and property_id=s.property_id
    and ended_at is null
  for update;
  perform public._conversion_validate_proposal_v1(r.id);

  if s.status<> 'ACTIVE'
    or s.stay_type<>r.source_stay_type
    or s.user_id<>r.tenant_user_id then
    raise exception 'Accepted conversion no longer matches an active tenant stay';
  end if;

  select * into a
  from public.tenant_billing_agreements
  where id=r.source_agreement_id
    and stay_id=s.id
    and property_id=s.property_id
    and status='ACTIVE'
  for update;
  if not found then
    raise exception 'The approved billing agreement is no longer active';
  end if;

  select * into prop
  from public.properties
  where id=s.property_id;
  if prop.owner_id is distinct from r.created_by
    or public._rent_owner_authorized_actor(s.property_id,r.created_by)
      is distinct from true then
    raise exception 'Approved conversion owner is no longer authorized';
  end if;

  perform public._conversion_conflicts_v1(s.id);
  settlement:=public._conversion_settlement_v1(s.id,a.id,r.effective_date);
  if not public._conversion_fingerprint_matches_v1(
    r.settlement_details->'fingerprint',
    settlement->'fingerprint') then
    raise exception 'Old-period invoice terms changed. Fresh tenant approval is required';
  end if;
  if r.settlement_details ? 'integrityFingerprint'
    and r.settlement_details->>'integrityFingerprint'
      is distinct from settlement->>'integrityFingerprint' then
    raise exception 'Payment allocations or rental terms changed. Fresh tenant approval is required';
  end if;

  perform 1
  from public.tenant_rent_payments payment
  where payment.stay_id=s.id and payment.property_id=s.property_id
  order by payment.id
  for update;
  perform 1
  from public.tenant_payment_allocations allocation
  join public.tenant_rent_invoices invoice
    on invoice.id=allocation.invoice_id
  where invoice.stay_id=s.id
    and invoice.property_id=s.property_id
    and invoice.lifecycle_status='ISSUED'
  order by allocation.id
  for update of allocation;
  perform 1
  from public.tenant_rent_invoices invoice
  where invoice.stay_id=s.id
    and invoice.property_id=s.property_id
    and invoice.lifecycle_status='ISSUED'
  order by invoice.period_start,invoice.id
  for update;

  for item in select value from jsonb_array_elements(settlement->'invoices')
  loop
    select to_jsonb(i) into previous_invoice
    from public.tenant_rent_invoices i
    where i.id=(item->>'invoiceId')::uuid
    for update;

    perform public._rent_release_invoice_excess_allocations_v1(
      (item->>'invoiceId')::uuid,
      (item->>'revisedAmount')::numeric,
      'stay-conversion:'||r.id::text,
      'Stay type conversion settlement',
      r.created_by,r.tenant_user_id,'SYSTEM',r.effective_date);

    if (item->>'void')::boolean then
      update public.tenant_rent_invoices
      set lifecycle_status='VOID'
      where id=(item->>'invoiceId')::uuid;
    else
      update public.tenant_rent_invoices invoice
      set period_end=r.effective_date,
          chargeable_days=r.effective_date-invoice.period_start,
          invoice_amount=(item->>'revisedAmount')::numeric,
          invoice_type=case
            when invoice.billing_model='DAILY'
              then invoice.invoice_type
            else 'MONTHLY_PRORATED'
          end,
          calculation_snapshot=invoice.calculation_snapshot||
            jsonb_build_object(
              'conversionRequestId',r.id,
              'settledThrough',r.effective_date,
              'days',r.effective_date-invoice.period_start)
            ||case
              when invoice.billing_model='DAILY'
                then jsonb_build_object(
                  'rateSegments',item->'rateSegments')
              else '{}'::jsonb
            end
      where invoice.id=(item->>'invoiceId')::uuid;
    end if;

    insert into public.tenant_billing_events(
      property_id,stay_id,agreement_id,invoice_id,
      actor_id,event,detail
    )
    values(
      s.property_id,s.id,a.id,(item->>'invoiceId')::uuid,
      r.created_by,'STAY_CONVERSION_SETTLEMENT',
      jsonb_build_object(
        'requestId',r.id,
        'previousInvoice',previous_invoice,
        'settlement',item));
  end loop;

  target_terms:=r.proposed_terms_snapshot;
  rent:=r.new_agreed_rent;
  discount:=greatest(0,r.new_base_rent-rent);
  grace:=r.grace_days;
  proration:=coalesce(target_terms->>'prorationMethod',a.proration_method);

  if r.target_stay_type='MONTHLY' then
    target_model:=target_terms->>'billingModel';
    anchor:=(target_terms->>'anchorDay')::integer;
    deadline_policy:=coalesce(
      target_terms->>'deadlinePolicy',a.deadline_policy,'JOINING_DATE');
    deadline_date:=coalesce(
      nullif(target_terms->>'deadlineDate','')::date,a.deadline_date);
  else
    target_model:='DAILY';
    anchor:=null;
    deadline_policy:=target_terms->>'deadlinePolicy';
    deadline_date:=nullif(target_terms->>'deadlineDate','')::date;
  end if;

  if target_model is null or target_model not in (
    'DAILY','MONTHLY_JOINING_DATE','MONTHLY_FIXED_DATE')
    or (target_model='DAILY' and r.target_stay_type<>'DAILY')
    or (target_model<>'DAILY' and r.target_stay_type<>'MONTHLY') then
    raise exception 'Approved target billing model is invalid';
  end if;

  update public.tenant_stays
  set stay_type=r.target_stay_type,
      stay_type_effective_date=r.effective_date,
      days=case
        when r.target_stay_type='DAILY'
          then r.daily_stay_duration else null end,
      planned_checkout=case
        when r.target_stay_type='DAILY'
          then r.planned_checkout else null end,
      base_rent=r.new_base_rent,
      agreed_rent=r.new_agreed_rent,
      pricing_source=target_terms->>'pricingSource',
      terms=terms||jsonb_build_object(
        'stayType',r.target_stay_type,
        'days',case
          when r.target_stay_type='DAILY'
            then r.daily_stay_duration else null end,
        'plannedCheckout',case
          when r.target_stay_type='DAILY'
            then r.planned_checkout else null end,
        'stayTypeEffectiveDate',r.effective_date,
        'baseRent',r.new_base_rent,
        'agreedRent',r.new_agreed_rent,
        'discount',discount,
        'additionalRent',greatest(0,rent-r.new_base_rent),
        'conversionRequestId',r.id),
      updated_at=now()
  where id=s.id
    and property_id=s.property_id
    and status='ACTIVE';
  if not found then
    raise exception 'Active tenant stay changed during conversion';
  end if;

  due_date:=(target_terms->>'originalDueDate')::date;
  deadline:=coalesce(
    nullif(target_terms->>'finalPaymentDeadline','')::date,
    due_date+grace);

  if target_model='DAILY' then
    start_date:=r.effective_date;
    end_date:=r.planned_checkout;
    chargeable_days:=r.daily_stay_duration;
    amount:=round(rent*chargeable_days,2);
    invoice_type:='DAILY_STAY';
  else
    select calculated_period.period_start,
      calculated_period.period_end,
      calculated_period.chargeable_days,
      calculated_period.amount,
      calculated_period.invoice_type
    into start_date,end_date,chargeable_days,amount,invoice_type
    from public._rent_first_invoice_period(
      target_model,anchor,proration,r.effective_date,rent,null::date)
    as calculated_period(
      period_start date,
      period_end date,
      chargeable_days integer,
      amount numeric,
      invoice_type text);
  end if;

  if start_date is null or end_date is null or due_date is null
    or deadline is null or end_date<=start_date or deadline<due_date then
    raise exception 'Approved conversion produced an invalid invoice period';
  end if;

  update public.tenant_billing_agreements
  set billing_model=target_model,
      anchor_day=anchor,
      agreed_rent=rent,
      billing_start_date=r.effective_date,
      grace_days=grace,
      proration_method=proration,
      deadline_policy=deadline_policy,
      deadline_date=deadline_date,
      effective_date=r.effective_date,
      collection_day=case
        when r.target_stay_type='MONTHLY' then r.collection_day else null end,
      terms_snapshot=target_terms||jsonb_build_object(
        'baseRent',r.new_base_rent,
        'discount',discount,
        'additionalRent',greatest(0,rent-r.new_base_rent),
        'conversionRequestId',r.id),
      updated_by=prop.owner_id,
      updated_at=now()
  where id=a.id
    and stay_id=s.id
    and property_id=s.property_id
    and status='ACTIVE';
  if not found then
    raise exception 'The existing billing agreement changed during conversion';
  end if;

  v_invoice_number:='INV-'||to_char(now(),'YYYYMMDD')||'-CV-'
    ||upper(replace(r.id::text,'-',''));

  perform set_config(
    'app.stay_conversion_request',r.id::text,true);
  insert into public.tenant_rent_invoices(
    invoice_number,agreement_id,stay_id,property_id,
    invoice_type,billing_model,period_start,period_end,
    chargeable_days,agreed_rent,discount_snapshot,
    invoice_amount,original_due_date,final_payment_deadline,
    calculation_snapshot
  )
  values(
    v_invoice_number,a.id,s.id,s.property_id,
    invoice_type,target_model,start_date,end_date,
    chargeable_days,rent,discount,amount,due_date,deadline,
    jsonb_build_object(
      'method',case
        when target_model='DAILY' then 'DAILY' else proration end,
      'days',chargeable_days,
      'rent',rent,
      'baseRent',r.new_base_rent,
      'discount',discount,
      'additionalRent',greatest(0,rent-r.new_base_rent),
      'conversionRequestId',r.id))
  returning id into v_invoice_id;

  if coalesce((settlement->>'releasedExcessAllocation')::numeric,0)>0 then
    perform public._rent_apply_rental_modification_credit_v1(
      s.id,v_invoice_id,
      'stay-conversion:'||r.id::text,
      r.created_by,true);
    select coalesce(sum(credit.amount),0)::numeric(12,2)
    into v_credit_applied
    from public.tenant_rent_credit_events credit
    where credit.property_id=s.property_id
      and credit.stay_id=s.id
      and credit.agreement_id=a.id
      and credit.modification_reference='stay-conversion:'||r.id::text
      and credit.event_type='APPLIED'
      and credit.destination_invoice_id=v_invoice_id;
    select coalesce(sum(public._rent_credit_remaining_v1(release.id)),0)::numeric(12,2)
    into v_credit_remaining
    from public.tenant_rent_credit_events release
    where release.property_id=s.property_id
      and release.stay_id=s.id
      and release.agreement_id=a.id
      and release.modification_reference='stay-conversion:'||r.id::text
      and release.event_type='RELEASED';
  end if;

  update public.tenant_stay_conversion_requests
  set status='EXECUTED',
      executed_at=now(),
      updated_at=now(),
      execution_details=jsonb_build_object(
        'executedAt',now(),
        'agreementId',a.id,
        'invoiceNumber',v_invoice_number,
        'invoiceId',v_invoice_id,
        'invoicePeriodStart',start_date,
        'invoicePeriodEnd',end_date,
        'invoiceAmount',amount,
        'creditAppliedToNewInvoice',v_credit_applied,
        'remainingCredit',v_credit_remaining,
        'settlement',settlement||jsonb_build_object(
          'creditAppliedToNewInvoice',v_credit_applied,
          'remainingCredit',v_credit_remaining)),
      conversion_history=conversion_history||jsonb_build_array(jsonb_build_object(
        'event','EXECUTED',
        'detail',jsonb_build_object(
          'sourceStayType',r.source_stay_type,
          'targetStayType',r.target_stay_type,
          'effectiveDate',r.effective_date,
          'agreementId',a.id,
          'invoiceNumber',v_invoice_number),
        'createdAt',now()))
  where id=r.id and status='ACCEPTED';

  insert into public.tenant_billing_events(
    property_id,stay_id,agreement_id,actor_id,event,detail
  )
  values(
    s.property_id,s.id,a.id,prop.owner_id,
    'STAY_TYPE_CONVERSION_EXECUTED',
    jsonb_build_object(
      'requestId',r.id,
      'sourceStayType',r.source_stay_type,
      'targetStayType',r.target_stay_type,
      'effectiveDate',r.effective_date,
      'invoiceNumber',v_invoice_number,
      'creditAppliedToNewInvoice',v_credit_applied,
      'remainingCredit',v_credit_remaining,
      'settlement',settlement));

  perform public._stay_conversion_notify_v1(
    r.tenant_user_id,'TENANT',r.id,'EXECUTED',
    'Your accepted '||r.source_stay_type||' -> '||
      r.target_stay_type||' stay change is now effective.',
    '/tenant/requests/stay-conversion/'||r.id);
  perform public._stay_conversion_notify_v1(
    prop.owner_id,'PG_OWNER',r.id,'EXECUTED',
    'The accepted '||r.source_stay_type||' -> '||
      r.target_stay_type||' stay change is now effective.',
    '/owner/stay-conversions/'||r.id);

  return jsonb_build_object(
    'requestId',r.id,
    'status','EXECUTED',
    'agreementId',a.id,
    'invoiceNumber',v_invoice_number,
    'creditAppliedToNewInvoice',v_credit_applied,
    'remainingCredit',v_credit_remaining);
end
$$;
revoke all on function public._stay_conversion_execute_one_v1(uuid)
  from public,anon,authenticated;

commit;
