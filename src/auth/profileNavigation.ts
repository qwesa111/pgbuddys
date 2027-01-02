// Explicit entry-point decision, never a global route-change redirect.
export function shouldOfferProfilePicker(input: {
  pathname: string;
  search: string;
  state: unknown;
  callback: boolean;
  pendingReturn: boolean;
  savedCount: number;
  userId?: string;
  role: string | null;
  registration?: string;
  accountError: boolean;
}): boolean {
  return input.pathname === '/' && !input.search && !input.state && !input.callback && !input.pendingReturn
    && input.savedCount > 0 && input.role !== 'SUPER_ADMIN'
    && (!input.userId || input.registration === 'COMPLETED' || input.accountError);
}

// Capture before providers consume notification/OAuth URL parameters.
export function hasPendingEntryIntent(): boolean {
  try {
    if (window.location.search) return true;
    if (sessionStorage.getItem('pgbuddy.pending.notification')) return true;
    const qr = sessionStorage.getItem('pgbuddy:onboarding:qr-return');
    return Boolean(qr && /^\/join-pg\/[0-9a-f]{32}$/.test(qr));
  } catch { return false; }
}
