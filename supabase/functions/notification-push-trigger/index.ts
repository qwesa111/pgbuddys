import { authenticate, isActiveOwner } from '../_shared/auth.ts';
import { errorResponse, jsonResponse, preflight, isAllowedOrigin, readJson } from '../_shared/http.ts';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (request) => {
  const options = preflight(request);
  if (options) return options;
  if (request.method !== 'POST' || !isAllowedOrigin(request.headers.get('origin'))) {
    return errorResponse(request, 403, 'denied', 'Request denied');
  }

  const context = await authenticate(request);
  if (!context || !await isActiveOwner(context)) {
    return errorResponse(request, 403, 'owner_required', 'Active property owner required');
  }

  const body = await readJson(request);
  const noticeId = body?.noticeId;
  if (typeof noticeId !== 'string' || !UUID_PATTERN.test(noticeId)) {
    return errorResponse(request, 400, 'invalid_notice', 'A valid published notice ID is required');
  }

  const { data: notice, error: noticeError } = await context.serviceClient
    .from('owner_notices')
    .select('id')
    .eq('id', noticeId)
    .eq('owner_id', context.user.id)
    .eq('status', 'PUBLISHED')
    .maybeSingle();
  if (noticeError) return errorResponse(request, 503, 'notice_lookup_failed', 'Notice delivery could not be verified');
  if (!notice) return errorResponse(request, 404, 'notice_not_found', 'Published notice not found');

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const jobSecret = Deno.env.get('NOTIFICATION_JOB_SECRET');
  if (!supabaseUrl || !serviceRoleKey || !jobSecret) {
    return errorResponse(request, 503, 'worker_configuration', 'Push delivery is not configured');
  }

  const delivery = fetch(`${supabaseUrl.replace(/\/+$/, '')}/functions/v1/notification-push-worker`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        apikey: serviceRoleKey,
        'x-notification-job-secret': jobSecret,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ noticeId }),
      signal: AbortSignal.timeout(105000),
    }).then((response) => {
      if (!response.ok) console.error('Notice push worker returned a non-success response.');
    }).catch(() => {
      console.error('Notice push worker invocation failed; queued notifications remain eligible for retry.');
    });
  EdgeRuntime.waitUntil(delivery);
  return jsonResponse(request, { started: true }, 202);
});
