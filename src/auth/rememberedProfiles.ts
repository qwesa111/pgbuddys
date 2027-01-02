// Display shortcuts only. Supabase exclusively owns authentication persistence.
export const REMEMBERED_PROFILES_KEY = 'pgbuddy:remembered-profiles:v1';
export const REMEMBERED_PROFILES_EVENT = 'pgbuddy:remembered-profiles-changed';
export const MAX_REMEMBERED_PROFILES = 5;
export interface RememberedProfile {
  userId: string;
  displayName: string;
  maskedEmail: string;
  role: 'PG_OWNER' | 'TENANT';
  lastUsedAt: number;
  remembered: true;
}
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function browserStorage(): StorageLike | undefined {
  try { return window.localStorage; } catch { return undefined; }
}
export function maskEmail(email: string | undefined): string {
  const [name, domain] = (email ?? '').split('@');
  if (!name || !domain) return '';
  return `${name.slice(0, 1)}***@${domain.slice(0, 1)}***`;
}
export function parseRememberedProfiles(raw: string | null): RememberedProfile[] {
  try {
    const value = JSON.parse(raw ?? 'null');
    if (value?.version !== 1 || !Array.isArray(value.profiles)) return [];
    const seen = new Set<string>();
    return value.profiles.filter((p: RememberedProfile) => {
      if (!p || typeof p.userId !== 'string' || !uuid.test(p.userId) || seen.has(p.userId)
        || typeof p.displayName !== 'string' || !p.displayName.trim() || p.displayName.length > 100
        || typeof p.maskedEmail !== 'string' || (p.maskedEmail !== '' && !/^.[*]{3}@.[*]{3}$/.test(p.maskedEmail))
        || !['PG_OWNER', 'TENANT'].includes(p.role) || p.remembered !== true
        || !Number.isFinite(p.lastUsedAt) || p.lastUsedAt < 0) return false;
      seen.add(p.userId);
      return true;
    }).sort((a: RememberedProfile, b: RememberedProfile) => b.lastUsedAt - a.lastUsedAt)
      .slice(0, MAX_REMEMBERED_PROFILES)
      .map((p: RememberedProfile) => ({ userId: p.userId, displayName: p.displayName, maskedEmail: p.maskedEmail,
        role: p.role, lastUsedAt: p.lastUsedAt, remembered: true }));
  } catch { return []; }
}
export function readRememberedProfiles(storage = browserStorage()): RememberedProfile[] {
  try { return parseRememberedProfiles(storage?.getItem(REMEMBERED_PROFILES_KEY) ?? null); } catch { return []; }
}
function write(profiles: RememberedProfile[], storage: StorageLike | undefined): boolean {
  try {
    if (!storage) return false;
    storage.setItem(REMEMBERED_PROFILES_KEY, JSON.stringify({ version: 1, profiles }));
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(REMEMBERED_PROFILES_EVENT));
    return true;
  } catch { return false; }
}
export function saveRememberedProfile(profile: RememberedProfile, storage = browserStorage()): boolean {
  const clean = parseRememberedProfiles(JSON.stringify({ version: 1, profiles: [profile] }))[0];
  if (!clean) return false;
  const profiles = readRememberedProfiles(storage).filter(p => p.userId !== clean.userId);
  return write([clean, ...profiles].slice(0, MAX_REMEMBERED_PROFILES), storage);
}
export function removeRememberedProfile(userId: string, storage = browserStorage()): boolean {
  return write(readRememberedProfiles(storage).filter(p => p.userId !== userId), storage);
}

// Call only with initialized AuthProvider data, never with a saved card's role/status.
export function rememberAuthenticatedProfile(input: {
  consent: boolean;
  user: { id: string; email?: string };
  profile: { id: string; full_name: string; registration_status: string; account_status: string };
  role: string | null;
}, storage = browserStorage()): 'saved' | 'skipped' | 'unavailable' {
  const { consent, user, profile, role } = input;
  if (!consent || user.id !== profile.id || profile.registration_status !== 'COMPLETED'
    || profile.account_status !== 'ACTIVE' || (role !== 'PG_OWNER' && role !== 'TENANT')) return 'skipped';
  return saveRememberedProfile({ userId: user.id, displayName: (profile.full_name.trim() || 'PG Buddy member').slice(0, 100),
    maskedEmail: maskEmail(user.email), role, lastUsedAt: Date.now(), remembered: true }, storage) ? 'saved' : 'unavailable';
}
