import { consumeQrReturn } from '../../features/onboarding/onboardingReturn';
// DEMO integration: removable login entry; never creates an authentication session.
import { DEMO_ENABLED, openDemo } from '../../demo/demoConfig';
import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Building2, Check, Eye, EyeOff, Loader2, LockKeyhole, Mail, ShieldCheck, Tag, UserRound } from 'lucide-react';
import { ThemeSwitch } from '../../components/ui/Primitives';
import { useAuth } from '../../auth/AuthContext';
import type { AuthOperationError } from '../../auth/AuthContext';
import { supabase } from '../../lib/supabase';
import { normalizeReferralCode, validateReferralCode } from '../../features/referrals/referralApi';
import { clearWebsiteOAuthIntent, readWebsiteOAuthIntent, websiteOAuthCallback } from '../../auth/websiteOAuth';
import { readRememberedProfiles, rememberAuthenticatedProfile } from '../../auth/rememberedProfiles';

type Mode = 'login' | 'register' | 'forgot';
type AdminMfaMode = 'setup' | 'verify';

interface AdminTotpSetup {
  factorId: string;
  qrCode: string;
  secret: string;
}

const modeFromLocation = (pathname: string, search: string, fallback: Mode = 'login'): Mode => {
  const hashSearchIndex = window.location.hash.indexOf('?');
  const hashSearch = hashSearchIndex < 0 ? '' : window.location.hash.slice(hashSearchIndex + 1);
  const requestedMode = new URLSearchParams(search).get('mode')
    || new URLSearchParams(hashSearch).get('mode');
  if (requestedMode === 'login' || requestedMode === 'register' || requestedMode === 'forgot') {
    return requestedMode;
  }
  if (pathname === '/register') return 'register';
  if (pathname === '/forgot-password') return 'forgot';
  return fallback;
};

const GoogleBrandIcon: React.FC = () => (
  <svg aria-hidden="true" viewBox="0 0 48 48" className="h-5 w-5">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" transform="translate(0 5)" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.73 7.18l7.66 5.95c4.47-4.13 7.11-10.22 7.11-17.6Z" transform="translate(0 1)" />
    <path fill="#FBBC05" d="M10.53 28.59a14.4 14.4 0 0 1 0-9.18l-7.98-6.2a23.9 23.9 0 0 0 0 21.58l7.98-6.2Z" transform="translate(0 5)" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.8l-7.66-5.95c-2.13 1.43-4.86 2.27-8.24 2.27-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.2C6.51 42.62 14.62 48 24 48Z" transform="translate(0 -5)" />
  </svg>
);

const BrandWordmark: React.FC<{ size?: 'small' | 'large' }> = ({ size = 'small' }) => (
  <div
    className={`auth-wordmark inline-flex items-baseline justify-center font-display font-bold tracking-tight ${
      size === 'large' ? 'text-5xl sm:text-6xl' : 'text-3xl'
    }`}
    aria-label="PG Buddy"
  >
    <span className="text-[#087F23]">PG</span>{' '}
    <span className="text-[#B52B25]">Buddy</span>
  </div>
);

export const AuthPage: React.FC = () => {
  const navigate = useNavigate();
  const tenantReturnDestination = () => {
    const state = window.history.state?.usr;
    if (typeof state?.onboardingReturn === 'string' && /^\/join-pg\/[0-9a-f]{32}$/.test(state.onboardingReturn)) {
      consumeQrReturn();
      return state.onboardingReturn;
    }
    if (state?.from?.pathname === '/tenant/claim-stay') return '/tenant/claim-stay' + (typeof state.from.search === 'string' ? state.from.search : '');
    return consumeQrReturn();
  };

  const location = useLocation();
  const auth = useAuth();
  const [oauthIntent] = useState(() => readWebsiteOAuthIntent());
  const [rememberProfile, setRememberProfile] = useState(websiteOAuthCallback && oauthIntent?.rememberProfile === true);
  const rememberAttempt = useRef(Boolean(websiteOAuthCallback && oauthIntent));
  const rememberEmail = useRef<string | null>(null);
  const rememberedUser = useRef<string | null>(null);
  const loginAttempt = useRef(false);
  const [normalLogin, setNormalLogin] = useState(
    Boolean(location.state?.normalLogin) || !readRememberedProfiles().length
  );
  const [mode, setMode] = useState<Mode>(() => modeFromLocation(location.pathname, location.search, oauthIntent?.mode));

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(typeof location.state?.logoutNotice === 'string' ? location.state.logoutNotice : '');

  const [role, setRole] = useState<'TENANT' | 'OWNER'>(oauthIntent?.role ?? 'TENANT');
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [gender, setGender] = useState('');
  const [city, setCity] = useState('');
  const [cityError, setCityError] = useState('');
  const [language, setLanguage] = useState<'en' | 'te' | 'hi'>('en');
  const [referralCode, setReferralCode] = useState(oauthIntent?.referralCode ?? '');
  const [hasReferralCode, setHasReferralCode] = useState(oauthIntent?.hasReferralCode ?? false);
  const [referralValidation, setReferralValidation] = useState<'idle' | 'validating' | 'valid' | 'invalid'>('idle');
  const [referralValidationName, setReferralValidationName] = useState('');
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordConfigured, setPasswordConfigured] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [showPassword, setShowPassword] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaFactorId, setMfaFactorId] = useState('');
  const [mfaChallengeId, setMfaChallengeId] = useState('');
  const [mfaLoading, setMfaLoading] = useState(false);
  const [adminMfaMode, setAdminMfaMode] = useState<AdminMfaMode | null>(null);
  const [mfaSetup, setMfaSetup] = useState<AdminTotpSetup | null>(null);
  const [showMfaSecret, setShowMfaSecret] = useState(false);
  const mfaAttemptRef = useRef(false);

  useEffect(() => {
    setMode(modeFromLocation(location.pathname, location.search, oauthIntent?.mode));
  }, [location.pathname, location.search, oauthIntent]);

  useEffect(() => {
    if (!hasReferralCode) {
      setReferralValidation('idle');
      setReferralValidationName('');
      return;
    }
    const code = normalizeReferralCode(referralCode);
    if (code.length !== 8) {
      setReferralValidation('idle');
      setReferralValidationName('');
      return;
    }
    let active = true;
    setReferralValidation('validating');
    const timer = window.setTimeout(() => {
      void validateReferralCode(code)
        .then((result) => {
          if (!active) return;
          setReferralValidation(result.valid ? 'valid' : 'invalid');
          setReferralValidationName(result.displayName || '');
        })
        .catch(() => {
          if (active) setReferralValidation('invalid');
        });
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [hasReferralCode, referralCode]);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setTimeout(() => setResendSeconds((seconds) => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  useEffect(() => {
    if (!auth.user) {
      mfaAttemptRef.current = false;
      setAdminMfaMode(null);
      setMfaFactorId('');
      setMfaChallengeId('');
      setMfaSetup(null);
      setShowMfaSecret(false);
    }
  }, [auth.user]);

  useEffect(() => {
    if ((location.state as { accountDenied?: boolean } | null)?.accountDenied) {
      setError('This account is suspended or deactivated.');
    }
  }, [location.state]);

  useEffect(() => {
    const hashQuery = window.location.hash.includes('?')
      ? window.location.hash.slice(window.location.hash.indexOf('?') + 1)
      : '';
    const params = new URLSearchParams(`${window.location.search.replace(/^\?/, '')}&${hashQuery}`);
    const oauthError = params.get('error_description') || params.get('error');
    if (oauthError) {
      setError(oauthError);
    }
  }, [location.search, location.hash]);

  useEffect(() => {
    if (auth.profileLoadError && !auth.user) setError(auth.profileLoadError);
  }, [auth.profileLoadError, auth.user]);

  useEffect(() => {
    // The pre-redirect form choice wins over stale referral-link storage on this return.
    if (oauthIntent) return;
    const hashQuery = window.location.hash.includes('?')
      ? window.location.hash.slice(window.location.hash.indexOf('?') + 1)
      : '';
    const params = new URLSearchParams(`${window.location.search.replace(/^\?/, '')}&${hashQuery}`);
    const linkedCode = params.get('ref');
    const linkedRole = params.get('role');
    if (linkedCode) {
      const normalized = normalizeReferralCode(linkedCode);
      setReferralCode(normalized);
      setHasReferralCode(true);
      sessionStorage.setItem('pg_referral_code', normalized);
    } else {
      const savedCode = normalizeReferralCode(sessionStorage.getItem('pg_referral_code') || '');
      if (savedCode) {
        setReferralCode(savedCode);
        setHasReferralCode(true);
      }
    }
    if (linkedRole === 'tenant' || linkedRole === 'owner') {
      setRole(linkedRole === 'owner' ? 'OWNER' : 'TENANT');
    }
  }, [location.search, location.hash, oauthIntent]);

  useEffect(() => {
    if (auth.loading || auth.profileLoading || !auth.user || busy) return;
    if (mode === 'forgot') return;

    setEmail(normalizeEmail(auth.user.email || ''));
    if (auth.profileLoadError) {
      setError('We could not load your account profile. Please retry.');
      return;
    }
    if (auth.profile?.registration_status === 'COMPLETED') {
      clearWebsiteOAuthIntent();
      if (auth.profile.account_status !== 'ACTIVE') {
        setError('This account is suspended or deactivated.');
        return;
      }
      if (!auth.role) {
        setError('Your account role could not be verified. Contact support.');
        return;
      }
      if (auth.role === 'SUPER_ADMIN') {
        if (auth.assuranceLevel === 'aal2') {
          navigate('/admin/dashboard', { replace: true });
        } else {
          if (!mfaAttemptRef.current) {
            mfaAttemptRef.current = true;
            void startAdminMfa();
          }
        }
        return;
      }
      if (rememberProfile && rememberAttempt.current && rememberedUser.current !== auth.user.id
        && (rememberEmail.current === null || rememberEmail.current === (auth.user.email ?? '').trim().toLowerCase())) {
        rememberedUser.current = auth.user.id;
        const saved = rememberAuthenticatedProfile({ consent: true, user: auth.user, profile: auth.profile, role: auth.role });
        if (saved === 'unavailable') {
          setNotice('Signed in, but this browser could not save your profile shortcut.');
          setNormalLogin(true);
          return;
        }
      }
      if (normalLogin) return;
      const profilesAfterLogin = readRememberedProfiles();
      if (!rememberAttempt.current && profilesAfterLogin.length > 0 && auth.role !== 'SUPER_ADMIN') {
        navigate('/select-profile', { replace: true });
        return;
      }
      navigate(auth.role === 'PG_OWNER' ? '/owner/dashboard' : tenantReturnDestination(), { replace: true });
      return;
    }
    if (auth.profile?.registration_status === 'INCOMPLETE' || !auth.profile) {
      setMode('register');
      if (auth.role === 'PG_OWNER') setRole('OWNER');
      else if (auth.role === 'TENANT') setRole('TENANT');
      if (auth.googleProviderAuthenticated) {
        const metadata = auth.user.user_metadata;
        const googleName = typeof metadata.full_name === 'string'
          ? metadata.full_name
          : typeof metadata.name === 'string'
            ? metadata.name
            : '';
        setFullName((previous) => previous || googleName);
      } else if (auth.user.email_confirmed_at) {
        setOtpVerified(true);
        setNotice('Your email is verified. Complete your profile and password setup.');
      }
    }
    if ((location.state as { registrationResume?: boolean } | null)?.registrationResume) {
      setMode('register');
    }
  }, [auth.loading, auth.profileLoading, auth.profileLoadError, auth.user, auth.profile, auth.role, auth.assuranceLevel, auth.googleProviderAuthenticated, auth.googleIdentityVerified, location.state, location.search, mode, normalLogin, rememberProfile, busy]);

  const normalizeEmail = (value: string) => value.trim().toLowerCase();
  const formatAuthError = (operation: AuthOperationError): string => {
    const message = operation.message || '';
    if (operation.status && operation.status >= 500) {
      return 'Supabase could not complete the email request. Confirm custom SMTP and email template configuration.';
    }
    if (/smtp|resend|sender|email.*send|send.*email/i.test(message)) {
      return 'Supabase could not deliver the email through custom SMTP. Confirm the Resend SMTP settings.';
    }
    if (/network|fetch failed|failed to fetch|load failed/i.test(message)) {
      return 'Network error while contacting Supabase. Check your connection and try again.';
    }
    if (operation.code === 'over_email_send_rate_limit' || /rate|limit/i.test(message)) {
      return 'Too many email requests. Wait before requesting another code.';
    }
    if (operation.code === 'validation_failed' || /invalid.*email|email.*invalid/i.test(message)) {
      return 'Enter a valid email address.';
    }
    if (/expired/i.test(message)) return 'This code has expired. Request a new code.';
    if (/otp|token|already been used|invalid.*code/i.test(message)) return 'The code is incorrect or has already been used.';
    return message || 'Authentication request failed. Please try again.';
  };

  const createAdminChallenge = async (factorId: string): Promise<string | null> => {
    const { data, error: challengeError } = await supabase.auth.mfa.challenge({ factorId });
    if (challengeError) {
      setError('Unable to start the authenticator challenge. Retry and enter a current code.');
      return null;
    }
    return data.id;
  };

  const startAdminMfa = async () => {
    if (mfaLoading) return;
    setMfaLoading(true);
    setError('');
    try {
      const { data: factorData, error: factorError } = await supabase.auth.mfa.listFactors();
      if (factorError) {
        setAdminMfaMode(null);
        setError('Unable to inspect Admin authenticator factors. Please retry.');
        return;
      }

      const totpFactors = factorData.all.filter((factor) => factor.factor_type === 'totp');
      const verifiedFactor = totpFactors.find((factor) => factor.status === 'verified');
      if (verifiedFactor) {
        setMfaSetup(null);
        setMfaFactorId(verifiedFactor.id);
        setAdminMfaMode('verify');
        const challengeId = await createAdminChallenge(verifiedFactor.id);
        setMfaChallengeId(challengeId || '');
        return;
      }

      const pendingFactors = totpFactors.filter((factor) => factor.status === 'unverified');
      if (mfaSetup && pendingFactors.some((factor) => factor.id === mfaSetup.factorId)) {
        for (const pendingFactor of pendingFactors) {
          if (pendingFactor.id === mfaSetup.factorId) continue;
          const { error: duplicateError } = await supabase.auth.mfa.unenroll({ factorId: pendingFactor.id });
          if (duplicateError) {
            setAdminMfaMode(null);
            setError('An extra unfinished authenticator setup could not be cleared. Please retry.');
            return;
          }
        }
        setAdminMfaMode('setup');
        setMfaFactorId(mfaSetup.factorId);
        return;
      }

      for (const pendingFactor of pendingFactors) {
        const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId: pendingFactor.id });
        if (unenrollError) {
          setAdminMfaMode(null);
          setError('An unfinished authenticator setup could not be cleared. Please retry.');
          return;
        }
      }

      const { data: enrollment, error: enrollmentError } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'PG Finder Admin',
      });
      if (enrollmentError) {
        setAdminMfaMode(null);
        setError('Unable to create an authenticator setup. Please retry.');
        return;
      }

      setMfaFactorId(enrollment.id);
      setMfaChallengeId('');
      setMfaSetup({
        factorId: enrollment.id,
        qrCode: enrollment.totp.qr_code,
        secret: enrollment.totp.secret,
      });
      setAdminMfaMode('setup');
    } catch {
      setAdminMfaMode(null);
      setError('Unable to prepare Admin authenticator setup. Check your connection and retry.');
    } finally {
      setMfaLoading(false);
    }
  };

  const handleAdminMfa = async () => {
    if (busy || !mfaFactorId || !adminMfaMode || !/^\d{6}$/.test(mfaCode)) {
      setError('Enter the six-digit authenticator code.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      let challengeId = mfaChallengeId;
      if (!challengeId) {
        challengeId = await createAdminChallenge(mfaFactorId) || '';
        if (!challengeId) return;
        setMfaChallengeId(challengeId);
      }

      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId: mfaFactorId,
        challengeId,
        code: mfaCode,
      });
      if (verifyError) {
        setMfaChallengeId('');
        setMfaCode('');
        setError(/expired|challenge/i.test(verifyError.message)
          ? 'That challenge expired. Request a new challenge and enter a current code.'
          : 'The authenticator code was not accepted. Check the code and try again.');
        return;
      }

      const { data: assuranceData, error: assuranceError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assuranceError || assuranceData.currentLevel !== 'aal2') {
        setMfaChallengeId('');
        setMfaCode('');
        setError('Authenticator verification did not establish AAL2. Retry verification before continuing.');
        return;
      }

      const userId = auth.user?.id;
      if (!userId) {
        setError('Your Admin session ended. Sign in again.');
        return;
      }
      const [profileResult, roleResult] = await Promise.all([
        supabase.from('profiles').select('registration_status,account_status').eq('id', userId).maybeSingle(),
        supabase.from('user_roles').select('role').eq('user_id', userId).maybeSingle(),
      ]);
      if (profileResult.error || roleResult.error) {
        setError('Could not re-verify Admin authorization. Retry before continuing.');
        return;
      }
      if (profileResult.data?.registration_status !== 'COMPLETED'
        || profileResult.data.account_status !== 'ACTIVE'
        || roleResult.data?.role !== 'SUPER_ADMIN') {
        setError('This account is not authorized for the Admin dashboard.');
        return;
      }

      setMfaCode('');
      setMfaSetup(null);
      setAdminMfaMode(null);
      await auth.refreshProfile();
      navigate('/admin/dashboard', { replace: true });
    } catch {
      setMfaChallengeId('');
      setMfaCode('');
      setError('Authenticator verification failed. Check your connection and retry.');
    } finally {
      setBusy(false);
    }
  };

  const handleRetryAdminChallenge = async () => {
    if (busy || mfaLoading || !mfaFactorId) return;
    setMfaLoading(true);
    setError('');
    try {
      const challengeId = await createAdminChallenge(mfaFactorId);
      setMfaChallengeId(challengeId || '');
    } catch {
      setError('Unable to start a new authenticator challenge. Retry.');
    } finally {
      setMfaLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    rememberAttempt.current = true;
    rememberEmail.current = null;
    setNormalLogin(false);
    const oauthError = await auth.signInWithGoogle({
      mode: mode === 'register' ? 'register' : 'login',
      role,
      referralCode: hasReferralCode ? normalizeReferralCode(referralCode) : '',
      hasReferralCode,
      rememberProfile,
    });
    if (oauthError.message) {
      setBusy(false);
      setError(formatAuthError(oauthError));
    }
  };

  const handleUseDifferentAccount = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    const result = await auth.signOutWithResult();
    setBusy(false);
    if (!result.localSessionRemoved) {
      setError(result.message || 'Could not confirm sign out. Please retry.');
      return;
    }
    rememberAttempt.current = false;
    rememberEmail.current = null;
    rememberedUser.current = null;
    setRememberProfile(false);
    setNormalLogin(false);
    setEmail('');
    clearWebsiteOAuthIntent();
    setPassword('');
    setConfirmPassword('');
    setOtp('');
    setOtpSent(false);
    setOtpVerified(false);
    setPasswordConfigured(false);
    setResendSeconds(0);
    setFullName('');
    setMobile('');
    setGender('');
    setCity('');
    setLanguage('en');
    setReferralCode('');
    setHasReferralCode(false);
    setTerms(false);
    setPrivacy(false);
    setMode('login');
    setNotice(result.message || '');
  };

  const googleAuthButton = (
    <button
      type="button"
      onClick={() => void handleGoogleSignIn()}
      disabled={busy}
      className="w-full min-h-12 rounded-xl border border-[#D1D5DB] dark:border-[#4B5563] bg-white dark:bg-[#1F2937] text-[#1F2937] dark:text-[#F9FAFB] text-sm font-semibold hover:bg-[#F9FAFB] dark:hover:bg-[#273449] disabled:opacity-60 flex items-center justify-center gap-3 transition-colors"
    >
      {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <GoogleBrandIcon />}
      {busy ? 'Connecting to Google…' : 'Continue with Google'}
    </button>
  );

  const authDivider = (
    <div className="flex items-center gap-3 text-xs text-[#64748B] dark:text-[#9CA3AF]" aria-hidden="true">
      <span className="h-px flex-1 bg-[#E2E8F0] dark:bg-[#374151]" />
      <span>OR</span>
      <span className="h-px flex-1 bg-[#E2E8F0] dark:bg-[#374151]" />
    </div>
  );

  const handleAdminLogout = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) {
        setError('Could not securely sign out. Retry before leaving this screen.');
        return;
      }
      navigate('/auth', { replace: true });
    } catch {
      setError('Could not securely sign out. Check your connection and retry.');
    } finally {
      setBusy(false);
    }
  };

  const adminMfaPanel = (
    <div className="w-full space-y-3 rounded-xl border border-[#E2E8F0] dark:border-[#374151] bg-white dark:bg-[#111827] p-4">
      <div>
        <h1 className="text-xl font-bold">{adminMfaMode === 'setup' ? 'Set Up Admin Security' : 'Admin Verification'}</h1>
        <p className="mt-1 text-sm text-[#64748B] dark:text-[#9CA3AF]">
          {adminMfaMode === 'setup'
            ? 'Install Google Authenticator or Microsoft Authenticator, then scan this QR code or enter the setup key.'
            : 'Enter the current six-digit code from your verified authenticator app.'}
        </p>
      </div>
      {mfaLoading && (
        <p className="flex items-center gap-2 text-xs text-[#64748B]" role="status">
          <Loader2 className="h-4 w-4 animate-spin" />
          Preparing secure authenticator setup…
        </p>
      )}
      {adminMfaMode === 'setup' && mfaSetup && (
        <div className="space-y-3 rounded-lg bg-[#F7F9F8] dark:bg-[#1F2937] p-3 text-center">
          <img src={mfaSetup.qrCode} alt="Supabase authenticator setup QR code" className="mx-auto h-48 w-48 rounded bg-white p-2" />
          <button type="button" onClick={() => setShowMfaSecret((shown) => !shown)} className="text-xs font-semibold text-[#047857] dark:text-[#34D399] underline">
            {showMfaSecret ? 'Hide setup key' : 'Show setup key instead'}
          </button>
          {showMfaSecret && (
            <p className="break-all rounded bg-white dark:bg-[#111827] p-2 font-mono text-xs" aria-label="Manual authenticator setup key">
              {mfaSetup.secret}
            </p>
          )}
        </div>
      )}
      {adminMfaMode === 'verify' && (
        <p className="text-xs text-[#64748B] dark:text-[#9CA3AF]">
          Your verified authenticator factor is ready. AAL2 is required before Admin pages can open.
        </p>
      )}
      {adminMfaMode && (
        <label className="block text-sm font-medium">
          Authenticator code
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={mfaCode}
            onChange={(event) => setMfaCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
            className="mt-1.5 h-11 w-full rounded-lg border border-[#E2E8F0] dark:border-[#374151] bg-white dark:bg-[#1F2937] px-3 text-center tracking-widest"
          />
        </label>
      )}
      {error && <p className="text-xs text-[#DC2626]" role="alert">{error}</p>}
      {!adminMfaMode && !mfaLoading && (
        <button type="button" disabled={busy} onClick={() => { mfaAttemptRef.current = true; void startAdminMfa(); }} className="w-full text-xs text-[#047857] underline disabled:opacity-60">
          Retry Admin security setup
        </button>
      )}
      <button
        type="button"
        onClick={() => void handleAdminMfa()}
        disabled={busy || mfaLoading || !adminMfaMode || !/^\d{6}$/.test(mfaCode) || (adminMfaMode === 'setup' && !mfaSetup)}
        className="w-full min-h-11 rounded-lg bg-[#047857] text-white text-sm font-semibold disabled:opacity-60"
      >
        {busy ? 'Verifying…' : 'Verify and Continue'}
      </button>
      {adminMfaMode && !mfaChallengeId && (
        <button type="button" disabled={busy || mfaLoading} onClick={() => void handleRetryAdminChallenge()} className="w-full text-xs text-[#047857] underline disabled:opacity-60">
          Request a new challenge
        </button>
      )}
      <button type="button" disabled={busy} onClick={() => void handleAdminLogout()} className="w-full min-h-10 rounded-lg border border-[#D1D5DB] dark:border-[#4B5563] text-sm font-semibold disabled:opacity-60">
        Log out
      </button>
    </div>
  );

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || loginAttempt.current) return;
    loginAttempt.current = true;
    rememberAttempt.current = true;
    rememberEmail.current = normalizeEmail(email);
    setNormalLogin(false);
    setBusy(true); setError(''); setNotice('');
    try {
      const loginError = await auth.login(email, password);
      if (loginError.message) {
        setError(loginError.message === 'Invalid login credentials'
          ? 'Email or password is incorrect.'
          : formatAuthError(loginError));
        return;
      }
      // AuthProvider owns the account load; the effect above handles validation/navigation.
    } catch {
      setError('Sign-in could not be completed. Check your connection and retry.');
    } finally {
      loginAttempt.current = false;
      setBusy(false);
    }
  };

  const handleSendOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || resendSeconds > 0) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email))) {
      setError('Enter a valid email address.');
      return;
    }
    setBusy(true); setError(''); setNotice('');
    const otpError = await auth.signInWithOtp(email);
    setBusy(false);
    if (otpError.message) {
      setError(formatAuthError(otpError));
      return;
    }
    setOtpSent(true);
    setResendSeconds(60);
    setNotice(`An 8-digit code was sent to ${normalizeEmail(email)}.`);
  };

  const handleVerifyOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || otpVerified) return;
    if (!/^[0-9]{8}$/.test(otp)) { setError('Enter exactly 8 numeric digits.'); return; }
    setBusy(true); setError('');
    rememberAttempt.current = true;
    rememberEmail.current = normalizeEmail(email);
    try {
      const verification = await auth.verifyOtp(email, otp, 'email');
      const verifyError = verification.message;
      const session = verification.session;
      if (verifyError) {
        setError(formatAuthError(verification));
        return;
      }
      if (!session?.user || normalizeEmail(session.user.email || '') !== normalizeEmail(email)) {
        setError('Verified email does not match this registration.');
        return;
      }
      const completedProfile = await supabase
        .from('profiles')
        .select('registration_status,account_status')
        .eq('id', session.user.id)
        .maybeSingle();
      if (completedProfile.error) {
        setError('Unable to verify your existing account. Please try again.');
        return;
      }
      if (completedProfile.data?.registration_status === 'COMPLETED') {
        const result = await auth.signOutWithResult();
        if (!result.localSessionRemoved) { setError(result.message || 'Could not confirm sign out.'); return; }
        rememberAttempt.current = false;
        setOtpVerified(false);
        setOtp('');
        setMode('login');
        setNotice(completedProfile.data.account_status === 'ACTIVE'
          ? 'This account is already registered. Sign in with your password.'
          : 'This account is suspended or deactivated.');
        return;
      }
      setOtpVerified(true);
      setPasswordConfigured(false);
      setNotice('Email verified. Create your password and account.');
    } catch { setError('Email verification could not be completed. Please retry.'); }
    finally { setBusy(false); }
  };

  const handleCreateAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    rememberAttempt.current = true;
    rememberEmail.current = normalizeEmail(auth.user?.email || email);
    setNormalLogin(false);
    const normalizedCity = city.trim();
    if (role === 'OWNER' && (normalizedCity.length < 2 || normalizedCity.length > 100)) {
      setCityError('Enter your city using 2 to 100 characters.');
      setError('');
      return;
    }
    setCityError('');
    const isGoogleRegistration = auth.googleProviderAuthenticated;
    if (!isGoogleRegistration && !otpVerified) { setError('Verify your email first.'); return; }
    if (isGoogleRegistration && !auth.user) { setError('Your Google session is no longer available. Sign in again.'); return; }
    if (isGoogleRegistration && !auth.googleIdentityVerified) { setError('This Google account email is not confirmed. Use a verified Google account.'); return; }
    if (!fullName.trim()) { setError('Enter your full name.'); return; }
    if (fullName.trim().length > 100) { setError('Name must be 100 characters or fewer.'); return; }
    const digits = mobile.replace(/\D/g, '');
    if (!/^([6-9]\d{9})$/.test(digits)) { setError('Enter a valid Indian mobile number starting with 6, 7, 8 or 9.'); return; }
    if (!isGoogleRegistration && password.length < 12) { setError('Password must be at least 12 characters.'); return; }
    if (!isGoogleRegistration && password !== confirmPassword) { setError('Passwords do not match.'); return; }
    if (!terms || !privacy) { setError('Accept the Terms and Privacy Policy to continue.'); return; }
    if (hasReferralCode) {
      const normalizedReferral = normalizeReferralCode(referralCode);
      if (normalizedReferral.length !== 8) {
        setError('Enter a valid eight-character referral code or remove it.');
        return;
      }
      if (referralValidation !== 'valid') {
        setError('Validate the referral code or remove it before continuing.');
        return;
      }
    }

    setBusy(true); setError('');
    const sessionResult = await supabase.auth.getSession();
    const currentUser = sessionResult.data.session?.user;
    if (!currentUser) {
      setBusy(false);
      setError('Your verified session is no longer available. Verify the email again.');
      setOtpVerified(false);
      return;
    }

    const [existingProfile, existingRole] = await Promise.all([
      supabase.from('profiles').select('registration_status,account_status').eq('id', currentUser.id).maybeSingle(),
      supabase.from('user_roles').select('role').eq('user_id', currentUser.id).maybeSingle(),
    ]);
    if (existingProfile.error || existingRole.error) {
      setBusy(false);
      setError('Unable to verify your existing account. Please try again.');
      return;
    }
    if (existingProfile.data?.registration_status === 'COMPLETED') {
      setBusy(false);
      const result = await auth.signOutWithResult();
      if (!result.localSessionRemoved) { setError(result.message || 'Could not confirm sign out.'); return; }
      rememberAttempt.current = false;
      setMode('login');
      setOtpVerified(false);
      setNotice('This account is already registered. Sign in with your password.');
      return;
    }
    if (existingProfile.data?.account_status === 'SUSPENDED' || existingProfile.data?.account_status === 'DEACTIVATED') {
      setBusy(false);
      setError('This account is suspended or deactivated.');
      return;
    }
    if (existingRole.data?.role === 'SUPER_ADMIN') {
      setBusy(false);
      setError('Public registration cannot use the Super Admin role.');
      return;
    }
    if (existingRole.data?.role && existingRole.data.role !== role) {
      setBusy(false);
      setError('This account already has an assigned role.');
      return;
    }

    const passwordMarkerKey = `pg_registration_password:${currentUser.id}`;
    const passwordWasConfigured = passwordConfigured || sessionStorage.getItem(passwordMarkerKey) === '1';
    if (!isGoogleRegistration && !passwordWasConfigured) {
      const passwordError = await auth.updatePassword(password);
      if (passwordError.message) {
        setBusy(false);
        setError(formatAuthError(passwordError));
        return;
      }
      setPasswordConfigured(true);
      sessionStorage.setItem(passwordMarkerKey, '1');
    }

    const registrationResult = await supabase.rpc('complete_registration', {
      p_requested_role: role,
      p_full_name: fullName.trim(),
      p_mobile_number: `+91${digits}`,
      p_gender: gender || null,
      p_preferred_language: language,
      p_city: role === 'OWNER' ? normalizedCity : null,
      p_referral_code: referralCode.trim() || null,
      p_terms_version: '1.0',
      p_privacy_version: '1.0',
    });
    const rpcError = registrationResult.error;
    setBusy(false);
    if (rpcError) {
      setError(rpcError.message || 'Account setup could not be completed. Please retry.');
      return;
    }
    const rpcData = Array.isArray(registrationResult.data)
      ? registrationResult.data[0]
      : registrationResult.data;
    const completedProfile = rpcData as
      | { id?: string; registration_status?: string; account_status?: string }
      | null;
    if (!completedProfile?.id
      || completedProfile.registration_status !== 'COMPLETED'
      || completedProfile.account_status !== 'ACTIVE') {
      setError('Account registration could not be confirmed. Please retry.');
      return;
    }
    if (currentUser) sessionStorage.removeItem(`pg_registration_password:${currentUser.id}`);
    sessionStorage.removeItem('pg_referral_code');
    clearWebsiteOAuthIntent();
    await auth.refreshProfile();
    // The provider refresh and the shared navigation effect confirm the final account.
  };

  const handleSendRecovery = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || resendSeconds > 0) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email))) {
      setError('Enter a valid email address.');
      return;
    }
    setBusy(true); setError('');
    const recoveryError = await auth.sendPasswordReset(email);
    setBusy(false);
    if (recoveryError.message) {
      setError(formatAuthError(recoveryError));
      return;
    }
    setOtpSent(true); setResendSeconds(60);
    setNotice(`A recovery code was sent to ${normalizeEmail(email)}.`);
  };

  const handleVerifyRecovery = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || otpVerified) return;
    if (!/^[0-9]{8}$/.test(otp)) { setError('Enter exactly 8 numeric digits.'); return; }
    setBusy(true); setError('');
    const verification = await auth.verifyOtp(email, otp, 'recovery');
    const verifyError = verification.message;
    const session = verification.session;
    setBusy(false);
    if (verifyError) { setError(formatAuthError(verification)); return; }
    if (!session) { setError('Recovery verification did not create a secure session.'); return; }
    setOtpVerified(true); setNotice('Code verified. Enter your new password.');
  };

  const handleResetPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (password.length < 12) { setError('Password must be at least 12 characters.'); return; }
    if (password !== confirmPassword) { setError('Passwords do not match.'); return; }
    setBusy(true); setError('');
    const updateError = await auth.updatePassword(password);
    setBusy(false);
    if (updateError.message) { setError(formatAuthError(updateError)); return; }
    const result = await auth.signOutWithResult();
    if (!result.localSessionRemoved) { setError(result.message || 'Password updated, but sign out could not be confirmed. Please retry.'); return; }
    setMode('login'); setOtpSent(false); setOtpVerified(false); setPassword(''); setConfirmPassword('');
    setNotice('Password updated. Sign in with your new password.');
  };

  const switchMode = async (nextMode: Mode) => {
    if (mode === 'forgot' && nextMode !== 'forgot') {
      setBusy(true);
      const result = await auth.signOutWithResult();
      setBusy(false);
      if (!result.localSessionRemoved) { setError(result.message || 'Could not confirm sign out. Please retry.'); return; }
    }
    setMode(nextMode);
    setError('');
    setNotice('');
    setOtp('');
    setOtpSent(false);
    setOtpVerified(false);
    setPassword('');
    setConfirmPassword('');
    setResendSeconds(0);
  };

  const authInitializing = auth.loading || (Boolean(auth.user) && auth.profileLoading);
  const rememberControl = <label className="flex items-start gap-3 rounded-xl bg-[#F0FDF4] p-3 text-sm text-[#14532D]">
    <input type="checkbox" checked={rememberProfile} disabled={busy} onChange={event => setRememberProfile(event.target.checked)} className="mt-1 h-4 w-4 accent-[#087F23]" />
    <span><span className="font-semibold">Remember my profile on this device</span><span className="mt-1 block text-xs">Select your profile next time for faster access on this device.</span></span>
  </label>;
  const completedAccount = auth.user && auth.profile?.registration_status === 'COMPLETED';
  const hasAssignedRole = Boolean(auth.user && (auth.role === 'PG_OWNER' || auth.role === 'TENANT'));
  const adminStepUpRequired = Boolean(
    completedAccount
    && auth.profile?.account_status === 'ACTIVE'
    && auth.role === 'SUPER_ADMIN'
    && auth.assuranceLevel !== 'aal2',
  );

  return (
    <div className="auth-public min-h-[100dvh] bg-white text-[#111827] flex flex-col">
      <header className="h-14 px-4 sm:px-6 flex items-center justify-between">
        {mode === 'login' ? <span /> : (
          <button type="button" aria-label="Go back" onClick={() => mode === 'forgot' ? switchMode('login') : navigate('/')} className="grid h-11 w-11 place-items-center rounded-full text-[#64748B] hover:bg-[#F3F4F6]">
            <ArrowLeft className="h-5 w-5" />
          </button>
        )}
        <ThemeSwitch compact />
      </header>

      <div className={`flex-1 flex justify-center px-6 py-3 sm:px-6 ${mode === 'register' ? 'items-start' : 'items-center'}`}>
        <main className="w-full max-w-md space-y-5">
          {auth.user && error && (auth.profileLoadError || auth.profile?.account_status !== 'ACTIVE') && <p role="alert" className="text-sm text-[#DC2626]">{error}</p>}
          {authInitializing ? (
            <div className="flex min-h-40 flex-col items-center justify-center gap-3 text-sm text-[#64748B]" role="status" aria-live="polite">
              <Loader2 className="h-6 w-6 animate-spin text-[#047857]" />
              <span>Checking your account…</span>
            </div>
          ) : auth.user && auth.profileLoadError && mode !== 'forgot' ? (
            <section className="space-y-4" role="alert">
              <div>
                <h1 className="text-xl font-bold">Account details unavailable</h1>
                <p className="mt-1 text-sm text-[#64748B] dark:text-[#9CA3AF]">We couldn’t verify your profile. This is not a new registration; retry loading your account details.</p>
              </div>
              <button type="button" disabled={auth.profileLoading} onClick={() => void auth.refreshProfile()} className="w-full min-h-12 rounded-xl bg-[#047857] text-white text-sm font-semibold disabled:opacity-60">
                {auth.profileLoading ? 'Retrying…' : 'Retry'}
              </button>
              <button type="button" disabled={busy} onClick={() => void handleUseDifferentAccount()} className="w-full text-sm font-semibold text-[#047857] disabled:opacity-60">
                Use a different account
              </button>
            </section>
          ) : mode !== 'forgot' && completedAccount && auth.profile?.account_status !== 'ACTIVE' ? (
            <section className="space-y-4" role="alert">
              <div>
                <h1 className="text-xl font-bold">Account access unavailable</h1>
                <p className="mt-1 text-sm text-[#64748B] dark:text-[#9CA3AF]">This account is suspended or deactivated. It cannot access a dashboard.</p>
              </div>
              <button type="button" disabled={busy} onClick={() => void handleUseDifferentAccount()} className="w-full min-h-12 rounded-xl border border-[#D1D5DB] dark:border-[#4B5563] text-sm font-semibold disabled:opacity-60">
                Use a different account
              </button>
            </section>
          ) : mode !== 'forgot' && completedAccount && !auth.role ? (
            <section className="space-y-4" role="alert">
              <h1 className="text-xl font-bold">Account role unavailable</h1>
              <p className="text-sm text-[#64748B] dark:text-[#9CA3AF]">Your profile is complete, but its database role could not be verified. Retry before continuing.</p>
              <button type="button" disabled={auth.profileLoading} onClick={() => void auth.refreshProfile()} className="w-full min-h-12 rounded-xl bg-[#047857] text-white text-sm font-semibold disabled:opacity-60">
                {auth.profileLoading ? 'Retrying…' : 'Retry'}
              </button>
            </section>
          ) : mode !== 'forgot' && completedAccount && adminStepUpRequired ? (
            adminMfaPanel
          ) : mode !== 'forgot' && completedAccount && normalLogin ? (
            <section className="space-y-4">
              <h1 className="text-xl font-bold">You are signed in</h1>
              <p>{auth.profile?.full_name}</p>
              {notice && <p role="status">{notice}</p>}
              {error && <p role="alert">{error}</p>}
              <button type="button" className="w-full min-h-12 rounded-xl bg-[#087F23] text-white" onClick={() => setNormalLogin(false)}>Continue to dashboard</button>
              <button type="button" disabled={busy} className="w-full min-h-12" onClick={() => void handleUseDifferentAccount()}>Use a different account</button>
              <button type="button" className="w-full min-h-12" onClick={() => navigate('/select-profile')}>Saved profiles</button>
            </section>
          ) : mode !== 'forgot' && completedAccount ? (
            <div className="flex min-h-40 flex-col items-center justify-center gap-3 text-sm text-[#64748B]" role="status" aria-live="polite">
              <Loader2 className="h-6 w-6 animate-spin text-[#047857]" />
              <span>Opening your dashboard…</span>
            </div>
          ) : (
            <>
          {mode === 'login' && (
            <form onSubmit={handleLogin} className="auth-enter space-y-4">
              <div className="mb-6 flex justify-center"><BrandWordmark /></div>
              <div className="text-center"><h1 className="text-[22px] font-bold leading-tight">Welcome back</h1><p className="mt-1.5 text-sm text-[#6B7280]">Sign in to your PG Finder account.</p></div>
              {typeof location.state?.selectedProfileName === 'string' && <p className="text-sm text-center">Sign in to continue as {location.state.selectedProfileName}.</p>}
              {rememberControl}
              {!auth.user && (
                <>
                  {googleAuthButton}
                  {authDivider}
                </>
              )}
              <label className="block text-sm font-medium">Email address<div className="relative mt-1.5"><Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6B7280]" /><input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="h-[52px] w-full rounded-xl border border-[#D1D5DB] bg-white pl-10 pr-3 text-[#111827] outline-none focus:border-[#087F23] focus:ring-2 focus:ring-[#087F23]/15" /></div></label>
              <label className="block text-sm font-medium">Password<div className="relative mt-1.5"><LockKeyhole className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6B7280]" /><input type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="h-[52px] w-full rounded-xl border border-[#D1D5DB] bg-white pl-10 pr-11 text-[#111827] outline-none focus:border-[#087F23] focus:ring-2 focus:ring-[#087F23]/15" /><button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((visible) => !visible)} className="absolute right-3 top-1/2 -translate-y-1/2 min-h-11 min-w-11 grid place-items-center text-[#6B7280]">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></div></label>
              <div className="flex justify-end"><button type="button" onClick={() => switchMode('forgot')} className="min-h-11 text-sm font-semibold text-[#087F23]">Forgot password?</button></div>
              {error && <p className="text-xs text-[#DC2626]">{error}</p>}
              {notice && <p className="text-xs text-[#047857]">{notice}</p>}
              <button type="submit" disabled={busy} className="w-full min-h-[52px] rounded-xl bg-[#087F23] text-white text-sm font-semibold shadow-sm active:scale-[0.99] disabled:bg-[#E0F0E5] disabled:text-[#6B7280] flex items-center justify-center gap-2">{busy && <Loader2 className="w-4 h-4 animate-spin" />}Sign in</button>
              <button type="button" onClick={() => switchMode('register')} className="w-full min-h-11 text-sm text-[#087F23] font-semibold">Create a new account</button>
              <button type="button" onClick={() => navigate('/select-profile', { state: location.state })} className="w-full min-h-11 text-sm text-[#64748B]">Saved profiles</button>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleCreateAccount} className="auth-enter auth-register space-y-3 pb-6">
              {rememberControl}
              <div className="mb-5 flex justify-center"><BrandWordmark /></div>
              <div className="text-center"><h1 className="text-[22px] font-bold">{auth.googleProviderAuthenticated ? 'Complete Your Profile' : auth.user ? 'Complete your registration' : 'Create your account'}</h1><p className="mt-1.5 text-sm text-[#6B7280]">{auth.googleProviderAuthenticated ? 'Add your details to finish setting up your PG Finder account.' : 'Register as an Owner or Tenant with email verification.'}</p></div>
              {auth.googleProviderAuthenticated ? (
                <div className="flex flex-col gap-3 rounded-lg border border-[#A7F3D0] dark:border-emerald-900 bg-[#ECFDF5] dark:bg-emerald-950/30 px-3 py-3 text-sm text-[#047857] dark:text-[#34D399]" role="status">
                  <div className="flex items-center gap-2">
                    <GoogleBrandIcon />
                    <span>
                      <strong>Google Connected</strong>
                      <span className="block text-xs">
                        {auth.googleIdentityVerified
                          ? `Verified identity · ${auth.user?.email}`
                          : 'This Google account email is not confirmed.'}
                      </span>
                    </span>
                    {auth.googleIdentityVerified && <ShieldCheck className="ml-auto h-5 w-5 shrink-0" aria-label="Verified identity" />}
                  </div>
                  <button type="button" disabled={busy} onClick={() => void handleUseDifferentAccount()} className="self-start text-xs font-semibold underline disabled:opacity-60">
                    Use a different account
                  </button>
                </div>
              ) : !auth.user ? (
                <>
                  {googleAuthButton}
                  {authDivider}
                </>
              ) : (
                <div className="flex items-center justify-between gap-3 rounded-lg bg-[#F7F9F8] dark:bg-[#1F2937] px-3 py-2 text-xs text-[#64748B] dark:text-[#9CA3AF]" role="status">
                  <span>Email verification is complete for {auth.user.email}.</span>
                  <button type="button" disabled={busy} onClick={() => void handleUseDifferentAccount()} className="shrink-0 font-semibold text-[#047857] underline disabled:opacity-60">
                    Use a different account
                  </button>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                {([{ value: 'TENANT', label: 'Tenant', icon: <UserRound size={18} /> }, { value: 'OWNER', label: 'PG Owner', icon: <Building2 size={18} /> }] as const).map(({ value, label, icon }) => (
                  <button key={value} type="button" disabled={busy || hasAssignedRole} aria-pressed={role === value} onClick={() => {
                    setRole(value);
                    setCityError('');
                    if (value === 'TENANT') setCity('');
                  }} className={`flex min-h-11 items-center justify-center gap-2 rounded-[10px] border text-sm font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-70 ${role === value ? 'border-[#087F23] bg-[#087F23] text-white' : 'border-[#D1D5DB] bg-white text-[#111827]'}`}>{icon}{label}</button>
                ))}
              </div>
              <label className="block text-sm font-medium">Full name *<div className="relative mt-1"><UserRound className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" /><input value={fullName} maxLength={100} onChange={(e) => setFullName(e.target.value)} required className="h-11 w-full rounded-[10px] border border-[#D1D5DB] pl-10 pr-3 outline-none focus:border-[#087F23] focus:ring-2 focus:ring-[#087F23]/15" /></div></label>
              <label className="block text-sm font-medium">Mobile number *<div className="mt-1 flex"><span className="grid h-11 place-items-center rounded-l-[10px] border border-r-0 border-[#D1D5DB] px-3 text-sm">+91</span><input inputMode="tel" autoComplete="tel-national" maxLength={10} value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))} required className="h-11 w-full rounded-r-[10px] border border-[#D1D5DB] px-3 outline-none focus:border-[#087F23] focus:ring-2 focus:ring-[#087F23]/15" /></div></label>
              {role === 'OWNER' && (
                <div>
                  <label className="block text-sm font-medium">
                    City *
                    <input
                      type="text"
                      autoComplete="address-level2"
                      value={city}
                      maxLength={100}
                      aria-required="true"
                      aria-invalid={Boolean(cityError)}
                      aria-describedby={cityError ? 'owner-city-error' : undefined}
                      onChange={(event) => {
                        setCity(event.target.value);
                        if (cityError) setCityError('');
                      }}
                      className="mt-1 h-11 w-full rounded-[10px] border border-[#D1D5DB] px-3 outline-none focus:border-[#087F23] focus:ring-2 focus:ring-[#087F23]/15"
                    />
                  </label>
                  {cityError && <p id="owner-city-error" role="alert" className="mt-1 text-xs text-[#DC2626]">{cityError}</p>}
                </div>
              )}
              <fieldset>
                <legend className="text-sm font-medium">Gender <span className="font-normal text-[#6B7280]">(optional)</span></legend>
                <div className="mt-1 grid max-w-sm grid-cols-2 gap-x-4 gap-y-1">
                  {([['MALE', 'Male'], ['FEMALE', 'Female'], ['', 'Prefer not to say']] as const).map(([value, label]) => (
                    <label key={value || 'unspecified'} className="flex min-h-11 items-center gap-2 text-sm text-[#374151]">
                      <input type="radio" name="gender" value={value} checked={gender === value} onChange={(e) => setGender(e.target.value)} className="h-4 w-4 accent-[#087F23]" />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              {!auth.googleProviderAuthenticated && (
                <label className="block text-sm font-medium">
                  Email address *
                  <div className="mt-1 flex gap-2">
                    <div className="relative min-w-0 flex-1">
                      <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" />
                      <input type="email" autoComplete="email" required value={email} onChange={(e) => {
                        setEmail(e.target.value);
                        setOtp('');
                        setOtpSent(false);
                        setOtpVerified(false);
                        setPassword('');
                        setConfirmPassword('');
                        setResendSeconds(0);
                        setError('');
                      }} className="h-11 w-full rounded-[10px] border border-[#D1D5DB] pl-10 pr-3 outline-none focus:border-[#087F23] focus:ring-2 focus:ring-[#087F23]/15" />
                    </div>
                    {otpVerified ? (
                      <div className="flex h-11 shrink-0 items-center gap-1 rounded-[10px] bg-[#087F23] px-3 text-sm font-semibold text-white"><Check className="h-4 w-4" />Verified</div>
                    ) : (
                      <button type="button" onClick={(event) => void handleSendOtp(event)} disabled={busy || resendSeconds > 0} className="h-11 shrink-0 rounded-[10px] bg-[#087F23] px-4 text-sm font-semibold text-white disabled:bg-[#E0F0E5] disabled:text-[#6B7280]">
                        {busy ? 'Sending…' : resendSeconds > 0 ? `${resendSeconds}s` : otpSent ? 'Resend' : 'Verify'}
                      </button>
                    )}
                  </div>
                </label>
              )}
              {!auth.googleProviderAuthenticated && !otpVerified ? (
                <>
                  {otpSent && (
                    <div className="auth-reveal space-y-2 rounded-[10px] border border-[#D1D5DB] p-2.5">
                      <p className="text-xs text-[#6B7280]">Enter the 8-digit code sent to {normalizeEmail(email)}.</p>
                      <label className="block text-sm font-medium">Verification code
                        <input type="text" inputMode="numeric" maxLength={8} autoComplete="one-time-code" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 8))} placeholder="12345678" className="mt-1 h-11 w-full rounded-[10px] border border-[#D1D5DB] px-3 text-center text-base tracking-[0.35em] outline-none focus:border-[#087F23]" />
                      </label>
                      <button type="button" onClick={(event) => void handleVerifyOtp(event)} disabled={busy} className="min-h-11 w-full rounded-[10px] bg-[#087F23] text-sm font-semibold text-white"><ShieldCheck className="mr-2 inline h-4 w-4" />Verify email</button>
                    </div>
                  )}
                </>
              ) : auth.googleProviderAuthenticated ? (
                <p className="text-xs text-[#047857] dark:text-[#34D399] bg-[#ECFDF5] dark:bg-emerald-950/30 rounded-lg px-3 py-2">
                  {auth.googleIdentityVerified
                    ? 'Your verified Google account is connected. No additional email code or password is needed.'
                    : 'Use a Google account with a confirmed email to complete registration.'}
                </p>
              ) : (
                <div className="auth-reveal space-y-2">
                  <label className="block text-sm font-medium">Password *<div className="relative mt-1"><LockKeyhole className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" /><input type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} required className="h-11 w-full rounded-[10px] border border-[#D1D5DB] pl-10 pr-11 outline-none focus:border-[#087F23]" /><button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((visible) => !visible)} className="absolute right-1 top-1/2 min-h-11 min-w-11 -translate-y-1/2 grid place-items-center text-[#6B7280]">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></div></label>
                  <label className="block text-sm font-medium">Confirm password *<div className="relative mt-1"><LockKeyhole className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" /><input type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={12} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required className="h-11 w-full rounded-[10px] border border-[#D1D5DB] pl-10 pr-3 outline-none focus:border-[#087F23]" /></div></label>
                  <p className="text-xs text-[#6B7280]">Use at least 12 characters.</p>
                </div>
              )}
              {(!auth.googleProviderAuthenticated && otpVerified || auth.googleProviderAuthenticated) && (
                <>
                  <label className="flex gap-2 text-xs">                  <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} />I accept the Terms of Service.</label>
                  <label className="flex gap-2 text-xs"><input type="checkbox" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} />I accept the Privacy Policy.</label>
                </>
              )}
              {(!auth.googleProviderAuthenticated && otpVerified || auth.googleProviderAuthenticated) && (
                <div className="space-y-2">
                  <label className="flex min-h-11 items-center gap-2 text-sm text-[#374151]">
                    <input
                      type="checkbox"
                      checked={hasReferralCode}
                      onChange={(event) => {
                        const enabled = event.target.checked;
                        setHasReferralCode(enabled);
                        if (!enabled) setReferralCode('');
                      }}
                      className="h-4 w-4 accent-[#087F23]"
                    />
                    I have a referral code
                  </label>
                  <div
                    className={`auth-referral-reveal ${hasReferralCode ? 'auth-referral-reveal-open' : ''}`}
                    aria-hidden={!hasReferralCode}
                  >
                    <label className="block text-sm font-medium">
                      Referral code (optional)
                      <div className="relative mt-1">
                        <Tag className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" />
                        <input
                          disabled={!hasReferralCode}
                          value={referralCode}
                          onChange={(event) => setReferralCode(normalizeReferralCode(event.target.value))}
                          className="h-11 w-full rounded-[10px] border border-[#D1D5DB] pl-10 pr-3 outline-none focus:border-[#087F23] focus:ring-2 focus:ring-[#087F23]/15"
                        />
                      </div>
                    </label>
                    {referralValidation === 'validating' && <p className="mt-1 text-xs text-slate-500">Validating referral code…</p>}
                    {referralValidation === 'valid' && <p className="mt-1 text-xs font-semibold text-emerald-700">Valid referral code{referralValidationName ? ` · referred by ${referralValidationName}` : ''}</p>}
                    {referralValidation === 'invalid' && <p className="mt-1 text-xs font-semibold text-red-600">This referral code is invalid. Correct it or remove it.</p>}
                  </div>
                </div>
              )}
              {error && <p className="text-xs text-[#DC2626]">{error}</p>}
              {notice && <p className="text-xs text-[#047857]">{notice}</p>}
              <button type="submit" disabled={busy || (auth.googleProviderAuthenticated && !auth.googleIdentityVerified)} className="w-full min-h-[52px] rounded-xl bg-[#087F23] text-white text-sm font-semibold disabled:bg-[#E0F0E5] disabled:text-[#6B7280]">{busy ? 'Completing registration…' : 'Complete Registration'}</button>
              {!auth.user && <p className="text-center text-sm text-[#64748B]">Already have an account? <button type="button" onClick={() => switchMode('login')} className="font-semibold text-[#047857]">Log in</button></p>}
            </form>
          )}

          {mode === 'login' && DEMO_ENABLED && <section className="mt-6 border-t border-slate-200 pt-5 text-center dark:border-slate-700">
            <h2 className="text-base font-semibold">Explore PGBuddy</h2>
            <p className="mt-1 text-sm text-slate-500">Experience PGBuddy without creating an account.</p>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <button type="button" onClick={() => openDemo('tenant')} className="min-h-11 rounded-xl border border-[#087F23] text-sm font-semibold text-[#087F23] dark:text-emerald-400"><UserRound className="mr-1 inline h-4 w-4" />Tenant Demo</button>
              <button type="button" onClick={() => openDemo('owner')} className="min-h-11 rounded-xl bg-[#087F23] text-sm font-semibold text-white"><Building2 className="mr-1 inline h-4 w-4" />PG Owner Demo</button>
            </div>
          </section>}
          {mode === 'forgot' && (
            <form onSubmit={!otpSent ? handleSendRecovery : !otpVerified ? handleVerifyRecovery : handleResetPassword} className="auth-enter space-y-4">
              <div className="mb-6 flex justify-center"><BrandWordmark /></div>
              <div className="text-center"><h1 className="text-[22px] font-bold">Reset password</h1><p className="mt-1.5 text-sm text-[#6B7280]">Use the 8-digit recovery code sent to your email.</p></div>
              {!otpSent && <label className="block text-sm font-medium">Email address<div className="relative mt-1.5"><Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" /><input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="h-[52px] w-full rounded-xl border border-[#D1D5DB] pl-10 pr-3 outline-none focus:border-[#087F23]" /></div></label>}
              {otpSent && !otpVerified && <label className="block text-sm font-medium">8-digit recovery code<input type="text" inputMode="numeric" maxLength={8} autoComplete="one-time-code" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 8))} className="mt-1.5 h-[52px] w-full rounded-xl border border-[#D1D5DB] px-3 text-center text-lg tracking-[0.35em] outline-none focus:border-[#087F23]" /></label>}
              {otpVerified && <div className="auth-reveal space-y-3"><label className="block text-sm font-medium">New password<div className="relative mt-1.5"><LockKeyhole className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" /><input type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} required className="h-[52px] w-full rounded-xl border border-[#D1D5DB] pl-10 pr-11 outline-none focus:border-[#087F23]" /><button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((visible) => !visible)} className="absolute right-1 top-1/2 min-h-11 min-w-11 -translate-y-1/2 grid place-items-center text-[#6B7280]">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></div></label><label className="block text-sm font-medium">Confirm password<input type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={12} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required className="mt-1.5 h-[52px] w-full rounded-xl border border-[#D1D5DB] px-3 outline-none focus:border-[#087F23]" /></label></div>}
              {error && <p className="text-xs text-[#DC2626]">{error}</p>}
              {notice && <p className="text-xs text-[#047857]">{notice}</p>}
              <button type="submit" disabled={busy} className="w-full min-h-[52px] rounded-xl bg-[#087F23] text-white text-sm font-semibold disabled:bg-[#E0F0E5] disabled:text-[#6B7280]">{busy ? 'Please wait…' : !otpSent ? 'Send recovery code' : !otpVerified ? 'Verify recovery code' : 'Update password'}</button>
              {otpSent && !otpVerified && <button type="button" disabled={busy || resendSeconds > 0} onClick={(event) => void handleSendRecovery(event)} className="w-full text-xs text-[#047857]">{resendSeconds > 0 ? `Resend in ${resendSeconds}s` : 'Resend recovery code'}</button>}
              <button type="button" onClick={() => switchMode('login')} className="w-full text-sm text-[#64748B]">Back to sign in</button>
            </form>
          )}
            </>
          )}
        </main>
      </div>
    </div>
  );
};
