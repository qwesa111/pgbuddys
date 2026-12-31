import { createClient } from 'npm:@supabase/supabase-js@2';
import { importPKCS8, SignJWT } from 'npm:jose@5';
import { authenticate, isActiveSuperAdmin } from '../_shared/auth.ts';
import { preflight, isAllowedOrigin, errorResponse, jsonResponse } from '../_shared/http.ts';

const CLAIM_BATCH_SIZE = clampEnvNumber('NOTIFICATION_CLAIM_BATCH_SIZE', 50, 1, 50);
const CLAIM_ROWS_SIZE = 50;
const CAMPAIGN_BATCH_SIZE = clampEnvNumber('NOTIFICATION_CAMPAIGN_BATCH_SIZE', 100, 1, 500);
const FCM_CONCURRENCY = 5;
const MAX_PROCESSING_MS = clampEnvNumber('NOTIFICATION_MAX_PROCESSING_MS', 90000, 10000, 110000);
const COMPLETION_RESERVE_MS = 4000;
const MIN_SEND_WINDOW_MS = 5000;
const OAUTH_REFRESH_SAFETY_MS = MAX_PROCESSING_MS + 60000;
const CLAIM_RELEASE_DELAY_SECONDS = 60;
const MAX_FCM_TTL_SECONDS = 2419200;

type OAuthCache = { accessToken: string; expiresAtMs: number };
type QueueRow = {
  queue_id: number;
  app_notification_id: string;
  logical_notification_id: string;
  fcm_token: string | null;
  token_generation: string;
  category: string | null;
  event_type: string | null;
  priority: string | null;
  channel_id: string;
  route_authorization_key: string;
  claim_until: string;
  expires_at: string | null;
};
type FcmResult =
  | { kind: 'accepted'; messageId: string | null }
  | { kind: 'invalid_token' }
  | { kind: 'systemic'; code: string }
  | { kind: 'failure'; code: string; retryAfterSeconds: number; permanent: boolean };
type WorkerCounters = {
  accepted: number;
  failed: number;
  invalidTokens: number;
  suppressed: number;
  cancelled: number;
  expiredClaims: number;
  ambiguousAcceptances: number;
  completionFailures: number;
};

class SystemicFailure extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

let oauthCache: OAuthCache | null = null;

function clampEnvNumber(name: string, fallback: number, minimum: number, maximum: number): number {
  const parsed = Number(Deno.env.get(name) || fallback);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.trunc(parsed)));
}

function constantTimeEqual(candidate: string, expected: string): boolean {
  if (!candidate || !expected || candidate.length > 1024 || expected.length > 1024) return false;
  let mismatch = candidate.length ^ expected.length;
  const length = Math.max(candidate.length, expected.length);
  for (let i = 0; i < length; i++) mismatch |= (candidate.charCodeAt(i) || 0) ^ (expected.charCodeAt(i) || 0);
  return mismatch === 0;
}

function safePushTemplate(category: unknown, eventType: unknown): { title: string; body: string } {
  const c = typeof category === 'string' ? category : '';
  const e = typeof eventType === 'string' ? eventType : '';
  if (e === 'OWNER_NOTICE' || c === 'NOTICE') {
    return { title: 'PG notice', body: 'A new notice is available from your PG.' };
  }
  if (c === 'RENT' || c === 'RENT_PAYMENT' || c === 'RENT_REMINDER') {
    return { title: 'Rent update', body: 'Your rent payment status has been updated.' };
  }
  if (c === 'COMPLAINT') {
    return { title: 'Complaint update', body: 'Your complaint status has been updated.' };
  }
  if (c === 'CHECKOUT') {
    return { title: 'Checkout update', body: 'Your checkout request has been updated.' };
  }
  if (c === 'PARCEL') {
    if (e === 'REQUEST_CREATED') return { title: 'New parcel request', body: 'A parcel request needs your attention.' };
    if (e === 'RECEIVED') return { title: 'Parcel received', body: 'Your PG owner has received your parcel.' };
    if (e === 'COLLECTED') return { title: 'Parcel collected', body: 'Your parcel has been marked as collected.' };
    if (e === 'REQUEST_CANCELLED') return { title: 'Parcel request cancelled', body: 'A parcel request was cancelled.' };
    return { title: 'Parcel update', body: 'Open PG Buddy to view the latest parcel update.' };
  }
  if (c === 'VISITOR') {
    if (e === 'REQUEST_CREATED') return { title: 'New visitor request', body: 'A visitor pass request needs your attention.' };
    if (e === 'REQUEST_APPROVED') return { title: 'Visitor pass approved', body: 'Your approved visitor QR pass is ready.' };
    if (e === 'REQUEST_REJECTED') return { title: 'Visitor request rejected', body: "Open PG Buddy to view the owner's reason." };
    if (e === 'CHECKED_IN') return { title: 'Visitor checked in', body: 'Your visitor has checked in at the PG.' };
    if (e === 'CHECKED_OUT') return { title: 'Visitor checked out', body: 'Your visitor has checked out of the PG.' };
    if (e === 'REQUEST_CANCELLED') return { title: 'Visitor request cancelled', body: 'A visitor request was cancelled.' };
    if (e === 'PASS_REVOKED') return { title: 'Visitor pass revoked', body: 'Your visitor pass is no longer valid.' };
    return { title: 'Visitor update', body: 'Open PG Buddy to view the latest visitor update.' };
  }
  if (c.startsWith('JOIN') || e.includes('JOIN') || e.includes('ONBOARD')) {
    return { title: 'Joining request update', body: 'Your joining request status has been updated.' };
  }
  if (c === 'ANNOUNCEMENT' || c === 'STARTUP_EVENTS' || c === 'STARTUP_EVENT' || c === 'EVENT') {
    return { title: 'PG Buddy announcement', body: 'A new announcement is available.' };
  }
  return { title: 'PG Buddy update', body: 'Open PG Buddy to view the latest update.' };
}

async function getFcmAccessToken(): Promise<string> {
  const nowMs = Date.now();
  if (oauthCache && oauthCache.expiresAtMs - nowMs > OAUTH_REFRESH_SAFETY_MS) {
    return oauthCache.accessToken;
  }

  const clientEmail = Deno.env.get('FCM_CLIENT_EMAIL');
  const privateKey = Deno.env.get('FCM_PRIVATE_KEY')?.replace(/\\n/g, '\n');
  if (!clientEmail || !privateKey) throw new SystemicFailure('FCM_CONFIGURATION');

  try {
    const key = await importPKCS8(privateKey, 'RS256');
    const nowSeconds = Math.floor(nowMs / 1000);
    const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/firebase.messaging' })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(clientEmail)
      .setAudience('https://oauth2.googleapis.com/token')
      .setIssuedAt(nowSeconds)
      .setExpirationTime(nowSeconds + 3600)
      .sign(key);
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new SystemicFailure('FCM_OAUTH_FAILURE');
    const data: unknown = await response.json();
    if (!data || typeof data !== 'object') throw new SystemicFailure('FCM_OAUTH_FAILURE');
    const token = (data as { access_token?: unknown }).access_token;
    const expiresIn = (data as { expires_in?: unknown }).expires_in;
    if (typeof token !== 'string' || typeof expiresIn !== 'number'
        || expiresIn * 1000 <= OAUTH_REFRESH_SAFETY_MS) {
      throw new SystemicFailure('FCM_OAUTH_FAILURE');
    }
    oauthCache = { accessToken: token, expiresAtMs: Date.now() + expiresIn * 1000 };
    return token;
  } catch (error) {
    if (error instanceof SystemicFailure) throw error;
    throw new SystemicFailure('FCM_OAUTH_FAILURE');
  }
}

function parseRetryAfter(value: string | null): number {
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(3600, Math.trunc(seconds));
  const dateMs = Date.parse(value);
  if (Number.isFinite(dateMs)) return Math.min(3600, Math.max(0, Math.ceil((dateMs - Date.now()) / 1000)));
  return 0;
}

function getFcmTtlSeconds(expiresAt: string | null): number {
  if (expiresAt === null) return MAX_FCM_TTL_SECONDS;
  const expiresAtMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresAtMs)) throw new SystemicFailure('QUEUE_EXPIRY_INVALID');
  return Math.min(MAX_FCM_TTL_SECONDS, Math.max(0, Math.floor((expiresAtMs - Date.now()) / 1000)));
}

function getNotificationLink(notificationId: string): string | undefined {
  const configuredBaseUrl = Deno.env.get('APP_BASE_URL');
  if (!configuredBaseUrl) return undefined;
  try {
    const baseUrl = new URL(configuredBaseUrl);
    if (baseUrl.protocol !== 'https:' && baseUrl.hostname !== 'localhost'
        && baseUrl.hostname !== '127.0.0.1') {
      throw new Error('Production application origin must use HTTPS.');
    }
    const target = new URL('/', baseUrl.origin);
    target.searchParams.set('notificationId', notificationId);
    return target.href;
  } catch {
    throw new SystemicFailure('APP_BASE_URL_CONFIGURATION');
  }
}

async function classifyFcmResponse(response: Response): Promise<FcmResult> {
  let payload: Record<string, unknown> | null = null;
  try {
    const value: unknown = await response.json();
    if (value && typeof value === 'object') payload = value as Record<string, unknown>;
  } catch {
    payload = null;
  }
  if (response.ok) {
    const name = typeof payload?.name === 'string' ? payload.name.slice(0, 512) : null;
    return { kind: 'accepted', messageId: name };
  }

  const errorObject = payload?.error && typeof payload.error === 'object'
    ? payload.error as Record<string, unknown>
    : null;
  const status = typeof errorObject?.status === 'string' ? errorObject.status : '';
  const details = Array.isArray(errorObject?.details) ? errorObject.details : [];
  const detailCodes = details.flatMap((detail) => {
    if (!detail || typeof detail !== 'object') return [];
    const record = detail as Record<string, unknown>;
    if (record['@type'] !== 'type.googleapis.com/google.firebase.fcm.v1.FcmError') return [];
    return typeof record.errorCode === 'string' ? [record.errorCode] : [];
  });

  if (detailCodes.includes('UNREGISTERED')) return { kind: 'invalid_token' };
  if (status === 'UNAUTHENTICATED' || status === 'PERMISSION_DENIED'
      || status === 'SENDER_ID_MISMATCH' || detailCodes.includes('SENDER_ID_MISMATCH')
      || response.status === 401 || response.status === 403 || response.status === 404) {
    return { kind: 'systemic', code: status || 'FCM_PROJECT_CONFIGURATION' };
  }
  const retryAfterSeconds = parseRetryAfter(response.headers.get('retry-after'));
  if (status === 'RESOURCE_EXHAUSTED' || response.status === 429) {
    return { kind: 'failure', code: 'RATE_LIMITED', retryAfterSeconds: retryAfterSeconds || 60, permanent: false };
  }
  if (response.status >= 500) {
    return { kind: 'failure', code: 'FCM_SERVER_ERROR', retryAfterSeconds: retryAfterSeconds || 30, permanent: false };
  }
  if (status === 'INVALID_ARGUMENT' || status === 'FAILED_PRECONDITION') {
    return { kind: 'failure', code: status, retryAfterSeconds, permanent: true };
  }
  return {
    kind: 'failure',
    code: status || 'FCM_REQUEST_REJECTED',
    retryAfterSeconds,
    permanent: true,
  };
}

function parseQueueRows(data: unknown): QueueRow[] {
  if (!Array.isArray(data)) throw new SystemicFailure('QUEUE_RESPONSE_INVALID');
  return data.map((item): QueueRow => {
    if (!item || typeof item !== 'object') throw new SystemicFailure('QUEUE_RESPONSE_INVALID');
    const row = item as Record<string, unknown>;
    if (typeof row.queue_id !== 'number'
      || typeof row.app_notification_id !== 'string'
      || typeof row.logical_notification_id !== 'string'
      || typeof row.token_generation !== 'string'
      || typeof row.channel_id !== 'string'
      || typeof row.route_authorization_key !== 'string'
      || typeof row.claim_until !== 'string'
      || (row.expires_at !== null && typeof row.expires_at !== 'string')
      || (row.fcm_token !== null && typeof row.fcm_token !== 'string')) {
      throw new SystemicFailure('QUEUE_RESPONSE_INVALID');
    }
    return {
      queue_id: row.queue_id,
      app_notification_id: row.app_notification_id,
      logical_notification_id: row.logical_notification_id,
      fcm_token: row.fcm_token as string | null,
      token_generation: row.token_generation,
      category: typeof row.category === 'string' ? row.category : null,
      event_type: typeof row.event_type === 'string' ? row.event_type : null,
      priority: typeof row.priority === 'string' ? row.priority : null,
      channel_id: row.channel_id,
      route_authorization_key: row.route_authorization_key,
      claim_until: row.claim_until,
      expires_at: row.expires_at as string | null,
    };
  });
}

function parseClaim(data: unknown): { claimToken: string; count: number } {
  if (!data || typeof data !== 'object') throw new SystemicFailure('CLAIM_RESPONSE_INVALID');
  const record = data as Record<string, unknown>;
  if (typeof record.claimToken !== 'string' || typeof record.count !== 'number') {
    throw new SystemicFailure('CLAIM_RESPONSE_INVALID');
  }
  return { claimToken: record.claimToken, count: record.count };
}

function failureResponse(request: Request, counters: WorkerCounters, releasedClaims: number): Response {
  return jsonResponse(request, {
    error: {
      code: 'notification_temporarily_unavailable',
      message: 'Push processing will retry',
    },
    ...counters,
    releasedClaims,
    systemicFailure: true,
  }, 503);
}

type CompletionResult = 'updated' | 'cancelled';

async function complete(
  client: ReturnType<typeof createClient>,
  args: Record<string, unknown>,
): Promise<CompletionResult> {
  const result = await client.rpc('notification_push_complete_v1', args);
  if (result.error) throw new SystemicFailure('COMPLETION_RPC_FAILURE');
  if (!result.data || typeof result.data !== 'object') {
    throw new SystemicFailure('COMPLETION_RESULT_INVALID');
  }
  const completion = result.data as { updated?: unknown; terminal?: unknown; state?: unknown };
  if (completion.updated === true) return 'updated';
  if (completion.terminal === true && completion.state === 'CANCELLED') return 'cancelled';
  throw new SystemicFailure('CLAIM_NO_LONGER_OWNED');
}

async function releaseUnprocessed(
  client: ReturnType<typeof createClient>,
  claimToken: string,
  queueIds: number[] | null,
): Promise<number> {
  if (queueIds && queueIds.length === 0) return 0;
  const result = await client.rpc('notification_push_release_claims_v1', {
    p_claim_token: claimToken,
    p_queue_ids: queueIds,
    p_retry_after_seconds: CLAIM_RELEASE_DELAY_SECONDS,
  });
  if (result.error || typeof result.data !== 'number') {
    throw new SystemicFailure('CLAIM_RELEASE_FAILURE');
  }
  return result.data;
}

async function sendFcm(
  projectId: string,
  accessToken: string,
  row: QueueRow,
  timeoutMs: number,
  ttlSeconds: number,
): Promise<FcmResult> {
  const template = safePushTemplate(row.category, row.event_type);
  const isNotice = row.category === 'NOTICE' || row.event_type === 'OWNER_NOTICE';
  const payload = {
    message: {
      token: row.fcm_token,
      notification: template,
      android: {
        ttl: `${ttlSeconds}s`,
        priority: isNotice || row.priority === 'URGENT' || row.priority === 'HIGH' ? 'high' : 'normal',
        notification: {
          channel_id: row.channel_id,
          sound: ['pgbuddy_notices_v2', 'pgbuddy_notices_v3'].includes(row.channel_id)
            ? 'pgbuddy_notice'
            : 'default',
          ...(isNotice ? { notification_priority: 'PRIORITY_HIGH' } : {}),
          tag: row.logical_notification_id,
        },
      },
      webpush: {
        headers: { TTL: `${ttlSeconds}` },
        notification: {
          title: template.title,
          body: template.body,
          icon: '/favicon.ico',
          tag: row.logical_notification_id,
          renotify: false,
        },
        fcm_options: { link: getNotificationLink(row.app_notification_id) },
      },
      data: {
        appNotificationId: row.app_notification_id,
        category: row.category || 'GENERAL',
        eventType: row.event_type || '',
        channelId: row.channel_id,
        referenceKey: row.route_authorization_key || 'GENERAL:',
      },
    },
  };
  const response = await fetch(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  return classifyFcmResponse(response);
}

Deno.serve(async (request) => {
  const requestStartedAt = Date.now();
  const deadlineAt = requestStartedAt + MAX_PROCESSING_MS;
  const options = preflight(request);
  if (options) return options;
  if (request.method !== 'POST' || !isAllowedOrigin(request.headers.get('origin'))) {
    return errorResponse(request, 403, 'denied', 'Request denied');
  }

  let client: ReturnType<typeof createClient> | null = null;
  let claimToken: string | null = null;
  let rows: QueueRow[] = [];
  const counters: WorkerCounters = {
    accepted: 0,
    failed: 0,
    invalidTokens: 0,
    suppressed: 0,
    cancelled: 0,
    expiredClaims: 0,
    ambiguousAcceptances: 0,
    completionFailures: 0,
  };
  const unsent = new Set<number>();
  let systemicFailure = false;
  let releasedClaims = 0;

  try {
    const jobSecret = Deno.env.get('NOTIFICATION_JOB_SECRET');
    const jobHeader = request.headers.get('x-notification-job-secret');
    if (jobHeader !== null) {
      if (!jobSecret || !constantTimeEqual(jobHeader, jobSecret)) {
        return errorResponse(request, 403, 'scheduler_denied', 'Scheduled worker denied');
      }
    } else {
      const context = await authenticate(request);
      if (!context || !await isActiveSuperAdmin(context)) {
        return errorResponse(request, 403, 'admin_required', 'Active AAL2 Super Admin required');
      }
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !serviceRoleKey) throw new SystemicFailure('DATABASE_CONFIGURATION');
    client = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const campaignResult = await client.rpc('notification_campaign_expand_v1', {
      p_batch_size: CAMPAIGN_BATCH_SIZE,
    });
    if (campaignResult.error) throw new SystemicFailure('CAMPAIGN_EXPANSION_FAILURE');
    const reminderResult = await client.rpc('notification_rent_reminders_v1', { p_batch_limit: 500 });
    if (reminderResult.error) throw new SystemicFailure('REMINDER_RPC_FAILURE');
    const cleanupResult = await client.rpc('notification_push_cleanup_expired_v1', { p_batch_limit: 500 });
    if (cleanupResult.error) throw new SystemicFailure('QUEUE_CLEANUP_FAILURE');
    const recoverResult = await client.rpc('notification_push_recover_leases_v1');
    if (recoverResult.error) throw new SystemicFailure('LEASE_RECOVERY_FAILURE');

    const projectId = Deno.env.get('FCM_PROJECT_ID');
    if (!projectId) throw new SystemicFailure('FCM_CONFIGURATION');
    const accessToken = await getFcmAccessToken();

    const claimResult = await client.rpc('notification_push_claim_v1', { p_limit: CLAIM_BATCH_SIZE });
    if (claimResult.error) throw new SystemicFailure('CLAIM_RPC_FAILURE');
    const claim = parseClaim(claimResult.data);
    claimToken = claim.claimToken;
    if (claim.count <= 0) {
      return jsonResponse(request, { ...counters, releasedClaims: 0, systemicFailure: false });
    }

    const rowsResult = await client.rpc('notification_push_claim_rows_v2', {
      p_claim_token: claimToken,
      p_limit: CLAIM_ROWS_SIZE,
    });
    if (rowsResult.error) {
      releasedClaims = await releaseUnprocessed(client, claimToken, null);
      return failureResponse(request, counters, releasedClaims);
    }
    rows = parseQueueRows(rowsResult.data);
    if (rows.length === 0) {
      releasedClaims = await releaseUnprocessed(client, claimToken, null);
      return jsonResponse(request, { ...counters, releasedClaims, systemicFailure: false });
    }
    for (const row of rows) unsent.add(row.queue_id);

    const processOne = async (row: QueueRow): Promise<void> => {
      if (systemicFailure || unsent.has(row.queue_id) === false) return;
      const claimExpiry = Date.parse(row.claim_until);
      let availableMs = Math.min(deadlineAt - Date.now(), claimExpiry - Date.now());
      if (availableMs < MIN_SEND_WINDOW_MS + COMPLETION_RESERVE_MS) return;

      let validation;
      try {
        validation = await client!.rpc('notification_push_revalidate_v2', {
          p_queue_id: row.queue_id,
          p_claim_token: claimToken,
        });
      } catch {
        systemicFailure = true;
        return;
      }
      if (validation.error) {
        systemicFailure = true;
        return;
      }
      const status = validation.data && typeof validation.data === 'object'
        ? (validation.data as { status?: unknown }).status
        : null;
      if (status === 'QUEUE_CANCELLED') {
        unsent.delete(row.queue_id);
        counters.cancelled++;
        return;
      }
      if (status === 'EXPIRED_CLAIM') {
        counters.expiredClaims++;
        return;
      }
      if (status === 'INELIGIBLE' || status === 'CANCELLED') {
        try {
          const completion = await complete(client!, {
            p_queue_id: row.queue_id,
            p_claim_token: claimToken,
            p_outcome: status === 'CANCELLED' ? 'CANCEL' : 'SUPPRESS',
            p_error_code: status,
          });
          unsent.delete(row.queue_id);
          if (status === 'CANCELLED' || completion === 'cancelled') counters.cancelled++;
          else counters.suppressed++;
        } catch {
          systemicFailure = true;
          counters.completionFailures++;
        }
        return;
      }
      if (status !== 'ELIGIBLE') {
        systemicFailure = true;
        return;
      }

      if (!row.fcm_token || row.fcm_token.length > 4096) {
        try {
          const completion = await complete(client!, {
            p_queue_id: row.queue_id,
            p_claim_token: claimToken,
            p_outcome: 'SUPPRESS',
            p_error_code: 'INVALID_DEVICE_DATA',
          });
          unsent.delete(row.queue_id);
          if (completion === 'cancelled') counters.cancelled++;
          else counters.suppressed++;
        } catch {
          systemicFailure = true;
          counters.completionFailures++;
        }
        return;
      }

      availableMs = Math.min(deadlineAt - Date.now(), claimExpiry - Date.now());
      if (systemicFailure || availableMs < MIN_SEND_WINDOW_MS + COMPLETION_RESERVE_MS) return;
      const timeoutMs = Math.min(15000, availableMs - COMPLETION_RESERVE_MS);
      const ttlSeconds = getFcmTtlSeconds(row.expires_at);
      if (ttlSeconds === 0) {
        try {
          const completion = await complete(client!, {
            p_queue_id: row.queue_id,
            p_claim_token: claimToken,
            p_outcome: 'SUPPRESS',
            p_error_code: 'EXPIRED',
          });
          unsent.delete(row.queue_id);
          if (completion === 'cancelled') counters.cancelled++;
          else counters.suppressed++;
        } catch {
          systemicFailure = true;
          counters.completionFailures++;
        }
        return;
      }

      let result: FcmResult;
      try {
        result = await sendFcm(projectId, accessToken, row, timeoutMs, ttlSeconds);
      } catch {
        unsent.delete(row.queue_id);
        counters.ambiguousAcceptances++;
        try {
          const completion = await complete(client!, {
            p_queue_id: row.queue_id,
            p_claim_token: claimToken,
            p_outcome: 'RETRY',
            p_error_code: 'FCM_REQUEST_UNCERTAIN',
            p_retry_after_seconds: 45,
          });
          if (completion === 'cancelled') counters.cancelled++;
          else counters.failed++;
        } catch {
          systemicFailure = true;
          counters.completionFailures++;
        }
        return;
      }

      if (result.kind === 'systemic') {
        systemicFailure = true;
        return;
      }
      unsent.delete(row.queue_id);
      try {
        if (result.kind === 'accepted') {
          try {
            const completion = await complete(client!, {
              p_queue_id: row.queue_id,
              p_claim_token: claimToken,
              p_outcome: 'FCM_ACCEPTED',
              p_error_code: null,
              p_fcm_message_id: result.messageId,
            });
            if (completion === 'cancelled') {
              counters.ambiguousAcceptances++;
              counters.cancelled++;
            } else {
              counters.accepted++;
            }
          } catch {
            counters.ambiguousAcceptances++;
            counters.completionFailures++;
            systemicFailure = true;
          }
        } else if (result.kind === 'invalid_token') {
          const completion = await complete(client!, {
            p_queue_id: row.queue_id,
            p_claim_token: claimToken,
            p_outcome: 'INVALID_TOKEN',
            p_error_code: 'UNREGISTERED',
          });
          if (completion === 'cancelled') counters.cancelled++;
          else counters.invalidTokens++;
        } else {
          const completion = await complete(client!, {
            p_queue_id: row.queue_id,
            p_claim_token: claimToken,
            p_outcome: result.permanent ? 'PERMANENT_FAILURE' : 'RETRY',
            p_error_code: result.code,
            p_retry_after_seconds: result.retryAfterSeconds || (result.permanent ? 0 : 30),
          });
          if (completion === 'cancelled') counters.cancelled++;
          else counters.failed++;
        }
      } catch {
        counters.completionFailures++;
        systemicFailure = true;
      }
    };

    let cursor = 0;
    const workers = Array.from({ length: Math.min(FCM_CONCURRENCY, rows.length) }, async () => {
      while (cursor < rows.length && !systemicFailure) {
        const index = cursor++;
        await processOne(rows[index]);
      }
    });
    await Promise.all(workers);

    if (unsent.size > 0) {
      try {
        releasedClaims = await releaseUnprocessed(client, claimToken, [...unsent]);
      } catch {
        systemicFailure = true;
      }
    }
    const result = {
      ...counters,
      releasedClaims,
      systemicFailure,
    };
    if (systemicFailure || counters.completionFailures > 0) {
      return failureResponse(request, counters, releasedClaims);
    }
    return jsonResponse(request, result);
  } catch (error) {
    if (client && claimToken) {
      try {
        releasedClaims = await releaseUnprocessed(
          client,
          claimToken,
          rows.length === 0 ? null : [...unsent],
        );
      } catch {
        systemicFailure = true;
      }
    }
    return errorResponse(request, 503, 'notification_temporarily_unavailable', 'Push processing will retry');
  }
});
