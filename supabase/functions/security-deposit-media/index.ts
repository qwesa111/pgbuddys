import { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from 'npm:@aws-sdk/client-s3@3.1189.0';
import { getSignedUrl } from 'npm:@aws-sdk/s3-request-presigner@3.1189.0';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { authenticate, consumeRateLimit } from '../_shared/auth.ts';
import { preflight, isAllowedOrigin, readJson, jsonResponse, errorResponse } from '../_shared/http.ts';
import { detectImage } from '../_shared/r2.ts';

type Media = { id: string; stay_id: string; property_id: string; bucket: string; upload_key: string; object_key: string;
 mime: string; bytes: number; sha256: string; status: string; expires_at: string; lease_token: string; stagingOnly?: boolean };
const digest = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
 .map(value => value.toString(16).padStart(2, '0')).join('');

Deno.serve(async request => {
 const options = preflight(request); if (options) return options;
 if (request.method !== 'POST') return errorResponse(request,405,'method_not_allowed','Use POST.');
 try {
  const body = await readJson(request);
  if (!body || !['upload','confirm','read','cleanup','cleanupAbandoned','cleanupScheduled'].includes(String(body.action))) return errorResponse(request,400,'invalid_request','Invalid proof operation.');
  const scheduled = body.action==='cleanupScheduled';
  const cleanupSecret = Deno.env.get('SECURITY_DEPOSIT_MEDIA_CLEANUP_SECRET');
  if (scheduled) {
   if (!cleanupSecret || request.headers.get('x-security-deposit-cleanup-secret') !== cleanupSecret) {
    return errorResponse(request,401,'cleanup_secret_required','Scheduled cleanup authentication failed.');
   }
  } else {
   if (!isAllowedOrigin(request.headers.get('origin'))) return errorResponse(request,403,'origin_denied','Application origin not allowed.');
  }
  const context = scheduled ? null : await authenticate(request);
  if (!scheduled && !context) return errorResponse(request,401,'sign_in_required','Sign in to continue.');
  if (context && !await consumeRateLimit(context,body.action==='read'?'read_url':'upload_url',30)) return errorResponse(request,429,'rate_limited','Wait before retrying.');
  const serviceClient = context?.serviceClient ?? createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{
   auth:{persistSession:false,autoRefreshToken:false},
  });
  const bucket = Deno.env.get('R2_PAYMENT_BUCKET_NAME');
  const endpoint = Deno.env.get('R2_ENDPOINT');
  const accessKeyId = Deno.env.get('R2_PAYMENT_ACCESS_KEY_ID');
  const secretAccessKey = Deno.env.get('R2_PAYMENT_SECRET_ACCESS_KEY');
  if (bucket!=='pgbuddy-payment-private' || !endpoint || !accessKeyId || !secretAccessKey
   || [Deno.env.get('R2_BUCKET_NAME'),Deno.env.get('R2_APPROVED_BUCKET_NAME'),Deno.env.get('R2_TENANT_BUCKET_NAME')].includes(bucket)) {
   return errorResponse(request,503,'storage_unavailable','Private payment storage is not configured.');
  }
  const client = new S3Client({endpoint,region:Deno.env.get('R2_REGION')||'auto',forcePathStyle:true,
   credentials:{accessKeyId,secretAccessKey},requestChecksumCalculation:'WHEN_REQUIRED',responseChecksumValidation:'WHEN_REQUIRED'});
  const rpc = async (action: string, input: Record<string,unknown>): Promise<Media> => {
   const {data,error} = await serviceClient.rpc('service_security_deposit_media_v1',{p_actor:context?.user.id ?? null,p_action:action,p_input:input});
   if (error) throw new Error(error.code==='42501'?'Proof access denied.':error.message);
   const m = data as Media;
   const prefix = `security-deposits/${m.property_id}/${m.stay_id}/${m.id}`;
   if (m.bucket!==bucket || m.upload_key!==`${prefix}/staging` || m.object_key!==`${prefix}/verified`) throw new Error('Invalid private media reference.');
   return m;
  };
  // Native Fetch avoids the SDK response-stream EOF issue during R2 confirmation.
  const readBytes = async (key: string, m: Media) => {
   const url = await getSignedUrl(client,new GetObjectCommand({Bucket:bucket,Key:key}),{expiresIn:60});
   const response = await fetch(url,{signal:AbortSignal.timeout(20000)});
   if (!response.ok || response.headers.get('content-type')?.split(';')[0]!==m.mime
    || Number(response.headers.get('content-length'))!==m.bytes) throw new Error('Uploaded size or MIME does not match.');
   const bytes = new Uint8Array(await response.arrayBuffer());
   if (bytes.length!==m.bytes || await digest(bytes)!==m.sha256) throw new Error('Uploaded content does not match.');
   const image = detectImage(bytes);
   if (!image || image.contentType!==m.mime || image.width<1 || image.height<1 || image.width>12000 || image.height>12000) throw new Error('Invalid image signature.');
   return bytes;
  };
  const cleanup = async (mediaId: unknown) => {
   const m = await rpc('CLEANUP_BEGIN',{mediaId});
   for (const key of m.stagingOnly?[m.upload_key]:[m.upload_key,m.object_key]) {
    const url = await getSignedUrl(client,new DeleteObjectCommand({Bucket:bucket,Key:key}),{expiresIn:60});
    const response = await fetch(url,{method:'DELETE',signal:AbortSignal.timeout(15000)});
    if (!response.ok && response.status!==404) throw new Error('Private cleanup failed; retry later.');
   }
   if (!m.stagingOnly) await rpc('CLEANUP_COMPLETE',{mediaId,token:m.lease_token});
   else await rpc('STAGING_COMPLETE',{mediaId});
  };
  if (body.action==='cleanupAbandoned') {
   const {data,error} = await serviceClient.rpc('service_security_deposit_cleanup_list_v1',{p_actor:context?.user.id ?? null});
   if (error) throw new Error('Cleanup list unavailable.');
   let cleaned=0;
   for (const id of (data||[]) as string[]) { try { await cleanup(id); cleaned++; } catch { /* Durable leases permit the next bounded sweep to retry. */ } }
   return jsonResponse(request,{cleaned});
  }
  if (body.action==='cleanupScheduled') {
   const {data,error} = await serviceClient.rpc('service_security_deposit_cleanup_scheduled_v1',{p_limit:20});
   if (error) throw new Error('Scheduled cleanup list unavailable.');
   let cleaned=0;
   for (const id of (data||[]) as string[]) { try { await cleanup(id); cleaned++; } catch { /* Durable leases permit the next hourly retry. */ } }
   return jsonResponse(request,{cleaned});
  }
  if (body.action==='upload') {
   let m: Media;
   try {
    m = await rpc('RESERVE',body);
   } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (!message.includes('Expired reservation requires physical cleanup')) throw error;
    const recovery = await rpc('RECOVER_RESERVE',body);
    if (!recovery) throw error;
    await cleanup(recovery.id);
    m = await rpc('RESERVE',body);
   }
   if (m.status==='VERIFIED') return jsonResponse(request,{id:m.id,verified:true});
   if (m.status!=='PENDING' || Date.parse(m.expires_at)<Date.now()+10000) throw new Error('Upload expired or verification is in progress.');
   const url = await getSignedUrl(client,new PutObjectCommand({Bucket:bucket,Key:m.upload_key,ContentType:m.mime}),
    {expiresIn:Math.min(300,Math.floor((Date.parse(m.expires_at)-Date.now())/1000))});
   return jsonResponse(request,{id:m.id,url});
  }
  if (body.action==='confirm') {
   const m = await rpc('BEGIN',body);
   if (m.status==='VERIFIED') return jsonResponse(request,{id:m.id,verified:true});
   const bytes = await readBytes(m.upload_key,m);
   const url = await getSignedUrl(client,new PutObjectCommand({Bucket:bucket,Key:m.object_key,ContentType:m.mime,CacheControl:'private, no-store',IfNoneMatch:'*'}),{expiresIn:60});
   const uploaded = await fetch(url,{method:'PUT',headers:{'Content-Type':m.mime,'Cache-Control':'private, no-store','If-None-Match':'*'},body:bytes,signal:AbortSignal.timeout(20000)});
   if (!uploaded.ok && uploaded.status!==412) throw new Error('Verified proof storage failed.');
   await readBytes(m.object_key,m);
   await rpc('COMPLETE',{mediaId:m.id,token:m.lease_token});
   return jsonResponse(request,{id:m.id,verified:true});
  }
  if (body.action==='read') {
   const m = await rpc('READ',body);
   const url = await getSignedUrl(client,new GetObjectCommand({Bucket:bucket,Key:m.object_key,ResponseCacheControl:'private, no-store',ResponseContentDisposition:'inline'}),{expiresIn:60});
   return jsonResponse(request,{url,expiresIn:60});
  }
  await cleanup(body.mediaId); return jsonResponse(request,{deleted:true});
 } catch (error) {
  const message = error instanceof Error ? error.message : 'Proof request failed.';
  // Never return provider URLs, credentials, or raw storage errors.
  const safe = /access denied|Upload expired|verification is in progress|Verification in progress|Uploaded (size|content)|Invalid image|lease|different values|Too many pending/.test(message);
  return errorResponse(request,400,'deposit_proof_failed',safe?message:'Payment proof could not be processed. Retry shortly.');
 }
});
