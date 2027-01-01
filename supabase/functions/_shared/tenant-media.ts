import { S3Client, GetObjectCommand, HeadObjectCommand, PutObjectCommand, DeleteObjectCommand } from 'npm:@aws-sdk/client-s3@3.1189.0';
import { getSignedUrl } from 'npm:@aws-sdk/s3-request-presigner@3.1189.0';
import { authenticate, consumeRateLimit, isActiveSuperAdmin } from './auth.ts';
import { preflight, isAllowedOrigin, readJson, jsonResponse, errorResponse } from './http.ts';
import { detectImage, isMissingObjectError } from './r2.ts';

type Media = { id: string; onboarding_id: string; bucket: string; upload_key: string; object_key: string; filename: string; category: string; mime: string; bytes: number; sha256: string; status: string; finalization_token: string; upload_expires_at: string; replaces_media_id?: string | null };
const MAX_TENANT_PHOTO_BYTES = 3 * 1024 * 1024;
const R2_CONFIRM_TIMEOUT_MS = 15000;
const R2_CONFIRM_ATTEMPTS = 2;
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const noInternalWs = (s: string) => !/[\s\x00-\x1f\x7f]/.test(s);
function privateR2() {
  const bucket = (Deno.env.get('R2_TENANT_BUCKET_NAME') ?? '').trim();
  const endpoint = (Deno.env.get('R2_ENDPOINT') ?? '').trim();
  const region = (Deno.env.get('R2_REGION') ?? 'auto').trim();
  const accessKeyId = (Deno.env.get('R2_TENANT_ACCESS_KEY_ID') ?? '').trim();
  const secretAccessKey = (Deno.env.get('R2_TENANT_SECRET_ACCESS_KEY') ?? '').trim();
  const stagingBucket = (Deno.env.get('R2_BUCKET_NAME') ?? '').trim();
  const approvedBucket = (Deno.env.get('R2_APPROVED_BUCKET_NAME') ?? '').trim();
  if (!bucket || !accessKeyId || !secretAccessKey || !endpoint)
    throw new Error('Private tenant storage is not configured.');
  if (!noInternalWs(accessKeyId) || !noInternalWs(secretAccessKey))
    throw new Error('Private tenant storage is not configured.');
  if (bucket === stagingBucket || bucket === approvedBucket)
    throw new Error('Private tenant storage is not configured.');
  if (!/^https:\/\/[a-z0-9.-]+\/?$/i.test(endpoint))
    throw new Error('Private tenant storage is not configured.');
  return { bucket, client: new S3Client({ endpoint, region, forcePathStyle: true, credentials: { accessKeyId, secretAccessKey }, requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED' }) };
}
const hash = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer))).map((b) => b.toString(16).padStart(2, '0')).join('');
const keyValid = (key: string) => /^tenant-onboarding\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/(uploads|photos|documents)\/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/.test(key);

async function signedR2Request(
  r2: ReturnType<typeof privateR2>,
  command: GetObjectCommand | HeadObjectCommand | PutObjectCommand,
  stage: string,
  init: RequestInit,
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= R2_CONFIRM_ATTEMPTS; attempt++) {
    let response: Response | null = null;
    try {
      const url = await getSignedUrl(r2.client, command, { expiresIn: 60 });
      response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(R2_CONFIRM_TIMEOUT_MS),
      });
      if (response.ok || ![408, 429, 500, 502, 503, 504].includes(response.status)
        || attempt === R2_CONFIRM_ATTEMPTS) {
        return response;
      }
      await response.arrayBuffer();
    } catch (error) {
      lastError = error;
      console.error('tenant-media-confirm-r2-failed', JSON.stringify({
        stage,
        attempt,
        errorName: error instanceof Error ? error.name : 'UnknownError',
      }));
    }
    if (attempt < R2_CONFIRM_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, attempt * 100));
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`R2 ${stage} failed`);
}

async function consumeR2Response(response: Response): Promise<Uint8Array> {
  const bytes = new Uint8Array(await response.arrayBuffer());
  return bytes;
}

export function tenantMediaHandler(operation: 'upload' | 'confirm' | 'read' | 'cleanup') {
 return async (request: Request): Promise<Response> => {
  const options = preflight(request); if (options) return options;
  if (!isAllowedOrigin(request.headers.get('origin'))) return errorResponse(request, 403, 'origin_denied', 'Application origin not allowed.');
  if (request.method !== 'POST') return errorResponse(request, 405, 'method_not_allowed', 'Use POST.');
  let authenticated: Awaited<ReturnType<typeof authenticate>>;
  try { authenticated = await authenticate(request); }
  catch { return errorResponse(request, 503, 'auth_unavailable', 'Authentication service is temporarily unavailable. Retry.'); }
  if (!authenticated) return errorResponse(request, 401, 'sign_in_required', 'Sign in to continue.');
  const context = authenticated;
  const body = await readJson(request); if (!body) return errorResponse(request, 400, 'invalid_request', 'Invalid request.');
  let claim: Media | null = null;
  const rpc = async <T>(name: string, args: Record<string, unknown>): Promise<T> => { const { data, error } = await context.serviceClient.rpc(name, args); if (error) throw new Error(error.message); return data as T; };
  try {
   const action = operation === 'upload' ? 'upload_url' : operation === 'read' ? 'read_url' : operation === 'cleanup' ? 'delete' : 'confirm';
   if (!await consumeRateLimit(context, action, operation === 'cleanup' ? 5 : 30)) return errorResponse(request, 429, 'rate_limited', 'Too many requests. Wait a minute and retry.');
   const r2 = privateR2();
   if (operation === 'upload') {
    if (body.category === 'PHOTO' && Number(body.bytes) > MAX_TENANT_PHOTO_BYTES) {
     throw new Error('Tenant photograph exceeds the 3 MB maximum.');
    }
    if (!uuid(body.onboardingId) || !uuid(body.requestKey)) throw new Error('Invalid onboarding or upload reference.');
    const replacementTargetId = body.replacesMediaId === undefined || body.replacesMediaId === null ? null : body.replacesMediaId;
    if (replacementTargetId !== null && !uuid(replacementTargetId)) throw new Error('Invalid photograph replacement reference.');
    const m = await rpc<Media>('service_tenant_media_reserve_v2', { p_actor: context.user.id, p_id: body.onboardingId, p_request_key: body.requestKey, p_category: body.category, p_document_type: body.documentType || null, p_description: body.description || null, p_capture_source: body.captureSource || null, p_filename: body.filename, p_mime: body.mime, p_bytes: body.bytes, p_sha256: body.sha256, p_bucket: r2.bucket, p_replaces_media_id: replacementTargetId });
    if (m.bucket !== r2.bucket || !keyValid(m.upload_key)) throw new Error('Invalid private storage reference.');
    if (m.status === 'VERIFIED') return jsonResponse(request, { id: m.id, verified: true });
    if (m.status === 'FINALIZING') return jsonResponse(request, { id: m.id, pending: true });
    const remaining = Math.floor((Date.parse(m.upload_expires_at) - Date.now()) / 1000);
    if (remaining < 10 || m.status !== 'PENDING') throw new Error('Upload expired or in progress. Retry confirmation, or remove the file and upload again.');
    const url = await getSignedUrl(r2.client, new PutObjectCommand({ Bucket: r2.bucket, Key: m.upload_key, ContentType: m.mime }), { expiresIn: Math.min(300, remaining) });
    return jsonResponse(request, { id: m.id, url, expiresAt: m.upload_expires_at });
   }
   if (operation === 'confirm') {
    if (!uuid(body.mediaId)) throw new Error('Invalid upload reference.');
    let m: Media;
    try {
     m = await rpc<Media>('service_tenant_media_confirm_v1', { p_actor: context.user.id, p_media: body.mediaId, p_action: 'BEGIN' });
    } catch (error) {
     if (error instanceof Error && error.message.includes('Upload confirmation in progress')) {
      return jsonResponse(request, { id: body.mediaId, pending: true }, 202);
     }
     throw error;
    }
    if (m.status === 'VERIFIED') return jsonResponse(request, { id: m.id, verified: true });
    claim = m;
    if (m.bucket !== r2.bucket || !keyValid(m.upload_key) || !keyValid(m.object_key)) throw new Error('Invalid private storage reference.');
    const headCommand = new HeadObjectCommand({ Bucket: r2.bucket, Key: m.upload_key });
    const headResponse = await signedR2Request(r2, headCommand, 'head-staging', { method: 'HEAD' });
    if (!headResponse.ok) throw new Error(`R2 staging HEAD failed (${headResponse.status}).`);
    await consumeR2Response(headResponse);
    const uploadedMime = headResponse.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
      ?? null;
    const contentLength = Number(headResponse.headers.get('content-length'));
    if (contentLength !== m.bytes || uploadedMime !== m.mime || m.bytes > 10485760 || (m.category === 'PHOTO' && m.bytes > MAX_TENANT_PHOTO_BYTES)) throw new Error('Uploaded size or type does not match. Replace the file.');
    // Range bounds memory even if a replay changes the staging object after HEAD.
    const getCommand = new GetObjectCommand({ Bucket: r2.bucket, Key: m.upload_key, Range: `bytes=0-${m.bytes - 1}` });
    const getResponse = await signedR2Request(r2, getCommand, 'get-staging', {
      method: 'GET',
      headers: { Range: `bytes=0-${m.bytes - 1}` },
    });
    if (!getResponse.ok) throw new Error(`R2 staging GET failed (${getResponse.status}).`);
    const bytes = await consumeR2Response(getResponse);
    if (!bytes || bytes.length !== m.bytes || await hash(bytes) !== m.sha256) throw new Error('Uploaded content changed. Replace the file.');
    const image = detectImage(bytes);
    let pdfEnd = bytes.length;
    while (pdfEnd > 5 && [0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20].includes(bytes[pdfEnd - 1])) pdfEnd -= 1;
    const pdf = m.category === 'DOCUMENT' && m.mime === 'application/pdf'
      && new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-'
      && new TextDecoder().decode(bytes.slice(pdfEnd - 5, pdfEnd)) === '%%EOF';
    if (!pdf && (!image || image.contentType !== m.mime || image.width < 1 || image.height < 1 || image.width * image.height > 50000000 || image.width > 12000 || image.height > 12000)) throw new Error('File signature or image dimensions are invalid. Choose a supported image or PDF.');
    // Write the exact bytes validated above, never COPY a mutable upload. Final keys are never presigned for PUT.
    const putCommand = new PutObjectCommand({
      Bucket: r2.bucket,
      Key: m.object_key,
      ContentType: m.mime,
      CacheControl: 'private, no-store',
      ContentDisposition: m.category === 'DOCUMENT' ? 'attachment' : 'inline',
      IfNoneMatch: '*',
    });
    const putResponse = await signedR2Request(r2, putCommand, 'put-final', {
      method: 'PUT',
      headers: {
        'Content-Type': m.mime,
        'Cache-Control': 'private, no-store',
        'Content-Disposition': m.category === 'DOCUMENT' ? 'attachment' : 'inline',
        'If-None-Match': '*',
      },
      body: bytes,
    });
    if (putResponse.status === 412) {
      await consumeR2Response(putResponse);
      const finalCommand = new GetObjectCommand({ Bucket: r2.bucket, Key: m.object_key, Range: `bytes=0-${m.bytes - 1}` });
      const finalResponse = await signedR2Request(r2, finalCommand, 'get-final', {
        method: 'GET',
        headers: { Range: `bytes=0-${m.bytes - 1}` },
      });
      if (!finalResponse.ok) throw new Error(`Final object verification failed (${finalResponse.status}).`);
      const stored = await consumeR2Response(finalResponse);
     if (!stored || stored.length !== m.bytes || await hash(stored) !== m.sha256) throw new Error('Final object integrity check failed.');
    } else if (!putResponse.ok) {
      await consumeR2Response(putResponse);
      throw new Error(`Final object creation failed (${putResponse.status}).`);
    } else {
      await consumeR2Response(putResponse);
    }
    await rpc('service_tenant_media_confirm_v1', { p_actor: context.user.id, p_media: m.id, p_action: 'COMPLETE', p_token: m.finalization_token });
    claim = null;
    // Staging URL remains short-lived; final records reference only immutable private keys.
    return jsonResponse(request, { id: m.id, verified: true });
   }
   if (operation === 'read') {
    if (!uuid(body.mediaId)) throw new Error('Invalid media reference.');
    const m = await rpc<Media>('service_tenant_media_read_v1', { p_actor: context.user.id, p_media: body.mediaId, p_aal: context.aal, p_purpose: typeof body.purpose === 'string' ? body.purpose : null });
    if (m.bucket !== r2.bucket || !keyValid(m.object_key)) throw new Error('Invalid private storage reference.');
    const url = await getSignedUrl(r2.client, new GetObjectCommand({ Bucket: r2.bucket, Key: m.object_key, ResponseCacheControl: 'private, no-store', ResponseContentType: m.mime, ResponseContentDisposition: 'inline' }), { expiresIn: 60 });
    return jsonResponse(request, { url, expiresIn: 60, mime: m.mime });
   }
   if (!await isActiveSuperAdmin(context) || body.confirm !== 'DELETE_ELIGIBLE_TENANT_MEDIA') return errorResponse(request, 403, 'admin_required', 'Explicit AAL2 administrator cleanup authorization required.');
   const draftDays = Number((Deno.env.get('TENANT_DRAFT_RETENTION_DAYS') ?? '').trim());
   const rejectedDays = Number((Deno.env.get('TENANT_REJECTED_RETENTION_DAYS') ?? '').trim());
   const staging = await rpc<Array<{id: string; bucket: string; uploadKey: string}>>('service_tenant_media_cleanup_v1', { p_action: 'STAGING', p_draft_days: draftDays, p_rejected_days: rejectedDays });
   for (const m of staging) {
    if (m.bucket !== r2.bucket || !keyValid(m.uploadKey) || !m.uploadKey.includes('/uploads/')) throw new Error('Cleanup refused an unexpected staging reference.');
    try { await r2.client.send(new DeleteObjectCommand({ Bucket: r2.bucket, Key: m.uploadKey })); } catch (error) { if (!isMissingObjectError(error)) throw error; }
    await rpc('service_tenant_media_cleanup_v1', { p_action: 'STAGING_COMPLETE', p_draft_days: draftDays, p_rejected_days: rejectedDays, p_media: m.id });
   }
   const rows = await rpc<Array<{ id: string; bucket: string; uploadKey: string; objectKey: string; token: string }>>('service_tenant_media_cleanup_v1', { p_action: 'CLAIM', p_draft_days: draftDays, p_rejected_days: rejectedDays });
   let deleted = 0;
   for (const m of rows) {
    if (m.bucket !== r2.bucket || !keyValid(m.uploadKey) || !keyValid(m.objectKey)) throw new Error('Cleanup refused an unexpected private storage reference.');
    for (const key of [m.uploadKey, m.objectKey]) { try { await r2.client.send(new DeleteObjectCommand({ Bucket: r2.bucket, Key: key })); } catch (error) { if (!isMissingObjectError(error)) throw error; } }
    await rpc('service_tenant_media_cleanup_v1', { p_action: 'COMPLETE', p_draft_days: draftDays, p_rejected_days: rejectedDays, p_media: m.id, p_token: m.token }); deleted++;
   }
   // Deleted drafts no longer have tenant_media rows. Their exact private keys
   // survive in a durable, service-only outbox until both R2 deletes succeed.
   const draftRows = await rpc<Array<{ id: string; bucket: string; uploadKey: string; objectKey: string; token: string }>>('service_tenant_draft_cleanup_v1', { p_action: 'CLAIM' });
   let draftMediaDeleted = 0;
   for (const m of draftRows) {
    if (m.bucket !== r2.bucket || !keyValid(m.uploadKey) || !keyValid(m.objectKey) || !m.uploadKey.includes('/uploads/')) throw new Error('Cleanup refused an unexpected private storage reference.');
    for (const key of [m.uploadKey, m.objectKey]) {
     try { await r2.client.send(new DeleteObjectCommand({ Bucket: r2.bucket, Key: key })); }
     catch (error) { if (!isMissingObjectError(error)) throw error; }
    }
    await rpc('service_tenant_draft_cleanup_v1', { p_action: 'COMPLETE', p_media: m.id, p_token: m.token });
    draftMediaDeleted++;
   }
   return jsonResponse(request, { deleted, draftMediaDeleted, stagingDeleted: staging.length, moreMayRemain: rows.length === 25 || staging.length === 25 || draftRows.length === 25 });
  } catch (error) {
   if (claim) { try { await rpc('service_tenant_media_confirm_v1', { p_actor: context.user.id, p_media: claim.id, p_action: 'RETRY', p_token: claim.finalization_token }); } catch { /* Durable lease permits recovery after timeout. */ } }
   const message = error instanceof Error ? error.message : '';
   const metadata = error && typeof error === 'object'
    ? error as { name?: unknown; $metadata?: { httpStatusCode?: number } }
    : undefined;
   const unavailable = (metadata?.$metadata?.httpStatusCode ?? 0) >= 500
    || message === 'Private tenant storage is not configured.'
    || error instanceof TypeError
    || ['AbortError', 'NetworkingError', 'TimeoutError'].includes(String(metadata?.name ?? ''));
   // Do not return SDK errors, object keys, SQL details, or signed URLs in diagnostics.
   const safe = /^(Tenant photograph|Upload |Uploaded |File signature|Invalid |Private tenant|Only your|Property unavailable|Record not found|Document not available|Too many|Final object|Stale upload|Explicit operational)/.test(message) && !message.includes('tenant-onboarding/') ? message : 'Private media request failed. Check your access and retry.';
   return unavailable
    ? errorResponse(request, 503, 'tenant_media_unavailable', 'Private media service is temporarily unavailable. Retry.')
    : errorResponse(request, 409, 'tenant_media_failed', safe);
  }
 };
}
