import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { tenantPhotoCache } from '../lib/tenantPhotoCache';
import { offerLoginLocation, markOAuthLocationIntent, acceptOAuthLocationReturn, clearLoginCandidate } from '../features/governance/loginLocationLifecycle';
import { discardLoginLocations } from '../features/governance/loginLocationQueue';
import { clearSessionQueryCache } from '../lib/queryClient';
import { clearOwnerIdentityPrivateMediaCache } from '../features/onboarding/ownerIdentityApi';
import type { UserRole } from '../types/pgfinder';
import { clearWebsiteOAuthIntent, saveWebsiteOAuthIntent, websiteOAuthCallback, type WebsiteOAuthIntent } from './websiteOAuth';

export type AuthRole = UserRole;
export type RegistrationStatus = 'INCOMPLETE' | 'COMPLETED';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
export interface AuthOperationError {
  message: string | null;
  status?: number;
  code?: string;
}

export interface AuthProfile {
  id: string;
  full_name: string;
  mobile_number: string;
  mobile_verified_at: string | null;
  gender: string | null;
  city: string | null;
  preferred_language: 'en' | 'te' | 'hi';
  avatar_url: string | null;
  avatar_media_id: string | null;
  registration_status: RegistrationStatus;
  account_status: AccountStatus;
  created_at: string;
  updated_at: string;
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: AuthProfile | null;
  role: AuthRole | null;
  googleProviderAuthenticated: boolean;
  googleIdentityVerified: boolean;
  assuranceLevel: string | null;
  loading: boolean;
  profileLoading: boolean;
  profileLoadError: string | null;
  login: (email: string, password: string) => Promise<AuthOperationError>;
  signInWithGoogle: (intent?: WebsiteOAuthIntent) => Promise<AuthOperationError>;
  signInWithOtp: (email: string) => Promise<AuthOperationError>;
  verifyOtp: (email: string, token: string, type?: 'email' | 'recovery') => Promise<AuthOperationError & { session: Session | null }>;
  sendPasswordReset: (email: string) => Promise<AuthOperationError>;
  updatePassword: (password: string) => Promise<AuthOperationError>;
  updateEmail: (email: string) => Promise<AuthOperationError>;
  updateProfile: (patch: {
    full_name?: string;
    mobile_number?: string;
    gender?: string | null;
    city?: string | null;
    preferred_language?: 'en' | 'te' | 'hi';
  }) => Promise<AuthOperationError>;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const normalizeEmail = (email: string) => email.trim().toLowerCase();
type NotificationLogoutPreparation = {
  userId: string;
  prepare?: () => Promise<void>;
};

const authOperationError = (error: unknown): AuthOperationError => {
  if (!error || typeof error !== 'object') {
    return { message: null };
  }
  const authError = error as { message?: string; status?: number; code?: string };
  return {
    message: authError.message ?? null,
    status: authError.status,
    code: authError.code,
  };
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<AuthProfile | null>(null);
  const [role, setRole] = useState<AuthRole | null>(null);
  const [assuranceLevel, setAssuranceLevel] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileLoadError, setProfileLoadError] = useState<string | null>(null);
  const stateRequestId = useRef(0);
  const activeUserId = useRef<string | null>(null);
  const activePhotoId = useRef<string | null>(null);
  const loadedUserId = useRef<string | null>(null);
  const googleProviderAuthenticated = Boolean(
    user?.identities?.some((identity) => identity.provider === 'google')
    || user?.app_metadata?.provider === 'google'
    || (Array.isArray(user?.app_metadata?.providers) && user.app_metadata.providers.includes('google')),
  );
  const googleIdentityVerified = Boolean(
    user?.email_confirmed_at
    && (googleProviderAuthenticated || user.identities?.some((identity) => {
      if (identity.provider !== 'google') return false;
      const identityData = identity.identity_data as Record<string, unknown> | null;
      return identityData?.email_verified === true || identityData?.email_verified === 'true';
    })),
  );

  const fetchAssuranceLevel = useCallback(async () => {
    const requestedUserId = activeUserId.current;
    const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (activeUserId.current === requestedUserId) {
      setAssuranceLevel(error ? null : data.currentLevel);
    }
  }, []);

  const fetchAuthoritativeState = useCallback(async (authUser: Pick<User, 'id'> | null, background = false) => {
    const requestId = ++stateRequestId.current;
    if (!authUser) {
      loadedUserId.current = null;
      setProfile(null);
      setRole(null);
      setAssuranceLevel(null);
      setProfileLoadError(null);
      setProfileLoading(false);
      return;
    }
    // Initial loads and explicit recovery still block the guard; refreshing a
    // loaded account must not unmount pages whose mount effect calls us.
    if (!background || loadedUserId.current !== authUser.id) setProfileLoading(true);
    setProfileLoadError(null);
    try {
      const [profileResult, roleResult, assuranceResult] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', authUser.id).maybeSingle(),
        supabase.from('user_roles').select('role').eq('user_id', authUser.id).maybeSingle(),
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      ]);
      if (requestId !== stateRequestId.current) return;
      loadedUserId.current = profileResult.error || roleResult.error ? null : authUser.id;
      const nextProfile = profileResult.error ? null : (profileResult.data as AuthProfile | null);
      if (!profileResult.error) {
        const nextPhotoId = nextProfile?.avatar_media_id ?? null;
        if (activePhotoId.current && activePhotoId.current !== nextPhotoId) {
          tenantPhotoCache.invalidate(activePhotoId.current);
        }
        activePhotoId.current = nextPhotoId;
      }
      setProfile(nextProfile);
      const dbRole = roleResult.error ? null : roleResult.data?.role;
      setRole(dbRole === 'OWNER' ? 'PG_OWNER' : dbRole === 'TENANT' ? 'TENANT' : dbRole === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : null);
      setAssuranceLevel(assuranceResult.error ? null : assuranceResult.data.currentLevel);
      if (profileResult.error) setProfileLoadError(profileResult.error.message);
      else if (roleResult.error) setProfileLoadError(roleResult.error.message);
    } catch {
      if (requestId === stateRequestId.current) {
        loadedUserId.current = null;
        setProfile(null);
        setRole(null);
        setProfileLoadError('Unable to load your account details. Please retry.');
      }
    } finally {
      if (requestId === stateRequestId.current) setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    let authEventVersion = 0;
    void (async () => {
      try {
        if (websiteOAuthCallback) {
          // initialize() reuses the SDK's existing promise; do not exchange the code twice.
          const { error: callbackError } = await supabase.auth.initialize();
          if (callbackError) {
            if (mounted) setProfileLoadError('Google sign-in could not be completed. Please try again.');
            return;
          }
        }
        const { data, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (!mounted || authEventVersion !== 0) return;
        const nextSession = data.session;
        acceptOAuthLocationReturn(nextSession);
        const nextUser = nextSession?.user ?? null;
        activeUserId.current = nextUser?.id ?? null;
        setSession(nextSession);
        setUser(nextUser);
        await fetchAuthoritativeState(nextUser);
      } catch {
        if (mounted) setProfileLoadError('Unable to restore your account. Please retry.');
      } finally {
        if (mounted) setLoading(false);
      }
    })();

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'INITIAL_SESSION') return;
      authEventVersion += 1;
      if (event === 'SIGNED_IN') acceptOAuthLocationReturn(nextSession);
      setSession(nextSession);
      const nextUser = nextSession?.user ?? null;
      setUser(nextUser);
      const nextUserId = nextUser?.id ?? null;
      const identityChanged = nextUserId !== activeUserId.current;
      if (identityChanged) {
        tenantPhotoCache.setScope(null);
        clearOwnerIdentityPrivateMediaCache();
        activePhotoId.current = null;
        loadedUserId.current = null;
        const previous = activeUserId.current;
        if (previous) { clearLoginCandidate(); void discardLoginLocations(previous).catch(() => undefined); }
        stateRequestId.current += 1;
        void clearSessionQueryCache();
        activeUserId.current = nextUserId;
        setProfile(null);
        setRole(null);
        setAssuranceLevel(null);
        setProfileLoadError(null);
        setProfileLoading(Boolean(nextUser));
      }
      if (event === 'SIGNED_OUT') {
        void fetchAuthoritativeState(null);
        setLoading(false);
      } else if (identityChanged) {
        setTimeout(() => {
          if (mounted && activeUserId.current === nextUserId) void fetchAuthoritativeState(nextUser);
        }, 0);
      } else if (nextUser) {
        setTimeout(() => { void fetchAssuranceLevel(); }, 0);
      }
    });

    return () => {
      mounted = false;
      stateRequestId.current += 1;
      listener.subscription.unsubscribe();
    };
  }, [fetchAssuranceLevel, fetchAuthoritativeState]);

  const login = async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: normalizeEmail(email),
      password,
    });
    if (!error) offerLoginLocation(data.session);
    return authOperationError(error);
  };

  const signInWithGoogle = async (intent: WebsiteOAuthIntent = { mode: 'login', role: 'TENANT', referralCode: '', hasReferralCode: false }) => {
    try {
      saveWebsiteOAuthIntent(intent);
      markOAuthLocationIntent();
      const redirectTo = Capacitor.isNativePlatform()
        ? `${window.location.origin}${window.location.pathname}#/auth`
        : `${window.location.origin}/#/auth`;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo, queryParams: { prompt: 'select_account' } },
      });
      if (error) clearWebsiteOAuthIntent();
      return authOperationError(error);
    } catch (error) {
      clearWebsiteOAuthIntent();
      return { message: error instanceof Error ? error.message : 'Unable to start Google sign-in. Please retry.' };
    }
  };

  const signInWithOtp = async (email: string) => {
    const { error } = await supabase.auth.signInWithOtp({
      email: normalizeEmail(email),
      options: { shouldCreateUser: true },
    });
    return authOperationError(error);
  };

  const verifyOtp = async (email: string, token: string, type: 'email' | 'recovery' = 'email') => {
    const { data, error } = await supabase.auth.verifyOtp({
      email: normalizeEmail(email),
      token: token.trim(),
      type,
    });
    if (!error && type === 'email') offerLoginLocation(data.session);
    return { ...authOperationError(error), session: data.session };
  };

  const sendPasswordReset = async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(normalizeEmail(email));
    return authOperationError(error);
  };

  const updatePassword = async (password: string) => {
    const { error } = await supabase.auth.updateUser({ password });
    return authOperationError(error);
  };

  const updateEmail = async (email: string) => {
    const { error } = await supabase.auth.updateUser({ email: normalizeEmail(email) });
    return authOperationError(error);
  };

  const updateProfile = async (patch: {
    full_name?: string;
    mobile_number?: string;
    gender?: string | null;
    city?: string | null;
    preferred_language?: 'en' | 'te' | 'hi';
  }) => {
    const { error } = await supabase.rpc('update_profile', Object.fromEntries(
      Object.entries(patch).map(([key, value]) => [`p_${key}`, value]),
    ));
    if (!error) await fetchAuthoritativeState(user);
    return authOperationError(error);
  };

  const refreshProfile = useCallback(async () => {
    const id = activeUserId.current;
    await fetchAuthoritativeState(id ? { id } : null, true);
  }, [fetchAuthoritativeState]);

  const signOut = async () => {
    const expectedUserId = user?.id ?? activeUserId.current;
    if (expectedUserId) {
      const preparation: NotificationLogoutPreparation = { userId: expectedUserId };
      window.dispatchEvent(new CustomEvent('pgbuddy:notification-logout-start', {
        detail: preparation,
      }));
      try {
        await preparation.prepare?.();
      } catch {
        console.warn('Local notification cleanup could not be completed.');
      }
    }

    if (Capacitor.isNativePlatform() && expectedUserId) {
      if (navigator.onLine) {
        try {
          const installationId = localStorage.getItem('pgbuddy.push.installationId');
          const installationSecret = localStorage.getItem('pgbuddy.push.installationSecret');
          const { data: beforeRevoke, error: sessionError } = await supabase.auth.getSession();
          if (!sessionError && beforeRevoke.session?.user.id === expectedUserId
              && installationId && installationSecret) {
            const controller = new AbortController();
            let timeoutId: number | undefined;
            const timeout = new Promise<null>((resolve) => {
              timeoutId = window.setTimeout(() => {
                controller.abort();
                resolve(null);
              }, 5000);
            });
            const result = await Promise.race([
              supabase.rpc('notification_revoke_device_v2', {
                p_installation_id: installationId,
                p_installation_secret: installationSecret,
                p_expected_user_id: expectedUserId,
                p_reason: 'USER_LOGOUT',
              }).abortSignal(controller.signal),
              timeout,
            ]).finally(() => {
              if (timeoutId !== undefined) window.clearTimeout(timeoutId);
            });
            if (result === null) console.warn('Device revocation timed out; remote revocation is unconfirmed.');
            else if (result.error) console.warn('Device notification revocation was not confirmed.');
          }
        } catch {
          console.warn('Device notification revocation could not be completed.');
        }
      } else {
        // Offline logout is local-only; the server record may remain active until a later authenticated update.
        console.warn('Offline logout cannot confirm remote device revocation.');
      }
    }
    if (expectedUserId) {
      try {
        const { data: currentSession, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) {
          console.error('Logout stopped because the active session could not be verified.');
          return;
        }
        if (currentSession.session?.user.id !== expectedUserId
            || activeUserId.current !== expectedUserId) return;
      } catch {
        console.error('Logout stopped because the active session could not be verified.');
        return;
      }
    }

    let localSignOutError: unknown = null;
    try {
      let timeoutId: number | undefined;
      const result = await Promise.race([
        supabase.auth.signOut({ scope: 'local' }).then(({ error }) => ({ kind: 'result' as const, error })),
        new Promise<{ kind: 'timeout' }>((resolve) => {
          timeoutId = window.setTimeout(() => resolve({ kind: 'timeout' }), 5000);
        }),
      ]).finally(() => {
        if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      });
      localSignOutError = result.kind === 'timeout'
        ? new Error('Local sign-out remote request timed out.')
        : result.error;
    } catch (error) {
      localSignOutError = error;
    }
    let sessionAfterLogout: Awaited<ReturnType<typeof supabase.auth.getSession>>;
    try {
      sessionAfterLogout = await supabase.auth.getSession();
    } catch {
      console.error('Logout could not verify that the persisted local session was removed.');
      return;
    }
    if (sessionAfterLogout.error || sessionAfterLogout.data.session) {
      console.error('Logout did not clear the local session; authentication state was retained.');
      return;
    }
    if (localSignOutError) {
      console.warn('Local logout completed, but remote refresh-token revocation was not confirmed.');
    }

    await clearSessionQueryCache();
    tenantPhotoCache.setScope(null);
    clearOwnerIdentityPrivateMediaCache();
    setSession(null);
    setUser(null);
    setProfile(null);
    setRole(null);
  };

  return (
    <AuthContext.Provider value={{
      session, user, profile, role, googleProviderAuthenticated, googleIdentityVerified, assuranceLevel, loading, profileLoading, profileLoadError,
      login, signInWithGoogle, signInWithOtp, verifyOtp, sendPasswordReset, updatePassword,
      updateEmail, updateProfile, refreshProfile, signOut, logout: signOut,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
