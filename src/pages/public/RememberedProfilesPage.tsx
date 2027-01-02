import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Loader2, LogOut, Plus, Settings2, Trash2 } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { requireLocalLogout } from '../../auth/accountState';
import { readRememberedProfiles, removeRememberedProfile, saveRememberedProfile,
  REMEMBERED_PROFILES_EVENT, REMEMBERED_PROFILES_KEY, type RememberedProfile } from '../../auth/rememberedProfiles';
import { OwnerIdentityAvatar } from '../../features/onboarding/OwnerIdentityAvatar';
import { TenantAvatar } from '../../features/rent/TenantAvatar';
import { consumeQrReturn } from '../../features/onboarding/onboardingReturn';
import { ModalSheet, ThemeSwitch } from '../../components/ui/Primitives';
import './rememberedProfiles.css';

export function RememberedProfilesPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [profiles, setProfiles] = useState(readRememberedProfiles);
  const [managing, setManaging] = useState(false);
  const [removing, setRemoving] = useState<RememberedProfile | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const dialogBody = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!removing) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const dialog = dialogBody.current?.closest('[role="dialog"]');
    const controls = () => Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
    controls().at(-1)?.focus(); // Start on Cancel, not a destructive action.
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); if (!inFlight.current) setRemoving(null); }
      if (event.key !== 'Tab') return;
      const buttons = controls();
      const first = buttons[0]; const last = buttons.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', keyboard);
    return () => { document.removeEventListener('keydown', keyboard); previousFocus?.focus(); };
  }, [removing]);
  useEffect(() => {
    mounted.current = true;
    const update = () => setProfiles(readRememberedProfiles());
    const storage = (event: StorageEvent) => { if (!event.key || event.key === REMEMBERED_PROFILES_KEY) update(); };
    window.addEventListener('storage', storage);
    window.addEventListener(REMEMBERED_PROFILES_EVENT, update);
    return () => {
      mounted.current = false;
      window.removeEventListener('storage', storage);
      window.removeEventListener(REMEMBERED_PROFILES_EVENT, update);
    };
  }, []);
  const initializing = auth.loading || auth.profileLoading;
  const activeEligible = Boolean(auth.user && !initializing && !auth.profileLoadError
    && auth.profile?.registration_status === 'COMPLETED' && auth.profile.account_status === 'ACTIVE'
    && (auth.role === 'PG_OWNER' || auth.role === 'TENANT'));
  const run = async (key: string, operation: () => Promise<void>) => {
    if (inFlight.current || initializing) return;
    inFlight.current = true;
    setBusy(key); setError(''); setNotice('');
    try { await operation(); }
    catch (reason) {
      if (mounted.current) setError((reason as { status?: number })?.status === 429
        ? 'Too many requests. Wait a moment before retrying.'
        : reason instanceof Error ? reason.message : 'Unable to continue. Please retry.');
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(null);
    }
  };
  const openLogin = async (selected?: RememberedProfile) => {
    // Always verify removal through the SDK, even if a stale React snapshot has no user.
    const result = await requireLocalLogout(auth.signOutWithResult);
    if (!mounted.current) return;
    navigate('/auth', { replace: true, state: { ...location.state, normalLogin: true,
      selectedProfileName: selected?.displayName, logoutNotice: result.message } });
  };
  const select = (card: Pick<RememberedProfile, 'userId' | 'displayName'>) => run(card.userId, async () => {
    const result = await auth.resumeProfile(card.userId);
    if (!mounted.current) return;
    if (result.access === 'login') {
      await openLogin(profiles.find(p => p.userId === card.userId));
      return;
    }
    if (result.access === 'admin') throw new Error('Super Admin accounts cannot use saved-profile access. Use normal login.');
    if (result.access === 'incomplete') {
      // Existing registration and admin MFA remain the only entry for these accounts.
      navigate('/auth', { replace: true, state: location.state });
      return;
    }
    if (result.access === 'restricted') throw new Error('This account is suspended or deactivated. Use another account or contact support.');
    if (result.access !== 'ready') throw new Error('Your account role could not be verified. Please retry or contact support.');
    const saved = readRememberedProfiles().find(p => p.userId === card.userId);
    if (saved) saveRememberedProfile({ ...saved, lastUsedAt: Date.now() });
    const state = location.state;
    const tenantDestination = typeof state?.onboardingReturn === 'string' && /^\/join-pg\/[0-9a-f]{32}$/.test(state.onboardingReturn)
      ? state.onboardingReturn
      : state?.from?.pathname === '/tenant/claim-stay'
        ? '/tenant/claim-stay' + (typeof state.from.search === 'string' ? state.from.search : '')
        : consumeQrReturn();
    navigate(result.role === 'PG_OWNER' ? '/owner/dashboard' : tenantDestination, { replace: true });
  });
  const remove = (signOut: boolean) => run('remove', async () => {
    if (!removing) return;
    if (signOut) {
      const result = await requireLocalLogout(auth.signOutWithResult);
      if (!mounted.current) return;
      setNotice(result.message || 'Signed out on this device.');
    }
    if (!removeRememberedProfile(removing.userId)) throw new Error('This browser could not remove the shortcut. Check storage permissions and retry.');
    setRemoving(null);
  });
  const disabled = Boolean(busy) || initializing;
  return <main className="remembered-page">
    <header className="remembered-header" inert={Boolean(removing)}>
      <div className="remembered-logo" aria-label="PG Buddy"><span>PG</span> <span>Buddy</span></div>
      <ThemeSwitch compact />
    </header>
    <section className="remembered-content" aria-busy={disabled} inert={Boolean(removing)}>
      <h1>Welcome back</h1>
      <p className="remembered-subtitle">Select your profile to continue.</p>
      <p className="remembered-help">One account can be signed in on this device at a time.</p>
      {initializing && <p className="remembered-status" role="status"><Loader2 className="animate-spin" size={18} /> Checking your session…</p>}
      {error && <div className="remembered-error" role="alert">{error}<p>Try selecting your profile again when you are ready.</p></div>}
      {notice && <p className="remembered-status" role="status">{notice}</p>}
      {!error && auth.profileLoadError && <p className="remembered-error" role="alert">Account details are temporarily unavailable. Select your profile to retry.</p>}
      <div className="remembered-grid">
        {profiles.map((card, index) => {
          const active = activeEligible && auth.user?.id === card.userId;
          return <article className="remembered-card" key={card.userId} style={{ animationDelay: `${index * 45}ms` }}>
            <button className="remembered-select" disabled={disabled} onClick={() => void select(card)}>
              <span className="remembered-avatar">
                {active && auth.role === 'PG_OWNER' ? <OwnerIdentityAvatar name={card.displayName} size={76} />
                  : active && auth.role === 'TENANT' ? <TenantAvatar name={card.displayName} mediaId={auth.profile?.avatar_media_id ?? null} size={76} />
                    : <span>{card.displayName.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()}</span>}
              </span>
              <strong>{card.displayName}</strong>
              <span>{card.role === 'PG_OWNER' ? 'PG Owner' : 'Tenant'}</span>
              {card.maskedEmail && <small>{card.maskedEmail}</small>}
              <span className={`remembered-session ${active ? 'is-active' : ''}`}>
                {busy === card.userId ? <><Loader2 size={14} className="animate-spin" /> Checking…</> : initializing ? 'Checking session…' : active ? 'Session available' : 'Sign-in required'}
              </span>
            </button>
            {managing && <button disabled={disabled} className="remembered-remove" aria-label={`Remove ${card.displayName}`} onClick={() => setRemoving(card)}><Trash2 size={16} /> Remove</button>}
          </article>;
        })}
        <button className="remembered-add" disabled={disabled} onClick={() => void run('add', () => openLogin())}>
          {busy === 'add' ? <Loader2 className="animate-spin" size={30} /> : <Plus size={30} />}<strong>Add another account</strong>
        </button>
      </div>
      {profiles.length === 0 && <p className="remembered-help">No saved profiles yet. Sign in and choose “Remember my profile on this device”.</p>}
      {activeEligible && !profiles.some(p => p.userId === auth.user?.id) && <button className="remembered-link" disabled={disabled}
        onClick={() => void select({ userId: auth.user!.id, displayName: auth.profile!.full_name })}>Continue as {auth.profile?.full_name}</button>}
      <nav className="remembered-actions" aria-label="Account actions">
        <button disabled={disabled || !profiles.length} onClick={() => setManaging(value => !value)}><Settings2 size={17} />{managing ? 'Done managing' : 'Manage saved profiles'}</button>
        {auth.user && <button disabled={disabled} onClick={() => void run('logout', () => openLogin())}><LogOut size={17} />Sign Out</button>}
        <button disabled={disabled} onClick={() => navigate('/auth', { state: { ...location.state, normalLogin: true } })}><ArrowLeft size={17} />Back to normal login</button>
      </nav>
    </section>
    <ModalSheet open={Boolean(removing)} onClose={() => { if (!busy) setRemoving(null); }} title="Remove saved profile?" subtitle="This removes the shortcut on this device. Your PG Buddy account will not be deleted.">
      <div className="remembered-dialog" ref={dialogBody}>
        <p>{removing?.displayName} {removing?.maskedEmail}</p>
        {removing?.userId === auth.user?.id && <p>You are currently signed in. Removing only the shortcut keeps your session active.</p>}
        {error && <p role="alert">{error}</p>}
        <button disabled={disabled} onClick={() => void remove(false)}>Remove saved shortcut</button>
        {removing?.userId === auth.user?.id && <button disabled={disabled} onClick={() => void remove(true)}>Sign out and remove saved profile</button>}
        <button disabled={disabled} onClick={() => setRemoving(null)}>Cancel</button>
      </div>
    </ModalSheet>
  </main>;
}
