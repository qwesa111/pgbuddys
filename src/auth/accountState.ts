export const ACCOUNT_FRESHNESS_MS = 30_000;

// A provider-local cache: never persisted, and invalidated on every identity change.
export class AccountStateLoader<T> {
  private generation = 0;
  private cached?: { userId: string; value: T; loadedAt: number };
  private pending?: { userId: string; promise: Promise<T> };
  private cooldown?: { userId: string; until: number; error: unknown };
  constructor(private now = Date.now) {}
  clear() { this.generation++; this.cached = undefined; this.pending = undefined; this.cooldown = undefined; }
  load(userId: string, fetcher: () => Promise<T>, maxAge = 0): Promise<T> {
    if (this.pending?.userId === userId) return this.pending.promise;
    if (this.cooldown?.userId === userId && this.cooldown.until > this.now()) return Promise.reject(this.cooldown.error);
    if (maxAge > 0 && this.cached?.userId === userId && this.now() - this.cached.loadedAt < maxAge) return Promise.resolve(this.cached.value);
    const generation = this.generation;
    const request: { userId: string; promise: Promise<T> } = { userId, promise: Promise.resolve(undefined as T) };
    request.promise = Promise.resolve().then(fetcher).then(value => {
      if (generation !== this.generation) throw new Error('The active account changed. Please select your profile again.');
      this.cached = { userId, value, loadedAt: this.now() };
      this.cooldown = undefined;
      return value;
    }).catch(error => {
      if (generation === this.generation) {
        this.cached = undefined;
        if (error?.status === 429) {
          const header = error?.retryAfter ?? error?.context?.headers?.get('Retry-After');
          const seconds = header == null ? NaN : Number(header);
          const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header ?? '') - this.now();
          this.cooldown = { userId, error, until: this.now() + Math.max(30_000, Number.isFinite(delay) ? delay : 0) };
        }
      }
      throw error;
    }).finally(() => { if (this.pending === request) this.pending = undefined; });
    this.pending = request;
    return request.promise;
  }
}

export interface AccountAccess {
  userId: string;
  role: string | null;
  profile: { id: string; registration_status: string; account_status: string } | null;
}
export type ProfileAccess = 'ready' | 'login' | 'admin' | 'incomplete' | 'restricted' | 'unverified';
export function profileAccess(selectedId: string, account: AccountAccess | null): ProfileAccess {
  if (!account || selectedId !== account.userId) return 'login';
  if (account.role === 'SUPER_ADMIN') return 'admin';
  if (!account.profile || account.profile.registration_status !== 'COMPLETED') return 'incomplete';
  if (account.profile.id !== selectedId) return 'unverified';
  if (account.profile.account_status !== 'ACTIVE') return 'restricted';
  return account.role === 'PG_OWNER' || account.role === 'TENANT' ? 'ready' : 'unverified';
}

export interface LogoutResult {
  localSessionRemoved: boolean;
  remoteRevocationConfirmed: boolean;
  message?: string;
}

// Shared by Add Account, switching and sign-out-and-remove. Failure never advances the flow.
export async function requireLocalLogout(logout: () => Promise<LogoutResult>): Promise<LogoutResult> {
  const result = await logout();
  if (!result.localSessionRemoved) throw new Error(result.message || 'Could not confirm sign out. Please retry before switching accounts.');
  return result;
}
