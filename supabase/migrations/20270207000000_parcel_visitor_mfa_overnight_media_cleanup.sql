begin;

alter table public.visitor_media
  add column if not exists staging_deleted_at timestamptz;

create or replace function public._visitor_rules_v1(
  p_property uuid,
  p_arrival timestamptz,
  p_departure timestamptz
) returns jsonb
language plpgsql stable security definer
set search_path=pg_catalog,public as $$
declare
  rules public.property_rules;
  timing public.property_service_timings;
  day_config jsonb;
  prior_config jsonb;
  day_index integer;
  prior_day_index integer;
  starts time;
  ends time;
  prior_starts time;
  prior_ends time;
  window_start timestamp;
  window_end timestamp;
  a timestamp:=timezone('Asia/Kolkata',p_arrival);
  d timestamp:=timezone('Asia/Kolkata',p_departure);
  valid_window boolean:=false;
  configured_window boolean:=false;
begin
  if p_arrival is null or p_departure is null or p_departure<=p_arrival
    or p_departure<=clock_timestamp() or p_departure>p_arrival+interval '24 hours' then
    raise exception 'Visit time is invalid or expired';
  end if;

  select * into rules from public.property_rules where property_id=p_property;
  select * into timing from public.property_service_timings
    where property_id=p_property and service_code='VISITOR';

  if rules.visitor_policy='NOT_ALLOWED' then
    raise exception 'This property does not permit visitors';
  end if;
  if a::date<>d::date and rules.overnight_guest_policy='NOT_ALLOWED' then
    raise exception 'Overnight visits are not permitted';
  end if;

  if timing.timing_mode='FIXED_HOURS' then
    starts:=timing.start_time;
    ends:=timing.end_time;
    if starts is null or ends is null then
      raise exception 'Visitor timing configuration is incomplete; ask the owner to update it';
    end if;
    configured_window:=true;
    if ends<=starts then
      if a::time>=starts then
        window_start:=a::date+starts;
        window_end:=(a::date+1)+ends;
      elsif a::time<ends then
        window_start:=(a::date-1)+starts;
        window_end:=a::date+ends;
      end if;
    else
      window_start:=a::date+starts;
      window_end:=a::date+ends;
    end if;
    valid_window:=window_start is not null and window_end is not null
      and a>=window_start and d<=window_end;
  elsif timing.timing_mode='CUSTOM' then
    day_index:=extract(isodow from a)::integer;
    day_config:=timing.schedule->(array['mon','tue','wed','thu','fri','sat','sun'])[day_index];

    if day_config->>'available'='true' then
      starts:=nullif(day_config->>'start','')::time;
      ends:=nullif(day_config->>'end','')::time;
      if starts is not null and ends is not null then
        configured_window:=true;
        window_start:=null;
        window_end:=null;
        if ends>starts then
          window_start:=a::date+starts;
          window_end:=a::date+ends;
        elsif a::time>=starts then
          window_start:=a::date+starts;
          window_end:=(a::date+1)+ends;
        end if;
        valid_window:=window_start is not null and window_end is not null
          and a>=window_start and d<=window_end;
      end if;
    end if;

    if not valid_window then
      prior_day_index:=case when day_index=1 then 7 else day_index-1 end;
      prior_config:=timing.schedule->(array['mon','tue','wed','thu','fri','sat','sun'])[prior_day_index];
      if prior_config->>'available'='true' then
        prior_starts:=nullif(prior_config->>'start','')::time;
        prior_ends:=nullif(prior_config->>'end','')::time;
        if prior_starts is not null and prior_ends is not null then
          configured_window:=true;
          if prior_ends<=prior_starts then
            window_start:=(a::date-1)+prior_starts;
            window_end:=a::date+prior_ends;
            valid_window:=a>=window_start and d<=window_end;
          end if;
        end if;
      end if;
    end if;

    if not valid_window then
      if not configured_window and day_config->>'available' is distinct from 'true'
        and prior_config->>'available' is distinct from 'true' then
        raise exception 'Visitors are not permitted on this day';
      elsif not configured_window then
        raise exception 'Visitor timing configuration is incomplete; ask the owner to update it';
      else
        raise exception 'Requested visit is outside the configured visitor timings';
      end if;
    end if;
  elsif timing.timing_mode in ('AVAILABLE_24_HOURS','NOT_APPLICABLE') or timing.property_id is null then
    null;
  end if;

  if configured_window and not valid_window then
    raise exception 'Requested visit is outside the configured visitor timings';
  end if;

  return jsonb_build_object(
    'visitorPolicy',rules.visitor_policy,
    'overnightPolicy',rules.overnight_guest_policy,
    'timing',to_jsonb(timing),
    'customRules',rules.custom_rules,
    'approvalRequired',true,
    'timingUnconfigured',timing.property_id is null or timing.timing_mode='NOT_APPLICABLE'
  );
end $$;

create or replace function public.service_visitor_media_v1(
  p_actor uuid,
  p_action text,
  p_data jsonb default '{}'
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public as $$
declare
  m public.visitor_media;
  s public.tenant_stays;
  pid uuid;
  ext text;
  token uuid;
  result jsonb;
  scheduler_call boolean:=p_actor is null and p_data->>'scheduler'='true';
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service authorization required' using errcode='42501';
  end if;
  if p_actor is null then
    if p_action not in ('CLEANUP_CLAIM','CLEANUP_COMPLETE') or not scheduler_call then
      raise exception 'Scheduled cleanup authorization required' using errcode='42501';
    end if;
  elsif not exists(
    select 1 from public.profiles
    where id=p_actor and account_status='ACTIVE' and registration_status='COMPLETED'
  ) then
    raise exception 'Active actor required' using errcode='42501';
  end if;

  if p_action='RESERVE' then
    if p_actor is null or not exists(select 1 from public.user_roles where user_id=p_actor and role='TENANT') then
      raise exception 'Tenant required' using errcode='42501';
    end if;
    select property_id into pid from public.tenant_stays where user_id=p_actor and status='ACTIVE';
    perform 1 from public.properties where id=pid and deleted_at is null for update;
    if not found then raise exception 'Eligible active stay required'; end if;
    select * into s from public.tenant_stays
      where user_id=p_actor and property_id=pid and status='ACTIVE' for update;
    if s.id is null then raise exception 'Active stay required'; end if;
    perform pg_advisory_xact_lock(hashtextextended(p_actor::text||(p_data->>'requestKey'),0));
    select * into m from public.visitor_media
      where actor_id=p_actor and request_key=(p_data->>'requestKey')::uuid;
    if found then
      if (m.sha256,m.mime,m.bytes,m.stay_id) is distinct from
        (p_data->>'sha256',p_data->>'mime',(p_data->>'bytes')::integer,s.id) then
        raise exception 'Upload key reused';
      end if;
      return to_jsonb(m);
    end if;
    ext:=case p_data->>'mime'
      when 'image/jpeg' then 'jpg'
      when 'image/png' then 'png'
      when 'image/webp' then 'webp'
    end;
    if ext is null then raise exception 'Unsupported image type'; end if;
    m.id:=gen_random_uuid();
    insert into public.visitor_media(
      id,actor_id,property_id,stay_id,request_key,bucket,upload_key,object_key,mime,bytes,sha256,filename
    )
    values(
      m.id,p_actor,s.property_id,s.id,(p_data->>'requestKey')::uuid,p_data->>'bucket',
      'visitor-media/'||p_actor||'/'||m.id||'/uploads/'||m.id||'.'||ext,
      'visitor-media/'||p_actor||'/'||m.id||'/photos/'||m.id||'.'||ext,
      p_data->>'mime',(p_data->>'bytes')::integer,p_data->>'sha256',p_data->>'filename'
    ) returning * into m;
    return to_jsonb(m);
  elsif p_action='CLEANUP_CLAIM' then
    if p_actor is null then
      if not scheduler_call then raise exception 'Scheduled cleanup authorization required' using errcode='42501'; end if;
    elsif not exists(select 1 from public.user_roles where user_id=p_actor and role='SUPER_ADMIN')
      or (p_data->>'aal') is distinct from 'aal2' then
      raise exception 'MFA administrator required' using errcode='42501';
    end if;
    if coalesce((p_data->>'orphanHours')::integer,0) not between 1 and 8760 then
      raise exception 'Configure visitor orphan retention hours';
    end if;
    token:=gen_random_uuid();
    with candidates as (
      select v.id,
        (v.status='VERIFIED' and not(
          v.created_at<clock_timestamp()-make_interval(hours=>(p_data->>'orphanHours')::integer)
          and not exists(select 1 from public.tenant_visitor_requests r where r.photo_id=v.id)
        )) staging_only
      from public.visitor_media v
      where v.upload_expires_at<clock_timestamp()-interval '1 minute'
        and (v.claim_until is null or v.claim_until<clock_timestamp())
        and (
          (v.status='VERIFIED' and v.staging_deleted_at is null)
          or (
            v.status='VERIFIED'
            and v.created_at<clock_timestamp()-make_interval(hours=>(p_data->>'orphanHours')::integer)
            and not exists(select 1 from public.tenant_visitor_requests r where r.photo_id=v.id)
          )
          or (
            v.status not in ('DELETED','VERIFIED')
            and not exists(select 1 from public.tenant_visitor_requests r where r.photo_id=v.id)
            and (
              v.status in ('REMOVED','DELETING')
              or v.created_at<clock_timestamp()-make_interval(hours=>(p_data->>'orphanHours')::integer)))
          )
      order by v.created_at
      limit 30
      for update skip locked
    ), claimed as (
      update public.visitor_media v
      set status=case when c.staging_only then 'VERIFIED' else 'DELETING' end,
          claim_token=token,
          claim_until=clock_timestamp()+interval '5 minutes'
      from candidates c
      where v.id=c.id
      returning v.*,c.staging_only
    )
    select coalesce(jsonb_agg(
      (to_jsonb(c)-'staging_only')||
      jsonb_build_object('cleanup_scope',case when c.staging_only then 'STAGING' else 'OBJECTS' end)
    ),'[]'::jsonb) into result
    from claimed c;
    return result;
  end if;

  select property_id into pid from public.visitor_media where id=(p_data->>'mediaId')::uuid;
  perform 1 from public.properties where id=pid for update;
  select * into m from public.visitor_media where id=(p_data->>'mediaId')::uuid for update;
  if m.id is null then raise exception 'Photo unavailable'; end if;

  if p_action='READ' then
    if m.status<>'VERIFIED' or not(
      m.actor_id=p_actor or exists(
        select 1
        from public.tenant_visitor_requests r
        join public.properties p on p.id=r.property_id
        join public.user_roles ur on ur.user_id=p.owner_id and ur.role='OWNER'
        where r.photo_id=m.id and p.owner_id=p_actor
      )
    ) then raise exception 'Photo access denied' using errcode='42501'; end if;
    return to_jsonb(m);
  elsif p_action='CLEANUP_COMPLETE' then
    if p_actor is null then
      if not scheduler_call then raise exception 'Scheduled cleanup authorization required' using errcode='42501'; end if;
    elsif not exists(select 1 from public.user_roles where user_id=p_actor and role='SUPER_ADMIN')
      or (p_data->>'aal') is distinct from 'aal2' then
      raise exception 'MFA administrator required' using errcode='42501';
    end if;
    if p_data->>'cleanupScope'='STAGING'
      and m.status='VERIFIED'
      and m.claim_token=(p_data->>'token')::uuid
      and m.claim_until>clock_timestamp() then
      update public.visitor_media
      set staging_deleted_at=clock_timestamp(),claim_token=null,claim_until=null
      where id=m.id;
    elsif p_data->>'cleanupScope'='OBJECTS'
      and m.status='DELETING'
      and m.claim_token=(p_data->>'token')::uuid
      and not exists(select 1 from public.tenant_visitor_requests where photo_id=m.id) then
      update public.visitor_media
      set status='DELETED',claim_token=null,claim_until=null
      where id=m.id;
    else
      raise exception 'Cleanup lease changed';
    end if;
    return jsonb_build_object('deleted',true);
  end if;

  if p_actor is null or m.actor_id<>p_actor then
    raise exception 'Photo access denied' using errcode='42501';
  end if;
  if p_action='REMOVE' then
    if exists(select 1 from public.tenant_visitor_requests where photo_id=m.id) then
      raise exception 'Attached visitor photo must be retained with its history';
    end if;
    if m.status in ('DELETED','REMOVED','DELETING') then return to_jsonb(m); end if;
    if m.status='FINALIZING' and m.claim_until>clock_timestamp() then
      raise exception 'Photo confirmation is still processing';
    end if;
    update public.visitor_media
    set status='REMOVED',removed_at=clock_timestamp(),claim_token=null,claim_until=null
    where id=m.id returning * into m;
  elsif p_action='BEGIN' then
    if m.status='VERIFIED' then return to_jsonb(m); end if;
    if m.status not in ('PENDING','FINALIZING')
      or (m.status='FINALIZING' and m.claim_until>clock_timestamp()) then
      raise exception 'Photo is unavailable or being confirmed';
    end if;
    if not exists(
      select 1 from public.tenant_stays st
      join public.properties p on p.id=st.property_id
      where st.id=m.stay_id and st.user_id=p_actor and st.status='ACTIVE' and p.deleted_at is null
    ) then raise exception 'Stay no longer eligible'; end if;
    update public.visitor_media
    set status='FINALIZING',claim_token=gen_random_uuid(),claim_until=clock_timestamp()+interval '5 minutes'
    where id=m.id returning * into m;
  elsif p_action='COMPLETE' then
    if m.status='VERIFIED' then return to_jsonb(m); end if;
    if m.status<>'FINALIZING'
      or m.claim_token is distinct from (p_data->>'token')::uuid
      or m.claim_until<=clock_timestamp() then
      raise exception 'Photo confirmation lease expired';
    end if;
    update public.visitor_media
    set status='VERIFIED',verified_at=clock_timestamp(),claim_token=null,claim_until=null
    where id=m.id returning * into m;
  elsif p_action='FAIL' then
    update public.visitor_media
    set status='PENDING',claim_token=null,claim_until=null
    where id=m.id and claim_token=(p_data->>'token')::uuid and status='FINALIZING'
    returning * into m;
  else
    raise exception 'Invalid media action';
  end if;
  return to_jsonb(m);
end $$;

revoke all on function public._visitor_rules_v1(uuid,timestamptz,timestamptz)
  from public,anon,authenticated,service_role;
revoke all on function public.service_visitor_media_v1(uuid,text,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.service_visitor_media_v1(uuid,text,jsonb) to service_role;

notify pgrst,'reload schema';
commit;
