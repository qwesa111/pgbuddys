import { Capacitor } from '@capacitor/core';

const INTENT_KEY = 'pgbuddy:website-google-intent';
const INTENT_TTL = 30 * 60 * 1000;
export let websiteOAuthCallback = false;
export interface WebsiteOAuthIntent {
  mode: 'login' | 'register';
  role: 'OWNER' | 'TENANT';
  referralCode: string;
  hasReferralCode: boolean;
  rememberProfile?: boolean;
}

// Navigation hints only. Database profile/role and existing MFA checks remain authoritative.
export function readWebsiteOAuthIntent(): WebsiteOAuthIntent | null {
  if (Capacitor.isNativePlatform()) return null;
  try {
    const value = JSON.parse(sessionStorage.getItem(INTENT_KEY) || 'null');
    if (!value || value.origin !== window.location.origin || !Number.isFinite(value.createdAt)
      || Date.now() - value.createdAt < 0 || Date.now() - value.createdAt > INTENT_TTL
      || !['login', 'register'].includes(value.mode) || !['OWNER', 'TENANT'].includes(value.role)
      || typeof value.hasReferralCode !== 'boolean' || typeof value.referralCode !== 'string'
      || !/^[A-Z0-9]{0,8}$/.test(value.referralCode)) return null;
    return { mode: value.mode, role: value.role, referralCode: value.referralCode, hasReferralCode: value.hasReferralCode,
      rememberProfile: value.rememberProfile === true };
  } catch { return null; }
}

export function saveWebsiteOAuthIntent(intent: WebsiteOAuthIntent) {
  if (Capacitor.isNativePlatform()) return;
  // Never persist passwords, OAuth codes, tokens or registration consent in this record.
  sessionStorage.setItem(INTENT_KEY, JSON.stringify({ ...intent, origin: window.location.origin, createdAt: Date.now() }));
}

export function clearWebsiteOAuthIntent() {
  if (Capacitor.isNativePlatform()) return;
  try { sessionStorage.removeItem(INTENT_KEY); } catch { /* Storage may be unavailable. */ }
}

// Run before createClient: the SDK owns the one-time PKCE exchange and URL-code cleanup.
// HashRouter's /auth?code=... is not a query-string fragment to the SDK parser.
export function normalizeWebsiteOAuthCallback() {
  if (Capacitor.isNativePlatform()) return;
  const url = new URL(window.location.href);
  const hash = url.hash.slice(1);
  const queryStart = hash.indexOf('?');
  const hashRoute = hash.startsWith('/') ? hash.split('?')[0] : '';
  const hashParams = new URLSearchParams(hash.startsWith('/') ? (queryStart < 0 ? '' : hash.slice(queryStart + 1)) : hash);
  const intent = readWebsiteOAuthIntent();
  const callbackKeys = ['code', 'error', 'error_code', 'error_description', 'error_uri', 'sb_flow_id'];
  const isCallback = ['code', 'error', 'error_description'].some(key => url.searchParams.has(key) || hashParams.has(key));
  if (!isCallback || (!intent && hashRoute !== '/auth' && hashRoute !== '/register')) return;
  websiteOAuthCallback = true;
  for (const key of callbackKeys) {
    if (!url.searchParams.has(key) && hashParams.has(key)) url.searchParams.set(key, hashParams.get(key)!);
    hashParams.delete(key);
  }
  // Keep the existing /#/auth callback route; query code stays before the hash for PKCE.
  if (intent) hashParams.set('mode', intent.mode);
  const routeQuery = hashParams.toString();
  url.hash = `/auth${routeQuery ? `?${routeQuery}` : ''}`;
  window.history.replaceState(window.history.state, '', url.toString());
}
