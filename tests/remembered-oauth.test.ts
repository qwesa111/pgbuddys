import assert from 'node:assert/strict';
import test from 'node:test';
import { readWebsiteOAuthIntent, saveWebsiteOAuthIntent, clearWebsiteOAuthIntent } from '../src/auth/websiteOAuth.ts';

test('OAuth remembered consent is optional, origin-bound, expiring and contains no credentials', () => {
  const data = new Map<string, string>();
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { origin: 'https://example.test' } } });
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key),
  } });
  try {
    const intent = { mode: 'login' as const, role: 'TENANT' as const, referralCode: '', hasReferralCode: false };
    saveWebsiteOAuthIntent(intent);
    assert.equal(readWebsiteOAuthIntent()?.rememberProfile, false);
    saveWebsiteOAuthIntent({ ...intent, rememberProfile: true });
    assert.equal(readWebsiteOAuthIntent()?.rememberProfile, true);
    const key = [...data.keys()][0];
    const record = JSON.parse(data.get(key)!);
    assert.deepEqual(Object.keys(record).sort(), ['createdAt', 'hasReferralCode', 'mode', 'origin', 'referralCode', 'rememberProfile', 'role']);
    data.set(key, JSON.stringify({ ...record, createdAt: Date.now() - 31 * 60_000 }));
    assert.equal(readWebsiteOAuthIntent(), null);
    data.set(key, JSON.stringify({ ...record, origin: 'https://different.test' }));
    assert.equal(readWebsiteOAuthIntent(), null);
    clearWebsiteOAuthIntent();
    assert.equal(data.size, 0);
  } finally {
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow); else Reflect.deleteProperty(globalThis, 'window');
    if (oldStorage) Object.defineProperty(globalThis, 'sessionStorage', oldStorage); else Reflect.deleteProperty(globalThis, 'sessionStorage');
  }
});
