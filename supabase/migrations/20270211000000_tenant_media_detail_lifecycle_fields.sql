begin;

do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition := replace(pg_get_functiondef('public.tenant_onboarding_detail_v1(uuid)'::regprocedure), E'\r\n', E'\n');
  v_old := $old$'media',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'category',m.category,'documentType',m.document_type,'description',m.document_description,'status',m.status,'filename',m.filename,'mime',m.mime)) from public.tenant_media m where m.onboarding_id=o.id and m.status not in ('REMOVED','DELETING','DELETED','FAILED')),'[]'::jsonb)$old$;
  v_new := $new$'media',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'category',m.category,'documentType',m.document_type,'description',m.document_description,'status',m.status,'filename',m.filename,'mime',m.mime,'finalizationExpiresAt',m.finalization_expires_at)) from public.tenant_media m where m.onboarding_id=o.id and m.status not in ('REMOVED','DELETING','DELETED')),'[]'::jsonb)$new$;
  v_count := (length(v_definition)-length(replace(v_definition,v_old,''))) / length(v_old);
  if v_count <> 1 then
    raise exception 'Could not safely expose tenant media lifecycle fields';
  end if;
  v_definition := replace(v_definition,v_old,v_new);
  execute v_definition;
end
$migration$;

notify pgrst,'reload schema';
commit;
