import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';

// Real SDK with entirely in-memory storage and a fake fetch: no hosted APIs or credentials.
const userId = '00000000-0000-4000-8000-000000000001';
const jwt = (expires: number) => [
  Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
  Buffer.from(JSON.stringify({ sub: userId, exp: expires, aal: 'aal1', role: 'authenticated' })).toString('base64url'),
  'test-only-signature',
].join('.');
function fixture(expired = false, invalid = false) {
  const key = `test-session-${crypto.randomUUID()}`;
  const expiry = Math.floor(Date.now() / 1000) + (expired ? -60 : 3600);
  const session = { access_token: jwt(expiry), refresh_token: 'test-only-refresh', token_type: 'bearer', expires_in: 3600,
    expires_at: expiry, user: { id: userId, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' } };
  const data = new Map([[key, JSON.stringify(session)]]);
  const requests: string[] = [];
  const client = createClient('http://127.0.0.1:54321', 'test-only-key', {
    auth: { storageKey: key, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false,
      storage: { getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); }, removeItem: k => { data.delete(k); } } },
    global: { fetch: async (input) => {
      const url = String(input); requests.push(url);
      if (url.includes('/logout')) return new Response(null, { status: 204 });
      assert.ok(url.includes('grant_type=refresh_token'), 'Only the SDK refresh endpoint is expected');
      if (invalid) return Response.json({ code: 'refresh_token_not_found', msg: 'Invalid refresh token' }, { status: 400 });
      const nextExpiry = Math.floor(Date.now() / 1000) + 3600;
      return Response.json({ ...session, access_token: jwt(nextExpiry), expires_at: nextExpiry });
    } },
  });
  return { client, requests, data, key };
}
test('SDK restores persisted valid session without an authentication request', async () => {
  const { client, requests } = fixture();
  const result = await client.auth.getSession();
  assert.equal(result.data.session?.user.id, userId);
  assert.equal(requests.length, 0);
});
test('expired access token uses SDK refresh once for concurrent session consumers', async () => {
  const { client, requests } = fixture(true);
  const results = await Promise.all([client.auth.getSession(), client.auth.getSession(), client.auth.getSession()]);
  assert.ok(results.every(result => result.data.session?.user.id === userId));
  assert.equal(requests.filter(url => url.includes('refresh_token')).length, 1);
});
test('definitively invalid refresh session is removed and cannot resume', async () => {
  const { client, data, key } = fixture(true, true);
  const result = await client.auth.getSession();
  assert.equal(result.data.session, null);
  assert.equal(data.has(key), false);
});
test('explicit local sign out removes the SDK session; selecting again cannot restore it', async () => {
  const { client, requests, data, key } = fixture();
  await client.auth.getSession();
  const result = await client.auth.signOut({ scope: 'local' });
  assert.equal(result.error, null);
  assert.equal(data.has(key), false);
  assert.equal((await client.auth.getSession()).data.session, null);
  assert.equal(requests.filter(url => url.includes('refresh_token')).length, 0);
  assert.ok(requests.some(url => url.includes('scope=local')));
});
