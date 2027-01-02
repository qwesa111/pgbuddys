import assert from 'node:assert/strict';
import test from 'node:test';
import { AccountStateLoader, ACCOUNT_FRESHNESS_MS, profileAccess, requireLocalLogout } from '../src/auth/accountState.ts';
import { maskEmail, parseRememberedProfiles, readRememberedProfiles, saveRememberedProfile,
  removeRememberedProfile, rememberAuthenticatedProfile, REMEMBERED_PROFILES_KEY, type RememberedProfile } from '../src/auth/rememberedProfiles.ts';
import { shouldOfferProfilePicker } from '../src/auth/profileNavigation.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const card = (n: number): RememberedProfile => ({ userId: id(n), displayName: `Person ${n}`,
  role: 'TENANT', maskedEmail: maskEmail(`person${n}@example.com`), lastUsedAt: n, remembered: true });
function memory() {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); }, data };
}
const account = (n = 1, role = 'TENANT', status = 'ACTIVE', registration = 'COMPLETED') => ({ userId: id(n), role,
  profile: { id: id(n), account_status: status, registration_status: registration } });

test('registry starts empty and no session credentials are copied into saved metadata', () => {
  const storage = memory();
  assert.deepEqual(readRememberedProfiles(storage), []);
  const input = { ...card(1), access_token: 'must-not-persist', refresh_token: 'must-not-persist', password: 'must-not-persist', url: 'private-url' };
  assert.equal(saveRememberedProfile(input, storage), true);
  const raw = storage.getItem(REMEMBERED_PROFILES_KEY)!;
  assert.ok(!raw.includes('must-not-persist'));
  assert.ok(!raw.includes('private-url'));
  assert.deepEqual(Object.keys(readRememberedProfiles(storage)[0]).sort(), ['displayName', 'lastUsedAt', 'maskedEmail', 'remembered', 'role', 'userId']);
  assert.deepEqual(readRememberedProfiles(storage), [card(1)]);
});
test('first login saves only after consent and eligible account initialization', () => {
  const storage = memory();
  const input = { consent: false, user: { id: id(1), email: 'person@example.com' }, role: 'TENANT',
    profile: { ...account().profile, full_name: 'Person' } };
  assert.equal(rememberAuthenticatedProfile(input, storage), 'skipped');
  assert.equal(readRememberedProfiles(storage).length, 0);
  assert.equal(rememberAuthenticatedProfile({ ...input, consent: true, role: 'SUPER_ADMIN' }, storage), 'skipped');
  assert.equal(rememberAuthenticatedProfile({ ...input, consent: true, profile: { ...input.profile, registration_status: 'INCOMPLETE' } }, storage), 'skipped');
  assert.equal(rememberAuthenticatedProfile({ ...input, consent: true, profile: { ...input.profile, account_status: 'SUSPENDED' } }, storage), 'skipped');
  assert.equal(rememberAuthenticatedProfile({ ...input, consent: true }, storage), 'saved');
  assert.equal(readRememberedProfiles(storage)[0].userId, id(1));
  assert.notEqual(readRememberedProfiles(storage)[0].maskedEmail, input.user.email);
});
test('normal entry offers profiles without intercepting protected/public/deep-link/auth flows', () => {
  const entry = { pathname: '/', search: '', state: null, callback: false, pendingReturn: false, savedCount: 1,
    userId: id(1), role: 'TENANT', registration: 'COMPLETED', accountError: false };
  assert.equal(shouldOfferProfilePicker(entry), true);
  assert.equal(shouldOfferProfilePicker({ ...entry, userId: undefined, role: null }), true);
  for (const pathname of ['/owner/dashboard', '/tenant/home', '/discover', '/auth', '/register', '/forgot-password', '/join-pg/token', '/tenant/claim-stay']) {
    assert.equal(shouldOfferProfilePicker({ ...entry, pathname }), false);
  }
  assert.equal(shouldOfferProfilePicker({ ...entry, callback: true }), false);
  assert.equal(shouldOfferProfilePicker({ ...entry, pendingReturn: true }), false);
  assert.equal(shouldOfferProfilePicker({ ...entry, search: '?notificationId=example' }), false);
  assert.equal(shouldOfferProfilePicker({ ...entry, state: { onboardingReturn: '/join-pg/token' } }), false);
  assert.equal(shouldOfferProfilePicker({ ...entry, role: 'SUPER_ADMIN' }), false);
  assert.equal(shouldOfferProfilePicker({ ...entry, registration: 'INCOMPLETE' }), false);
  assert.equal(shouldOfferProfilePicker({ ...entry, savedCount: 0 }), false);
});
test('registry caps at five, retains other accounts, replaces duplicates and removes only the selected shortcut', () => {
  const storage = memory();
  for (let n = 1; n <= 7; n++) saveRememberedProfile(card(n), storage);
  assert.deepEqual(readRememberedProfiles(storage).map(p => p.userId), [7, 6, 5, 4, 3].map(id));
  saveRememberedProfile({ ...card(4), displayName: 'Updated', lastUsedAt: 8 }, storage);
  assert.equal(readRememberedProfiles(storage).length, 5);
  assert.equal(readRememberedProfiles(storage)[0].displayName, 'Updated');
  removeRememberedProfile(id(4), storage);
  assert.deepEqual(readRememberedProfiles(storage).map(p => p.userId), [7, 6, 5, 3].map(id));
});
test('malformed, unsupported, unconsented and admin records are ignored; unavailable storage fails safely', () => {
  for (const raw of ['broken', 'null', '{}', '{"version":2,"profiles":[]}']) assert.deepEqual(parseRememberedProfiles(raw), []);
  const profiles = [null, { ...card(1), userId: 'bad' }, { ...card(2), role: 'SUPER_ADMIN' },
    { ...card(3), remembered: false }, { ...card(4), lastUsedAt: -1 }, { ...card(5), maskedEmail: 'raw@example.com' }, card(6)];
  assert.deepEqual(parseRememberedProfiles(JSON.stringify({ version: 1, profiles })), [card(6)]);
  const broken = { getItem() { throw Error('denied'); }, setItem() { throw Error('quota'); } };
  assert.deepEqual(readRememberedProfiles(broken), []);
  assert.equal(saveRememberedProfile(card(1), broken), false);
  assert.equal(removeRememberedProfile(id(1), broken), false);
});
test('only a matching, active, completed authoritative Owner or Tenant can resume', () => {
  assert.equal(profileAccess(id(1), account()), 'ready');
  assert.equal(profileAccess(id(1), account(1, 'PG_OWNER')), 'ready');
  assert.equal(profileAccess(id(2), account()), 'login');
  assert.equal(profileAccess(id(1), null), 'login');
  assert.equal(profileAccess(id(1), account(1, 'SUPER_ADMIN')), 'admin');
  assert.equal(profileAccess(id(1), account(1, 'TENANT', 'SUSPENDED')), 'restricted');
  assert.equal(profileAccess(id(1), account(1, 'TENANT', 'DEACTIVATED')), 'restricted');
  assert.equal(profileAccess(id(1), account(1, 'PG_OWNER', 'ACTIVE', 'INCOMPLETE')), 'incomplete');
  assert.equal(profileAccess(id(1), { ...account(), role: null }), 'unverified');
  assert.equal(profileAccess(id(1), { ...account(), profile: { ...account().profile, id: id(2) } }), 'unverified');
});
test('concurrent loads deduplicate and sufficiently fresh selection reuses state; stale selection loads once', async () => {
  let now = 1;
  let calls = 0;
  const loader = new AccountStateLoader<ReturnType<typeof account>>(() => now);
  const fetcher = async () => { calls++; return account(); };
  const first = loader.load(id(1), fetcher);
  const second = loader.load(id(1), fetcher);
  assert.equal(first, second);
  await Promise.all([first, second]);
  await loader.load(id(1), fetcher, ACCOUNT_FRESHNESS_MS);
  assert.equal(calls, 1);
  now += ACCOUNT_FRESHNESS_MS;
  await Promise.all([loader.load(id(1), fetcher, ACCOUNT_FRESHNESS_MS), loader.load(id(1), fetcher, ACCOUNT_FRESHNESS_MS)]);
  assert.equal(calls, 2);
});
test('late previous-account results cannot overwrite current-account state after cleanup', async () => {
  const loader = new AccountStateLoader<string>();
  let resolveOld!: (value: string) => void;
  const old = loader.load(id(1), () => new Promise(resolve => { resolveOld = resolve; }));
  const rejected = assert.rejects(old, /account changed/);
  await Promise.resolve();
  loader.clear();
  assert.equal(await loader.load(id(2), async () => 'new account'), 'new account');
  resolveOld('old private data');
  await rejected;
  assert.equal(await loader.load(id(2), async () => { throw Error('must reuse current cache'); }, ACCOUNT_FRESHNESS_MS), 'new account');
});
test('temporary failures do not retry automatically or delete saved profiles; a user retry can recover', async () => {
  const storage = memory(); saveRememberedProfile(card(1), storage);
  const loader = new AccountStateLoader<string>();
  let calls = 0;
  await assert.rejects(loader.load(id(1), async () => { calls++; throw Error('offline'); }), /offline/);
  assert.equal(calls, 1);
  assert.equal(readRememberedProfiles(storage).length, 1);
  assert.equal(await loader.load(id(1), async () => 'restored'), 'restored');
});
test('429 waits at least Retry-After before permitting another request', async () => {
  let now = 0; let calls = 0;
  const loader = new AccountStateLoader<string>(() => now);
  const fetcher = async () => { calls++; throw Object.assign(new Error('rate limited'), { status: 429, retryAfter: '90' }); };
  await assert.rejects(loader.load(id(1), fetcher));
  now = 89_000;
  await assert.rejects(loader.load(id(1), fetcher));
  assert.equal(calls, 1);
  now = 90_000;
  assert.equal(await loader.load(id(1), async () => 'ok'), 'ok');
});
test('switch/add/remove-sign-out cannot proceed when session removal is unconfirmed', async () => {
  let advanced = false;
  await assert.rejects(async () => {
    await requireLocalLogout(async () => ({ localSessionRemoved: false, remoteRevocationConfirmed: false, message: 'still active' }));
    advanced = true;
  }, /still active/);
  assert.equal(advanced, false);
  const result = await requireLocalLogout(async () => ({ localSessionRemoved: true, remoteRevocationConfirmed: false, message: 'Remote revocation unconfirmed' }));
  assert.equal(result.remoteRevocationConfirmed, false);
  assert.match(result.message!, /unconfirmed/);
});
