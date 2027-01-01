import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TenantPhotoCache } from './tenantPhotoCache';

test('shares pending requests, reuses URLs and refreshes near expiry', async () => {
  const cache = new TenantPhotoCache();
  cache.setScope('session-a');
  let calls = 0;
  let time = 1000;
  const fetch = async () => { calls++; return { url: `photo-${calls}`, expiresIn: 60 }; };
  const first = cache.read('photo', fetch, () => time);
  assert.equal(first, cache.read('photo', fetch, () => time));
  assert.equal(await first, 'photo-1');
  time += 54000;
  assert.equal(await cache.read('photo', fetch, () => time), 'photo-1');
  time += 1000;
  assert.equal(await cache.read('photo', fetch, () => time), 'photo-2');
  cache.invalidate('photo');
  await cache.read('photo', fetch, () => time);
  assert.equal(calls, 3);
});

test('429 blocks all photo requests until Retry-After and has no automatic retries', async () => {
  for (const retryAfter of ['120', new Date(121000).toUTCString()]) {
    const cache = new TenantPhotoCache();
    cache.setScope('session-a');
    let calls = 0;
    let time = 1000;
    const fetch = async () => {
      calls++;
      throw Object.assign(new Error('rate limited'), { context: new Response(null, { status: 429, headers: { 'Retry-After': retryAfter } }) });
    };
    await assert.rejects(cache.read('photo', fetch, () => time));
    time += 119000;
    await assert.rejects(cache.read('photo', fetch, () => time));
    await assert.rejects(cache.read('other', fetch, () => time));
    assert.equal(calls, 1);
    time += 1000;
    await assert.rejects(cache.read('photo', fetch, () => time));
    assert.equal(calls, 2);
  }
});

test('logout/account switch rejects stale pending results and missing IDs do not fetch', async () => {
  const cache = new TenantPhotoCache();
  cache.setScope('session-a');
  let resolve!: (value: { url: string; expiresIn: number }) => void;
  const pending = cache.read('photo', () => new Promise(done => { resolve = done; }));
  await Promise.resolve();
  cache.setScope(null);
  resolve({ url: 'private-a', expiresIn: 60 });
  await assert.rejects(pending, /session changed/);
  const fetch = async () => ({ url: 'private-b', expiresIn: 60 });
  await assert.rejects(cache.read('photo', fetch));
  cache.setScope('session-b');
  await assert.rejects(cache.read('', fetch));
  assert.equal(await cache.read('photo', fetch), 'private-b');
});
