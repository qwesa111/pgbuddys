import { S3Client, PutObjectCommand, HeadObjectCommand, GetObjectCommand, DeleteObjectCommand } from 'npm:@aws-sdk/client-s3@3.1189.0';
import { getSignedUrl } from 'npm:@aws-sdk/s3-request-presigner@3.1189.0';
import { authenticate, isActiveOwner, isActiveSuperAdmin } from '../_shared/auth.ts';
import { preflight, isAllowedOrigin, readJson, jsonResponse, errorResponse } from '../_shared/http.ts';
import { detectImage } from '../_shared/r2.ts';

function r2() {
  const bucket = (Deno.env.get('R2_TENANT_BUCKET_NAME') ?? '').trim();
  const endpoint = (Deno.env.get('R2_ENDPOINT') ?? '').trim();
  const accessKeyId = (Deno.env.get('R2_TENANT_ACCESS_KEY_ID') ?? '').trim();
  const secretAccessKey = (Deno.env.get('R2_TENANT_SECRET_ACCESS_KEY') ?? '').trim();
  if (!bucket || !endpoint || !accessKeyId || !secretAccessKey) throw new Error('Private identity storage is not configured.');
  return {
    bucket,
    client: new S3Client({
      endpoint,
      region: Deno.env.get('R2_REGION') || 'auto',
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    }),
  };
}

const sha256 = async (bytes: Uint8Array) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).map((b) => b.toString(16).padStart(2, '0')).join('');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function uuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

Deno.serve(async (request) => {
  const options = preflight(request);
  if (options) return options;
  if (!isAllowedOrigin(request.headers.get('origin'))) return errorResponse(request, 403, 'origin_denied', 'Application origin not allowed.');
  if (request.method !== 'POST') return errorResponse(request, 405, 'method_not_allowed', 'Use POST.');
  let body: Record<string, unknown>;
  try { body = await readJson(request); }
  catch { return errorResponse(request, 400, 'invalid_json', 'Invalid request body.'); }
  const action = body.action;
  try {
    const storage = r2();
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const rpc = async (name: string, args: Record<string, unknown>) => {
      const response = await fetch(`${supabaseUrl}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      });
      if (!response.ok) throw new Error(await response.text());
      return response.json();
    };
    if (action === 'cleanup') {
      const expectedSecret = Deno.env.get('PHOTO_CLEANUP_SECRET') ?? '';
      const providedSecret = request.headers.get('x-photo-cleanup-secret') ?? '';
      if (!expectedSecret || providedSecret !== expectedSecret) {
        return errorResponse(request, 401, 'cleanup_authentication_required', 'Cleanup authentication required.');
      }
      const claims = await rpc('service_owner_identity_media_cleanup_claim_v1', { p_limit: 25 }) as Array<{
        id: string;
        media_id?: string;
        queue?: boolean;
        bucket?: string;
        upload_key: string;
        object_key: string;
        deletion_claim_token: string;
      }>;
      for (const claim of claims) {
        try {
          if (claim.queue || claim.upload_key) {
            await storage.client.send(new DeleteObjectCommand({ Bucket: claim.bucket ?? storage.bucket, Key: claim.upload_key }));
          }
          await storage.client.send(new DeleteObjectCommand({ Bucket: claim.bucket ?? storage.bucket, Key: claim.object_key }));
          await rpc('service_owner_identity_media_cleanup_complete_v1', {
        p_media_id: claim.media_id ?? claim.id,
            p_claim_token: claim.deletion_claim_token,
          });
        } catch {
          // Leave the deletion claim to expire for retry.
        }
      }
      const stagingClaims = await rpc('service_owner_identity_media_staging_cleanup_claim_v1', { p_limit: 25 }) as Array<{
        id: string;
        media_id: string;
        bucket: string;
        upload_key: string;
        deletion_claim_token: string;
        staging: boolean;
      }>;
      for (const claim of stagingClaims) {
        try {
          await storage.client.send(new DeleteObjectCommand({ Bucket: claim.bucket ?? storage.bucket, Key: claim.upload_key }));
          await rpc('service_owner_identity_media_staging_cleanup_complete_v1', {
            p_media_id: claim.media_id,
            p_claim_token: claim.deletion_claim_token,
          });
        } catch {
          // Leave the claim to expire for retry.
        }
      }
      return jsonResponse(request, { processed: claims.length + stagingClaims.length }, 200);
    }
    let actor;
    try { actor = await authenticate(request); }
    catch (error) { return errorResponse(request, 401, 'authentication_required', error instanceof Error ? error.message : 'Authentication required.'); }
    if (!actor?.user?.id) {
      return errorResponse(request, 401, 'authentication_required', 'Authentication required.');
    }
    if (action === 'read') {
      const adminRead = body.adminRead === true;
      if (!adminRead && !await isActiveOwner(actor)) {
        return errorResponse(request, 403, 'owner_required', 'Active owner authorization required.');
      }
      if (adminRead && !await isActiveSuperAdmin(actor)) {
        return errorResponse(request, 403, 'admin_required', 'Active AAL2 Super Admin required.');
      }
    } else if (!await isActiveOwner(actor)) {
      return errorResponse(request, 403, 'owner_required', 'Active owner authorization required.');
    }
    if (action === 'reserve') {
      if (!uuid(body.verificationId) || !uuid(body.requestKey)) {
        return errorResponse(request, 400, 'invalid_reservation_id', 'Invalid verification revision or request key.');
      }
      if (typeof body.category !== 'string'
        || typeof body.captureSource !== 'string'
        || typeof body.filename !== 'string'
        || typeof body.mime !== 'string'
        || typeof body.bytes !== 'number'
        || typeof body.sha256 !== 'string'
        || (body.replacesMediaId !== null && body.replacesMediaId !== undefined && !uuid(body.replacesMediaId))) {
        return errorResponse(request, 400, 'invalid_reservation_metadata', 'Invalid owner identity media metadata.');
      }
      if (body.category === 'DOCUMENT' && (typeof body.documentType !== 'string' || body.documentType.length === 0)) {
        return errorResponse(request, 400, 'invalid_document_type', 'Government ID type is required.');
      }
      const media = await rpc('service_owner_identity_media_reserve_v1', {
        p_actor: actor.user.id,
        p_owner_id: actor.user.id,
        p_verification_id: body.verificationId,
        p_request_key: body.requestKey,
        p_category: body.category,
        p_document_type: body.documentType ?? null,
        p_document_description: body.documentDescription ?? null,
        p_capture_source: body.captureSource,
        p_filename: body.filename,
        p_mime: body.mime,
        p_bytes: body.bytes,
        p_sha256: body.sha256,
        p_bucket: storage.bucket,
        p_replaces_media_id: body.replacesMediaId ?? null,
      });
      const uploadUrl = await getSignedUrl(storage.client, new PutObjectCommand({
        Bucket: storage.bucket,
        Key: media.upload_key,
        ContentType: media.mime,
      }), { expiresIn: 300 });
      return jsonResponse(request, { media, uploadUrl }, 200);
    }
    if (action === 'confirm') {
      if (!uuid(body.mediaId)) return errorResponse(request, 400, 'invalid_media_id', 'Invalid media ID.');
      const media = await rpc('service_owner_identity_media_confirm_v1', {
        p_actor: actor.user.id, p_media_id: body.mediaId, p_action: 'BEGIN', p_finalization_token: null,
      });
      const stagingUrl = await getSignedUrl(storage.client, new GetObjectCommand({
        Bucket: storage.bucket, Key: media.upload_key,
      }), { expiresIn: 60 });
      const objectResponse = await fetch(stagingUrl, { method: 'GET', signal: AbortSignal.timeout(15000) });
      if (!objectResponse.ok) throw new Error('Uploaded identity media could not be verified.');
      const bytes = new Uint8Array(await objectResponse.arrayBuffer());
      if (bytes.length !== media.bytes || await sha256(bytes) !== media.sha256) {
        throw new Error('Uploaded identity media integrity verification failed.');
      }
      if (media.mime === 'application/pdf') {
        if (String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-' || bytes.length > 10 * 1024 * 1024)
          throw new Error('Invalid identity PDF.');
      } else {
        const image = detectImage(bytes);
        if (!image || image.contentType !== media.mime
          || image.width < 1 || image.height < 1
          || image.width * image.height > 50_000_000
          || image.width > 32_768 || image.height > 32_768) {
          throw new Error('Invalid identity image signature or dimensions.');
        }
      }
      await storage.client.send(new PutObjectCommand({
        Bucket: storage.bucket,
        Key: media.object_key,
        ContentType: media.mime,
        CacheControl: 'private, no-store',
        Body: bytes,
      }));
      const finalHead = await storage.client.send(new HeadObjectCommand({
        Bucket: storage.bucket, Key: media.object_key,
      }));
      if (finalHead.ContentLength !== bytes.length) throw new Error('Final identity media verification failed.');
      const completed = await rpc('service_owner_identity_media_confirm_v1', {
        p_actor: actor.user.id,
        p_media_id: body.mediaId,
        p_action: 'COMPLETE',
        p_finalization_token: media.finalization_token,
      });
      await storage.client.send(new DeleteObjectCommand({ Bucket: storage.bucket, Key: media.upload_key }));
      return jsonResponse(request, { media: completed }, 200);
    }
    if (action === 'read') {
      const mediaId = body.mediaId;
      const adminRead = body.adminRead === true;
      if (!uuid(mediaId)) return errorResponse(request, 400, 'invalid_media_id', 'Invalid media ID.');
      let query = actor.serviceClient
        .from('owner_identity_media')
        .select('*')
        .eq('id', mediaId);
      if (!adminRead) query = query.eq('owner_id', actor.user.id);
      const { data: rows, error } = await query.limit(1);
      if (error) throw error;
      const media = Array.isArray(rows) ? rows[0] : null;
      if (!media || media.upload_status !== 'VERIFIED') throw new Error('Identity media is unavailable.');
      const url = await getSignedUrl(storage.client, new GetObjectCommand({
        Bucket: storage.bucket,
        Key: media.object_key,
        ResponseContentDisposition: `inline; filename="${String(media.filename).replaceAll('"', '')}"`,
      }), { expiresIn: 300 });
      return jsonResponse(request, { url, expiresIn: 300 }, 200);
    }
    if (action === 'remove') {
      const mediaId = body.mediaId;
      if (!uuid(mediaId)) return errorResponse(request, 400, 'invalid_media_id', 'Invalid media ID.');
      const { data: rows, error } = await actor.serviceClient
        .from('owner_identity_media')
        .select('*')
        .eq('id', mediaId)
        .eq('owner_id', actor.user.id)
        .limit(1);
      if (error) throw error;
      const media = Array.isArray(rows) ? rows[0] : null;
      if (!media) throw new Error('Identity media is unavailable.');
      await storage.client.send(new DeleteObjectCommand({ Bucket: storage.bucket, Key: media.upload_key }));
      await storage.client.send(new DeleteObjectCommand({ Bucket: storage.bucket, Key: media.object_key }));
      return jsonResponse(request, { removed: true }, 200);
    }
    return errorResponse(request, 400, 'invalid_action', 'Invalid owner identity media action.');
  } catch (error) {
    return errorResponse(request, 400, 'owner_identity_media_failed', error instanceof Error ? error.message : 'Identity media operation failed.');
  }
});
