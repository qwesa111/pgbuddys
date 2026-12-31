import { S3Client, GetObjectCommand, HeadObjectCommand, PutObjectCommand, DeleteObjectCommand } from 'npm:@aws-sdk/client-s3@3.1189.0';
import { getSignedUrl } from 'npm:@aws-sdk/s3-request-presigner@3.1189.0';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { authenticate, consumeRateLimit, isActiveSuperAdmin } from '../_shared/auth.ts';
import { preflight, isAllowedOrigin, readJson, jsonResponse, errorResponse } from '../_shared/http.ts';
import { detectImage, isMissingObjectError } from '../_shared/r2.ts';

type Media = { id: string; actor_id: string; bucket: string; upload_key: string; object_key: string; mime: string; bytes: number; sha256: string; status: string; claim_token: string; upload_expires_at: string; cleanup_scope?: 'STAGING' | 'OBJECTS' };
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const hash = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer))).map((b) => b.toString(16).padStart(2, '0')).join('');
function constantTimeEqual(candidate: string, expected: string): boolean {
  const left = new TextEncoder().encode(candidate);
  const right = new TextEncoder().encode(expected);
  if (!left.length || left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}
function storage() {
  const bucket = (Deno.env.get('R2_TENANT_BUCKET_NAME') ?? '').trim();
  const endpoint = (Deno.env.get('R2_ENDPOINT') ?? '').trim();
  const accessKeyId = (Deno.env.get('R2_TENANT_ACCESS_KEY_ID') ?? '').trim();
  const secretAccessKey = (Deno.env.get('R2_TENANT_SECRET_ACCESS_KEY') ?? '').trim();
  if (!bucket || !accessKeyId || !secretAccessKey || !/^https:\/\/[a-z0-9.-]+\/?$/i.test(endpoint)
    || [Deno.env.get('R2_BUCKET_NAME'), Deno.env.get('R2_APPROVED_BUCKET_NAME')].includes(bucket)) throw new Error('Private visitor storage is not configured.');
  return { bucket, client: new S3Client({ endpoint, region: Deno.env.get('R2_REGION') || 'auto', forcePathStyle: true, credentials: { accessKeyId, secretAccessKey }, requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED' }) };
}
function check(m: Media, bucket: string) {
  const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>)[m.mime];
  const root = `visitor-media/${m.actor_id}/${m.id}`;
  if (!uuid(m.id) || !uuid(m.actor_id) || !ext || m.bucket !== bucket
    || m.upload_key !== `${root}/uploads/${m.id}.${ext}` || m.object_key !== `${root}/photos/${m.id}.${ext}`) throw new Error('Invalid private visitor media reference.');
}

Deno.serve(async (request) => {
  const options = preflight(request); if (options) return options;
  if (!isAllowedOrigin(request.headers.get('origin'))) return errorResponse(request, 403, 'origin_denied', 'Application origin not allowed.');
  if (request.method !== 'POST') return errorResponse(request, 405, 'method_not_allowed', 'Use POST.');
  const suppliedSchedulerSecret = request.headers.get('x-visitor-media-cleanup-secret');
  const expectedSchedulerSecret = Deno.env.get('VISITOR_MEDIA_CLEANUP_SECRET') ?? '';
  const schedulerAuthorized = suppliedSchedulerSecret !== null
    && constantTimeEqual(suppliedSchedulerSecret, expectedSchedulerSecret);
  if (suppliedSchedulerSecret !== null && !schedulerAuthorized) {
    return errorResponse(request, 403, 'cleanup_unauthorized', 'Scheduled cleanup is not authorized.');
  }
  const context = schedulerAuthorized ? null : await authenticate(request);
  if (!context && !schedulerAuthorized) return errorResponse(request, 401, 'sign_in_required', 'Sign in to continue.');
  const body = await readJson(request);
  if (!body) return errorResponse(request, 400, 'invalid_request', 'Invalid request.');
  if (schedulerAuthorized && body.operation !== 'cleanup') {
    return errorResponse(request, 403, 'cleanup_only', 'Scheduled requests may only run media cleanup.');
  }
  let serviceClient: ReturnType<typeof createClient>;
  if (context) {
    serviceClient = context.serviceClient;
  } else {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !serviceRoleKey) {
      return errorResponse(request, 503, 'cleanup_configuration_missing', 'Scheduled media cleanup is not configured.');
    }
    serviceClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  let claim: Media | null = null;
  const rpc = async <T>(action: string, data: Record<string, unknown>): Promise<T> => {
    const result = await serviceClient.rpc('service_visitor_media_v1', {
      p_actor: context?.user.id ?? null,
      p_action: action,
      p_data: schedulerAuthorized ? { ...data, scheduler: true } : data,
    });
    if (result.error) throw new Error(result.error.message);
    return result.data as T;
  };
  try {
    const operation = body.operation;
    if (!['upload', 'confirm', 'read', 'remove', 'cleanup'].includes(String(operation))) throw new Error('Invalid media operation.');
    if (context && !await consumeRateLimit(context, operation === 'upload' ? 'upload_url' : operation === 'read' ? 'read_url' : operation === 'cleanup' ? 'delete' : 'confirm', 30)) return errorResponse(request, 429, 'rate_limited', 'Wait a minute before trying again.');
    const r2 = storage();
    if (operation === 'upload') {
      if (!uuid(body.requestKey)) throw new Error('Upload request key required.');
      const m = await rpc<Media>('RESERVE', { requestKey: body.requestKey, filename: body.filename, mime: body.mime, bytes: body.bytes, sha256: body.sha256, bucket: r2.bucket });
      check(m, r2.bucket);
      if (m.status === 'VERIFIED') return jsonResponse(request, { id: m.id, verified: true });
      const remaining = Math.floor((Date.parse(m.upload_expires_at) - Date.now()) / 1000);
      if (m.status !== 'PENDING' || remaining < 10) throw new Error('Upload expired or in progress. Remove this photo and try again.');
      const url = await getSignedUrl(r2.client, new PutObjectCommand({ Bucket: m.bucket, Key: m.upload_key, ContentType: m.mime }), { expiresIn: Math.min(300, remaining) });
      return jsonResponse(request, { id: m.id, url });
    }
    if (operation === 'cleanup') {
      if (!schedulerAuthorized
        && (!context || context.aal !== 'aal2' || !await isActiveSuperAdmin(context) || body.confirm !== 'DELETE_ORPHAN_VISITOR_MEDIA')) {
        return errorResponse(request, 403, 'admin_required', 'MFA administrator and explicit cleanup confirmation required.');
      }
      const orphanHoursValue = Deno.env.get('VISITOR_MEDIA_ORPHAN_HOURS') ?? '';
      if (!/^\d+$/.test(orphanHoursValue) || Number(orphanHoursValue) < 1 || Number(orphanHoursValue) > 8760) {
        return errorResponse(request, 503, 'cleanup_configuration_missing', 'Configure visitor media orphan retention hours between 1 and 8760.');
      }
      const orphanHours = Number(orphanHoursValue);
      const rows = await rpc<Media[]>('CLEANUP_CLAIM', { aal: context?.aal ?? null, orphanHours });
      let deleted = 0;
      let stagingDeleted = 0;
      for (const m of rows) {
        check(m, r2.bucket);
        if (m.cleanup_scope !== 'STAGING' && m.cleanup_scope !== 'OBJECTS') {
          throw new Error('Invalid visitor media cleanup scope.');
        }
        const keys = m.cleanup_scope === 'STAGING' ? [m.upload_key] : [m.upload_key, m.object_key];
        for (const key of keys) {
          try { await r2.client.send(new DeleteObjectCommand({ Bucket: m.bucket, Key: key })); }
          catch (failure) { if (!isMissingObjectError(failure)) throw failure; }
        }
        await rpc('CLEANUP_COMPLETE', {
          mediaId: m.id,
          token: m.claim_token,
          aal: context?.aal ?? null,
          cleanupScope: m.cleanup_scope,
        });
        if (m.cleanup_scope === 'STAGING') stagingDeleted++;
        else deleted++;
      }
      return jsonResponse(request, { deleted, stagingDeleted });
    }
    if (!uuid(body.mediaId)) throw new Error('Photo ID required.');
    if (operation === 'remove') {
      const m = await rpc<Media>('REMOVE', { mediaId: body.mediaId });
      check(m, r2.bucket);
      for (const key of [m.upload_key, m.object_key]) {
        try { await r2.client.send(new DeleteObjectCommand({ Bucket: m.bucket, Key: key })); }
        catch (failure) { if (!isMissingObjectError(failure)) throw failure; }
      }
      return jsonResponse(request, { removed: true });
    }
    if (operation === 'read') {
      const m = await rpc<Media>('READ', { mediaId: body.mediaId }); check(m, r2.bucket);
      const url = await getSignedUrl(r2.client, new GetObjectCommand({ Bucket: m.bucket, Key: m.object_key, ResponseCacheControl: 'private, no-store', ResponseContentType: m.mime }), { expiresIn: 60 });
      return jsonResponse(request, { url, expiresIn: 60 });
    }
    const m = await rpc<Media>('BEGIN', { mediaId: body.mediaId }); check(m, r2.bucket);
    if (m.status === 'VERIFIED') {
      try { await r2.client.send(new DeleteObjectCommand({ Bucket: m.bucket, Key: m.upload_key })); }
      catch (failure) { if (!isMissingObjectError(failure)) throw failure; }
      return jsonResponse(request, { id: m.id, verified: true });
    }
    claim = m;
    const head = await r2.client.send(new HeadObjectCommand({ Bucket: m.bucket, Key: m.upload_key }));
    if (head.ContentLength !== m.bytes || head.ContentType !== m.mime || m.bytes > 5242880) throw new Error('Uploaded photo size or type does not match.');
    const object = await r2.client.send(new GetObjectCommand({ Bucket: m.bucket, Key: m.upload_key, Range: `bytes=0-${m.bytes}` }));
    const bytes = await object.Body?.transformToByteArray();
    if (!bytes || bytes.length !== m.bytes || await hash(bytes) !== m.sha256) throw new Error('Uploaded photo changed. Choose it again.');
    const image = detectImage(bytes);
    if (!image || image.contentType !== m.mime || image.width < 1 || image.height < 1 || image.width * image.height > 50000000 || image.width > 12000 || image.height > 12000) throw new Error('Invalid image content or dimensions.');
    // Preserve the validated original bytes; no compression, conversion or mutable copy.
    try { await r2.client.send(new PutObjectCommand({ Bucket: m.bucket, Key: m.object_key, Body: bytes, ContentType: m.mime, CacheControl: 'private, no-store', IfNoneMatch: '*' })); }
    catch (failure) {
      if ((failure as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode !== 412) throw failure;
      const stored = await r2.client.send(new GetObjectCommand({ Bucket: m.bucket, Key: m.object_key, Range: `bytes=0-${m.bytes}` }));
      const content = await stored.Body?.transformToByteArray();
      if (!content || content.length !== m.bytes || await hash(content) !== m.sha256) throw new Error('Final photo integrity check failed.');
    }
    await rpc('COMPLETE', { mediaId: m.id, token: m.claim_token }); claim = null;
    try { await r2.client.send(new DeleteObjectCommand({ Bucket: m.bucket, Key: m.upload_key })); }
    catch (failure) { if (!isMissingObjectError(failure)) throw failure; }
    return jsonResponse(request, { id: m.id, verified: true });
  } catch (failure) {
    if (claim) { try { await rpc('FAIL', { mediaId: claim.id, token: claim.claim_token }); } catch { /* Lease recovery remains retryable. */ } }
    return errorResponse(request, 400, 'visitor_media_failed', failure instanceof Error ? failure.message : 'Visitor photo operation failed.');
  }
});
