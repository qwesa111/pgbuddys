import assert from 'node:assert/strict';
import { normalizePublicAppUrl, publicAppUrl, PUBLIC_APP_URL } from '../src/lib/appUrl';

const canonicalAppUrl = 'https://pgbuddy.vkishnu141.workers.dev';

assert.equal(PUBLIC_APP_URL, canonicalAppUrl);
assert.equal(normalizePublicAppUrl(`${canonicalAppUrl}///`), canonicalAppUrl);
assert.equal(publicAppUrl('/auth?mode=register&role=owner&ref=AB12', `${canonicalAppUrl}/`),
  `${canonicalAppUrl}/#/auth?mode=register&role=owner&ref=AB12`);
assert.equal(publicAppUrl('#/join-pg/0123456789abcdef0123456789abcdef', canonicalAppUrl),
  `${canonicalAppUrl}/#/join-pg/0123456789abcdef0123456789abcdef`);
assert.equal(publicAppUrl('/auth'), `${canonicalAppUrl}/#/auth`);
assert.throws(() => normalizePublicAppUrl('http://pgbuddy.example'));
console.log('Application URL routing tests passed.');
