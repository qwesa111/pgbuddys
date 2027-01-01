type SignedPhoto = { url: string; expiresIn: number };
type Entry = { url?: string; expiresAt: number; pending?: Promise<string>; error?: unknown; retryAt: number; failures: number };

// Memory only. No automatic retries: a later consumer may retry after cooldown.
export class TenantPhotoCache {
  private scope: string | null = null;
  private entries = new Map<string, Entry>();
  private cooldownUntil = 0;

  setScope(scope: string | null) {
    if (scope === this.scope) return;
    this.scope = scope;
    this.entries.clear();
    this.cooldownUntil = 0;
  }

  invalidate(mediaId: string) { this.entries.delete(mediaId); }

  read(mediaId: string, fetchPhoto: () => Promise<SignedPhoto>, now = Date.now): Promise<string> {
    if (!mediaId || !this.scope) return Promise.reject(new Error('Tenant photo requires a signed-in session.'));
    const existing = this.entries.get(mediaId);
    if (existing?.url && now() < existing.expiresAt) return Promise.resolve(existing.url);
    if (existing?.pending) return existing.pending;
    if (now() < this.cooldownUntil || (existing && now() < existing.retryAt)) {
      return Promise.reject(existing?.error ?? new Error('Tenant photo is temporarily unavailable. Please try later.'));
    }
    const entry: Entry = existing ?? { expiresAt: 0, retryAt: 0, failures: 0 };
    this.entries.set(mediaId, entry);
    const isCurrent = () => this.entries.get(mediaId) === entry;
    entry.pending = Promise.resolve().then(fetchPhoto).then(result => {
      if (!isCurrent()) throw new Error('Tenant photo session changed.');
      if (!result.url || !Number.isFinite(result.expiresIn) || result.expiresIn <= 0) throw new Error('Invalid tenant photo response.');
      entry.url = result.url;
      entry.expiresAt = now() + Math.max(0, result.expiresIn * 1000 - 5000);
      entry.failures = 0;
      entry.retryAt = 0;
      return result.url;
    }).catch(error => {
      if (isCurrent()) {
        const response = error?.context;
        const retryAfter = response?.headers?.get('Retry-After');
        const seconds = retryAfter == null ? NaN : Number(retryAfter);
        const retryDelay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter ?? '') - now();
        entry.failures += 1;
        const delay = Math.max(Math.min(300000, 30000 * 2 ** Math.min(entry.failures - 1, 4)), Number.isFinite(retryDelay) ? retryDelay : 0);
        entry.error = error;
        entry.retryAt = now() + delay;
        if (response?.status === 429) this.cooldownUntil = Math.max(this.cooldownUntil, entry.retryAt);
      }
      throw error;
    }).finally(() => { entry.pending = undefined; });
    return entry.pending;
  }
}

export const tenantPhotoCache = new TenantPhotoCache();
