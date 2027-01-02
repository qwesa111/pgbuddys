import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, FC, FormEvent, ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BedDouble,
  Bell,
  Building2,
  ChevronRight,
  CreditCard,
  DoorOpen,
  Gift,
  Headphones,
  Languages,
  LockKeyhole,
  LogOut,
  Palette,
  Pencil,
  ShieldCheck,
  Star,
  UserRound,
  Users,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { AnimatedCounter, Skeleton, SplitBlurText } from '../../components/ui/AnimationAndSkeleton';
import { ModalSheet, StatusText, ThemeSwitch } from '../../components/ui/Primitives';
import { usePGFinder } from '../../context/PGFinderContext';
import { LocationPrivacyControls } from '../../features/location/LocationPrivacyControls';
import { useOwnerProfileSummary } from './useOwnerProfileSummary';
import type { UserAccount, SupportTicket } from '../../types/pgfinder';
import { formatINR } from '../../utils/formatters';
import { HomeEntranceContext, HomeSection, HomeText } from '../tenant/tenantHomeMotion';
import '../tenant/tenantHome.css';
import './ownerProfile.css';
import { OwnerNotificationSettings } from './OwnerProfileSettings';
import { supabase } from '../../lib/supabase';
import { TenantPhotoCompressorModal } from '../../features/onboarding/TenantPhotoCompressorModal';
import {
  ensureOwnerIdentityRevision,
  getOwnerIdentity,
  readOwnerIdentityMedia,
  reuseOwnerIdentityMedia,
  submitOwnerIdentity,
  uploadOwnerIdentityMedia,
  type OwnerIdentityState,
} from '../../features/onboarding/ownerIdentityApi';
import { OwnerIdentityAvatar } from '../../features/onboarding/OwnerIdentityAvatar';

type ProfilePanel = 'personal' | 'subscription' | 'theme' | 'language' | 'notifications' | 'password' | 'privacy' | 'referrals' | 'support' | null;
type ProfileLanguage = NonNullable<UserAccount['languagePreference']>;

const LIVE_LANGUAGES: ProfileLanguage[] = ['English', 'Hindi', 'Telugu'];
const DEMO_LANGUAGES: ProfileLanguage[] = [...LIVE_LANGUAGES, 'Kannada', 'Tamil'];
const TICKET_CATEGORIES: SupportTicket['category'][] = [
  'Property Verification',
  'Location Verification',
  'Document Verification',
  'Subscription',
  'Payment',
  'Listing',
  'Featured PG',
  'Technical Issue',
  'Other',
];

const errorMessage = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback;

export const OwnerProfilePage: FC = () => {
  const auth = useAuth();
  const {
    currentUser,
    supportTickets,
    ownerSubscriptions,
    createSupportTicket,
    updateCurrentUserProfile,
    logout,
  } = usePGFinder();
  const navigate = useNavigate();
  const isAuthenticated = Boolean(auth.user);
  const summary = useOwnerProfileSummary(auth.user?.id);
  const [entranceStarted] = useState(() => performance.now());

  const [panel, setPanel] = useState<ProfilePanel>(null);
  const [banner, setBanner] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);
  const [panelError, setPanelError] = useState('');
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [alternateMobile, setAlternateMobile] = useState('');
  const [city, setCity] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [businessAddress, setBusinessAddress] = useState('');
  const [languageBusy, setLanguageBusy] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [ticketCategory, setTicketCategory] = useState<SupportTicket['category']>('Property Verification');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketDescription, setTicketDescription] = useState('');
  const [identity, setIdentity] = useState<OwnerIdentityState>({
    verification: null,
    effectiveApprovedVerification: null,
    effectiveApprovedMedia: [],
    media: [],
  });
  const [identityBusy, setIdentityBusy] = useState(false);
  const [identityCompressorOpen, setIdentityCompressorOpen] = useState(false);
  const [identityCompressorPurpose, setIdentityCompressorPurpose] = useState<'photo' | 'document'>('photo');
  const [identityCompressorMode, setIdentityCompressorMode] = useState<'upload' | 'camera'>('upload');
  const [identityReplacementId, setIdentityReplacementId] = useState<string | null>(null);
  const [replacePhotoOpen, setReplacePhotoOpen] = useState(false);
  const [identityDocumentType, setIdentityDocumentType] = useState('OTHER');
  const [identityDocumentDescription, setIdentityDocumentDescription] = useState('Government ID');
  const identityPdfInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isAuthenticated) return;
    void getOwnerIdentity().then((next) => {
      setIdentity(next);
      window.dispatchEvent(new CustomEvent('owner-identity-updated'));
    }).catch(() => undefined);
  }, [isAuthenticated]);

  const ownerName = isAuthenticated
    ? auth.profile?.full_name?.trim() || ''
    : currentUser?.name?.trim() || '';
  const ownerEmail = isAuthenticated ? auth.user?.email || '' : currentUser?.email || '';
  const initials = ownerName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
  const ownerTickets = useMemo(
    () => (isAuthenticated || !currentUser ? [] : supportTickets.filter((ticket) => ticket.userId === currentUser.id)),
    [currentUser, isAuthenticated, supportTickets],
  );
  const ownerSubscription = useMemo(
    () => (isAuthenticated || !currentUser
      ? undefined
      : ownerSubscriptions
        .filter((subscription) => subscription.ownerId === currentUser.id)
        .sort((a, b) => b.endDate.localeCompare(a.endDate))[0]),
    [currentUser, isAuthenticated, ownerSubscriptions],
  );
  const profileLoading = auth.loading || auth.profileLoading;

  const effectiveIdentityStatus = identity.effectiveApprovedVerification?.status ?? 'INCOMPLETE';
  const identityStatus = identity.verification?.status ?? effectiveIdentityStatus;
  const verifiedPhotoCount = identity.media.filter((item) => item.category === 'PHOTO'
    && item.upload_status === 'VERIFIED'
    && item.removed_at == null).length;
  const verifiedDocumentCount = identity.media.filter((item) => item.category === 'DOCUMENT'
    && item.upload_status === 'VERIFIED'
    && item.removed_at == null).length;
  const effectivePhotoCount = identity.effectiveApprovedMedia.filter((item) => item.category === 'PHOTO' && item.upload_status === 'VERIFIED').length;
  const effectiveDocumentCount = identity.effectiveApprovedMedia.filter((item) => item.category === 'DOCUMENT' && item.upload_status === 'VERIFIED').length;
  const displayPhotoCount = effectiveIdentityStatus === 'APPROVED' ? effectivePhotoCount : verifiedPhotoCount;
  const displayDocumentCount = effectiveIdentityStatus === 'APPROVED' ? effectiveDocumentCount : verifiedDocumentCount;
  const personalComplete = Boolean(auth.profile?.full_name?.trim() && auth.profile.mobile_number?.trim());
  const identityCompletion = (personalComplete ? 33 : 0)
    + (displayPhotoCount ? 34 : 0)
    + (displayDocumentCount ? 33 : 0);
  const completedStepCount = Number(personalComplete) + Number(Boolean(displayPhotoCount)) + Number(Boolean(displayDocumentCount));
  const identityPhoto = identity.effectiveApprovedMedia.find((item) => item.category === 'PHOTO'
    && item.upload_status === 'VERIFIED'
    && item.removed_at == null)
    ?? identity.media.find((item) => item.category === 'PHOTO'
      && item.upload_status === 'VERIFIED'
      && item.removed_at == null);
  const incompleteIdentityPhoto = identity.media.find((item) => item.category === 'PHOTO'
    && item.upload_status !== 'VERIFIED' && item.upload_status !== 'REMOVED' && item.removed_at === null);
  const identityDocuments = identity.media.filter((item) => item.category === 'DOCUMENT'
    && item.upload_status === 'VERIFIED'
    && item.removed_at == null);
  const [identityPhotoUrl, setIdentityPhotoUrl] = useState('');
  const [identityDocumentUrls, setIdentityDocumentUrls] = useState<Record<string, string>>({});
  const [identityMediaRefreshKey, setIdentityMediaRefreshKey] = useState(0);

  useEffect(() => {
    if (!identityPhoto?.id) {
      setIdentityPhotoUrl('');
      return;
    }
    let active = true;
    void readOwnerIdentityMedia(identityPhoto.id).then((result) => {
      if (active) setIdentityPhotoUrl(result.url);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [identityPhoto?.id, identityMediaRefreshKey]);

  useEffect(() => {
    let active = true;
    const pending = identityDocuments.filter((item) => !identityDocumentUrls[item.id]);
    if (!pending.length) return;
    void Promise.all(pending.map(async (item) => {
      try {
        const result = await readOwnerIdentityMedia(item.id);
        return [item.id, result.url] as const;
      } catch {
        return [item.id, ''] as const;
      }
    })).then((entries) => {
      if (!active) return;
      setIdentityDocumentUrls((current) => ({ ...current, ...Object.fromEntries(entries.filter(([, url]) => url)) }));
    });
    return () => { active = false; };
  }, [identityDocuments, identityMediaRefreshKey]);

  const submitIdentity = async () => {
    setIdentityBusy(true);
    setBanner('');
    try {
      const verification = await submitOwnerIdentity();
      setIdentity((current) => ({ ...current, verification }));
      setBanner('Your verification request has been submitted successfully. Our team will review your documents.');
    } catch (error) {
      setPanelError(error instanceof Error ? error.message : 'Verification could not be submitted.');
    } finally {
      setIdentityBusy(false);
    }
  };

  const openIdentityCompressor = (purpose: 'photo' | 'document', mode: 'upload' | 'camera') => {
    setIdentityCompressorPurpose(purpose);
    setIdentityCompressorMode(mode);
    setIdentityReplacementId(purpose === 'photo'
      ? identityPhoto?.id ?? identity.effectiveApprovedMedia.find((item) => item.category === 'PHOTO')?.id ?? null
      : null);
    setReplacePhotoOpen(false);
    setIdentityCompressorOpen(true);
  };

  const openReplacePhoto = () => setReplacePhotoOpen(true);

  const receiveIdentityPhoto = async (file: File, source: 'CAMERA' | 'UPLOAD') => {
    setIdentityCompressorOpen(false);
    setIdentityBusy(true);
    setPanelError('');
    try {
      const verificationId = await ensureOwnerIdentityRevision();
      await uploadOwnerIdentityMedia({
        verificationId,
        category: identityCompressorPurpose === 'photo' ? 'PHOTO' : 'DOCUMENT',
        documentType: identityCompressorPurpose === 'document' ? identityDocumentType : undefined,
        documentDescription: identityCompressorPurpose === 'document' && identityDocumentType === 'OTHER'
          ? identityDocumentDescription.trim()
          : undefined,
        captureSource: source,
        file,
        replacesMediaId: identityReplacementId ?? undefined,
      });
      const refreshed = await getOwnerIdentity();
      setIdentity(refreshed);
      window.dispatchEvent(new CustomEvent('owner-identity-updated'));
      setIdentityPhotoUrl('');
      setIdentityDocumentUrls({});
      setIdentityMediaRefreshKey((value) => value + 1);
    } catch (error) {
      if (error instanceof Error && error.message.includes('An owner photograph already exists')) {
        setIdentity(await getOwnerIdentity());
        window.dispatchEvent(new CustomEvent('owner-identity-updated'));
      }
      setPanelError(error instanceof Error ? error.message : 'Identity photograph could not be uploaded.');
    } finally {
      setIdentityBusy(false);
    }
  };

  const receiveIdentityPdf = async (file: File) => {
    setIdentityBusy(true);
    setPanelError('');
    try {
      const verificationId = await ensureOwnerIdentityRevision();
      await uploadOwnerIdentityMedia({
        verificationId,
        category: 'DOCUMENT',
        documentType: identityDocumentType,
        documentDescription: identityDocumentType === 'OTHER' ? identityDocumentDescription.trim() : undefined,
        captureSource: 'UPLOAD',
        file,
        replacesMediaId: identityReplacementId ?? undefined,
      });
      setIdentity(await getOwnerIdentity());
      setIdentityDocumentUrls({});
      setIdentityMediaRefreshKey((value) => value + 1);
    } catch (error) {
      setPanelError(error instanceof Error ? error.message : 'Government ID PDF could not be uploaded.');
    } finally {
      setIdentityBusy(false);
    }
  };

  const removeIdentityMedia = async (mediaId: string) => {
    setIdentityBusy(true);
    try {
      const { error } = await supabase.rpc('owner_identity_media_remove_v1', { p_media_id: mediaId });
      if (error) throw error;
      const session = (await supabase.auth.getSession()).data.session;
      await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/owner-identity-media`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session?.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'remove', mediaId }),
      });
      setIdentity(await getOwnerIdentity());
      setIdentityMediaRefreshKey((value) => value + 1);
    } catch (error) {
      setPanelError(error instanceof Error ? error.message : 'Identity media could not be removed.');
    } finally {
      setIdentityBusy(false);
    }
  };

  const secureViewIdentityMedia = async (mediaId: string) => {
    const result = await readOwnerIdentityMedia(mediaId);
    window.open(result.url, '_blank', 'noopener,noreferrer');
  };

  const reuseIdentityMedia = async (mediaId: string) => {
    setIdentityBusy(true);
    setPanelError('');
    try {
      await reuseOwnerIdentityMedia(mediaId);
      setIdentity(await getOwnerIdentity());
    } catch (error) {
      setPanelError(error instanceof Error ? error.message : 'Identity media could not be reused.');
    } finally {
      setIdentityBusy(false);
    }
  };

  const openPanel = (nextPanel: ProfilePanel) => {
    setPanelError('');
    setBanner('');
    setPanel(nextPanel);
  };

  const openProfileEditor = () => {
    setName(ownerName);
    setEmail(ownerEmail);
    setMobile(auth.profile?.mobile_number || (!isAuthenticated ? currentUser?.mobile : '') || '');
    setAlternateMobile(!isAuthenticated ? currentUser?.alternateMobile || '' : '');
    setCity(auth.profile?.city || (!isAuthenticated ? currentUser?.city : '') || '');
    setBusinessName(!isAuthenticated ? currentUser?.businessName || '' : '');
    setBusinessAddress(!isAuthenticated ? currentUser?.businessAddress || '' : '');
    openPanel('personal');
  };

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPanelError('');
    const mobileDigits = mobile.replace(/\D/g, '');
    const alternateDigits = alternateMobile.replace(/\D/g, '');
    if (mobileDigits && !/^[6-9]\d{9}$/.test(mobileDigits)) {
      setPanelError('Enter a valid Indian mobile number starting with 6, 7, 8 or 9.');
      return;
    }
    if (!isAuthenticated && alternateDigits && !/^[6-9]\d{9}$/.test(alternateDigits)) {
      setPanelError('Enter a valid Indian alternate mobile number.');
      return;
    }

    setBusy(true);
    try {
      const patch: Partial<UserAccount> = {
        name: name.trim(),
        mobile: mobile.trim() || auth.profile?.mobile_number || (!isAuthenticated ? currentUser?.mobile : '') || '',
        city: city.trim(),
      };
      if (!isAuthenticated) {
        patch.email = email.trim();
        patch.alternateMobile = alternateMobile.trim();
        patch.businessName = businessName.trim();
        patch.businessAddress = businessAddress.trim();
      }
      await updateCurrentUserProfile(patch);
      if (isAuthenticated && email.trim().toLowerCase() !== ownerEmail.trim().toLowerCase()) {
        const result = await auth.updateEmail(email.trim());
        if (result.message) {
          setPanelError(`Profile details were saved, but the email change failed: ${result.message}`);
          return;
        }
        setBanner('Profile saved. Confirm the email change using the verification message.');
      } else {
        setBanner(isAuthenticated
          ? 'Profile details updated.'
          : 'Local demo profile updated; changes are not synced to an account.');
      }
      setPanel(null);
    } catch (error) {
      setPanelError(errorMessage(error, 'Profile details could not be saved.'));
    } finally {
      setBusy(false);
    }
  };

  const saveLanguage = async (language: ProfileLanguage) => {
    setPanelError('');
    setLanguageBusy(true);
    try {
      await updateCurrentUserProfile({ languagePreference: language });
      setBanner(isAuthenticated
        ? `Language preference updated to ${language}.`
        : `Local demo language preference updated to ${language}.`);
    } catch (error) {
      setPanelError(errorMessage(error, 'Language preference could not be saved.'));
    } finally {
      setLanguageBusy(false);
    }
  };

  const updatePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPanelError('');
    if (newPassword.length < 12) {
      setPanelError('Use at least 12 characters for your new password.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPanelError('The new password and confirmation do not match.');
      return;
    }
    setBusy(true);
    try {
      const result = await auth.updatePassword(newPassword);
      if (result.message) {
        setPanelError(result.message);
        return;
      }
      setNewPassword('');
      setConfirmPassword('');
      setBanner('Your password was updated.');
      setPanel(null);
    } catch (error) {
      setPanelError(errorMessage(error, 'Password could not be updated.'));
    } finally {
      setBusy(false);
    }
  };

  const submitDemoTicket = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPanelError('');
    if (!currentUser) {
      setPanelError('A local demo owner account is not available.');
      return;
    }
    try {
      createSupportTicket({
        userId: currentUser.id,
        userName: currentUser.name,
        userRole: 'PG_OWNER',
        userMobile: currentUser.mobile,
        userEmail: currentUser.email,
        category: ticketCategory,
        subject: ticketSubject.trim(),
        description: ticketDescription.trim() || undefined,
        priority: 'Medium',
      });
      setTicketSubject('');
      setTicketDescription('');
      setBanner('Demo support ticket added locally; it was not sent to a support service.');
    } catch (error) {
      setPanelError(errorMessage(error, 'Support ticket could not be created.'));
    }
  };

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    setBanner('');
    try {
      if (auth.user) {
        const result = await auth.signOutWithResult();
        if (!result.localSessionRemoved) { setBanner(result.message || 'Could not confirm sign out. Please retry.'); return; }
        navigate('/auth', { replace: true, state: { normalLogin: true, logoutNotice: result.message } });
        return;
      }
      await logout();
      navigate('/auth');
    } catch (error) {
      setBanner(errorMessage(error, 'Could not sign out. Please try again.'));
    } finally {
      setLoggingOut(false);
    }
  };

  const panelTitle: Record<Exclude<ProfilePanel, null>, string> = {
    personal: 'Personal & Business Information',
    subscription: 'Subscription Plan',
    theme: 'Theme Appearance',
    language: 'App Language Preference',
    notifications: 'Notification Preferences',
    password: 'Change Account Password',
    privacy: 'Privacy & Location',
    referrals: 'Refer & Earn',
    support: 'Help & Support',
  };

  const stats: {
    key: 'properties' | 'rooms' | 'beds' | 'activeStays';
    label: string;
    errorCopy: string;
    value: number | null;
    icon: ReactNode;
    to: string;
  }[] = [
    { key: 'properties', label: 'Properties', errorCopy: 'Unable to load property count.', value: summary.totals.properties, icon: <Building2 aria-hidden="true" />, to: '/owner/properties' },
    { key: 'rooms', label: 'Rooms', errorCopy: 'Unable to load room count.', value: summary.totals.rooms, icon: <DoorOpen aria-hidden="true" />, to: '/owner/floors-beds' },
    { key: 'beds', label: 'Beds', errorCopy: 'Unable to load bed count.', value: summary.totals.beds, icon: <BedDouble aria-hidden="true" />, to: '/owner/floors-beds' },
    { key: 'activeStays', label: 'Active Stays', errorCopy: 'Unable to load active stay count.', value: summary.totals.activeStays, icon: <Users aria-hidden="true" />, to: '/owner/tenants' },
  ];

  const settingCards: { title: string; subtitle: string; panel: Exclude<ProfilePanel, null>; icon: ReactNode; tone: string }[] = [
    { title: 'Personal Info', subtitle: 'Name and contact details', panel: 'personal', icon: <UserRound />, tone: 'green' },
    { title: 'Subscription', subtitle: 'Plan and billing', panel: 'subscription', icon: <CreditCard />, tone: 'violet' },
    { title: 'Theme', subtitle: 'Light or dark mode', panel: 'theme', icon: <Palette />, tone: 'amber' },
    { title: 'Language', subtitle: 'App display language', panel: 'language', icon: <Languages />, tone: 'blue' },
    { title: 'Notifications', subtitle: 'Saved alert preferences', panel: 'notifications', icon: <Bell />, tone: 'rose' },
    { title: 'Security', subtitle: 'Account password', panel: 'password', icon: <LockKeyhole />, tone: 'slate' },
  ];

  return (
    <HomeEntranceContext.Provider value={entranceStarted}>
      <div className="owner-profile-page">
        {banner && (
          <div className="op-banner" role="status">
            <span>{banner}</span>
            <button type="button" onClick={() => setBanner('')} aria-label="Dismiss message">×</button>
          </div>
        )}

        <HomeSection className="op-identity-section" delay={60}>
          <div className="op-identity-card">
            <button type="button" className="op-avatar" aria-label="Open identity verification"
              onClick={() => document.getElementById('owner-identity-verification')?.scrollIntoView({ behavior: 'smooth' })}>
              <OwnerIdentityAvatar
                name={ownerName}
                size={58}
                mediaId={identity.effectiveApprovedMedia.find((item) => item.category === 'PHOTO')?.id ?? null}
                verified={effectiveIdentityStatus === 'APPROVED'}
              />
            </button>
            <div className="op-identity-copy">
              {profileLoading ? (
                <>
                  <Skeleton className="h-5 w-32 max-w-full" />
                  <Skeleton className="mt-2 h-3 w-24 max-w-full" />
                </>
              ) : (
                <>
                  <SplitBlurText as="h2" text={ownerName || 'PG Owner'} className="op-owner-name" />
                  <p className="op-owner-business">
                    {isAuthenticated
                      ? 'PG Owner · Business details unavailable'
                      : `${currentUser?.businessName || 'Local demo account'} · PG Owner (demo)`}
                  </p>
                  <span className={effectiveIdentityStatus === 'APPROVED' ? 'op-verification-owner' : 'op-verification-unavailable'}>
                    {effectiveIdentityStatus === 'APPROVED' ? 'Verified Owner' : 'Identity verification pending'}
                  </span>
                </>
              )}
              <Link to="/owner/reviews" className="op-rating-link" aria-label="View owner reviews">
                {summary.loading || auth.loading ? (
                  <Skeleton className="h-3 w-28" />
                ) : summary.totals.reviews === null ? (
                  <span className="op-rating-unavailable">Rating and review count unavailable</span>
                ) : summary.totals.reviews === 0 ? (
                  <span className="op-rating-unavailable">Not rated yet · 0 reviews</span>
                ) : summary.totals.errors.rating ? (
                  <>
                    <span className="op-rating-unavailable">Rating unavailable</span>
                    <span>({summary.totals.reviews} reviews)</span>
                  </>
                ) : (
                  <>
                    <span className="op-rating-stars" aria-hidden="true"><Star fill="currentColor" /></span>
                    <strong>{summary.totals.rating?.toFixed(1) ?? '—'}</strong>
                    <span>({summary.totals.reviews} reviews)</span>
                  </>
                )}
              </Link>
              {!summary.loading && !auth.loading && (summary.totals.errors.rating || summary.totals.errors.reviews) && (
                <button
                  type="button"
                  className="op-rating-retry"
                  onClick={summary.refresh}
                  aria-label="Unable to load overall PG rating or review count. Retry."
                >
                  Retry
                </button>
              )}
            </div>
            <button type="button" className="op-edit-button" onClick={openProfileEditor}>
              <Pencil aria-hidden="true" />
              <span>Edit</span>
            </button>
          </div>
          {auth.profileLoadError && (
            <div className="op-inline-error" role="alert">
              {auth.profileLoadError}
              <button type="button" onClick={() => void auth.refreshProfile()}>Retry</button>
            </div>
          )}
        </HomeSection>

        <HomeSection className="op-stats-section" delay={130}>
          <div className="op-stats-card" aria-label="Account-wide owner statistics">
            {stats.map((stat, index) => {
              const loading = summary.loading || auth.loading;
              const failed = !loading && Boolean(summary.totals.errors[stat.key]);
              const statValue = loading
                ? <Skeleton className="h-5 w-9" />
                : stat.value === null ? '—' : <AnimatedCounter value={stat.value} />;
              const statContent = (
                <>
                  <span className="op-stat-icon">{stat.icon}</span>
                  <span className="op-stat-value">{statValue}</span>
                </>
              );
              const statStatus = failed ? (
                <span className="op-stat-failure" role="status">
                  <span>{stat.errorCopy}</span>
                  <button type="button" onClick={summary.refresh} aria-label={`${stat.errorCopy} Retry`}>Retry</button>
                </span>
              ) : (
                <span className="op-stat-label"><HomeText>{stat.label}</HomeText></span>
              );
              return failed ? (
                <div key={stat.key} className="op-stat" role="group" aria-label={`${stat.label} unavailable`}>
                  {statContent}
                  {statStatus}
                </div>
              ) : (
                <Link key={stat.key} to={stat.to} className="op-stat" style={{ '--stat-index': index } as CSSProperties}>
                  {statContent}
                  {statStatus}
                </Link>
              );
            })}
          </div>
        </HomeSection>

        <HomeSection className="op-referral-section" delay={190}>
          <button type="button" className="op-referral-card" onClick={() => openPanel('referrals')}>
            <span className="op-referral-icon"><Gift aria-hidden="true" /></span>
            <span className="op-referral-copy">
              <strong><HomeText>Refer &amp; Earn</HomeText></strong>
              <span><HomeText>Invite PG owners and explore referral rewards</HomeText></span>
            </span>
            <span className="op-referral-action">Refer Now <ChevronRight aria-hidden="true" /></span>
          </button>
        </HomeSection>

        <HomeSection className="op-settings-section" delay={250}>
          <div className="op-section-heading"><HomeText>Account Settings</HomeText></div>
          <div className="op-settings-grid">
            {settingCards.map((card, index) => (
              <button
                type="button"
                key={card.panel}
                className={`op-setting-card op-tone-${card.tone}`}
                style={{ '--card-index': index, '--slide-x': index % 2 === 0 ? '-10px' : '10px' } as CSSProperties}
                onClick={() => card.panel === 'personal' ? openProfileEditor() : openPanel(card.panel)}
              >
                <span className="op-setting-icon">{card.icon}</span>
                <span className="op-setting-copy">
                  <strong><HomeText>{card.title}</HomeText></strong>
                  <span><HomeText>{card.subtitle}</HomeText></span>
                </span>
                <ChevronRight className="op-setting-chevron" aria-hidden="true" />
              </button>
            ))}
          </div>
        </HomeSection>

        {isAuthenticated && (
          <HomeSection className="op-settings-section" delay={280}>
            <div id="owner-identity-verification" />
            <div className="op-section-heading"><HomeText>Identity Verification</HomeText></div>
            <div className="op-identity-verification">
              <div className={`op-verification-summary ${effectiveIdentityStatus === 'APPROVED' ? 'is-approved' : ''}`}>
                <div>
                  <p className="op-verification-title">{identityStatus === 'APPROVED' ? 'Verified' : identityStatus === 'PENDING' ? 'Under Review' : identityStatus === 'CORRECTION_REQUIRED' ? 'Correction Required' : identityStatus === 'REJECTED' ? 'Rejected' : 'Complete Your Profile'}</p>
                  {effectiveIdentityStatus !== 'APPROVED' && <p className="op-verification-copy">{completedStepCount} of 3 steps completed</p>}
                </div>
                {effectiveIdentityStatus !== 'APPROVED' && (
                  <div className="op-verification-ring" style={{ '--identity-progress': `${identityCompletion * 3.6}deg` } as CSSProperties}>
                    <span>{identityCompletion}%</span>
                  </div>
                )}
              </div>
              {identity.verification?.review_reason && <p role="alert" className="mt-3 text-xs text-amber-700 dark:text-amber-300">{identity.verification.review_reason}</p>}
              <div className="op-verification-steps">
                <article className={`op-verification-step ${personalComplete ? 'is-complete' : ''}`}>
                  <div className="op-verification-step-indicator">{personalComplete ? <ShieldCheck size={18} /> : <span />}</div>
                  <div className="op-verification-step-copy"><strong>Personal Details</strong><span>{ownerName || 'Name unavailable'} · {ownerEmail || 'Email unavailable'} · {auth.profile?.mobile_number || 'Mobile unavailable'}</span></div>
                  <span className="op-verification-step-status">{personalComplete ? 'Completed' : 'Incomplete'}</span>
                </article>

                <article className={`op-verification-step ${displayPhotoCount ? 'is-complete' : ''}`}>
                  <div className="op-verification-step-indicator">{displayPhotoCount ? <ShieldCheck size={18} /> : <span />}</div>
                  <div className="op-verification-step-copy"><strong>Owner Photograph</strong><span>Use a clear front-facing photograph of you.</span>
                    {identityPhotoUrl && <img src={identityPhotoUrl} alt="Confirmed owner photograph" className="op-verification-thumbnail" />}
                  </div>
                  <span className="op-verification-step-status">{identityBusy ? 'Uploading' : displayPhotoCount ? 'Completed' : incompleteIdentityPhoto ? incompleteIdentityPhoto.upload_status : 'Incomplete'}</span>
                  <div className="op-verification-actions">
                    {displayPhotoCount ? (
                      <>
                        <button type="button" onClick={openReplacePhoto} disabled={identityBusy}>Replace Photo</button>
                        {identityPhoto && <button type="button" onClick={() => void secureViewIdentityMedia(identityPhoto.id)}>Secure View</button>}
                      </>
                    ) : (
                      <>
                        <button type="button" disabled={identityBusy} onClick={() => openIdentityCompressor('photo', 'camera')}>Live Camera</button>
                        <button type="button" disabled={identityBusy} onClick={() => openIdentityCompressor('photo', 'upload')}>Upload Photo</button>
                      </>
                    )}
                    {!displayPhotoCount && incompleteIdentityPhoto && (
                      <button type="button" disabled={identityBusy} onClick={() => openIdentityCompressor('photo', 'upload')}>
                        {incompleteIdentityPhoto.upload_status === 'FINALIZING' ? 'Retry Confirmation' : 'Retry Upload'}
                      </button>
                    )}
                  </div>
                </article>

                <article className={`op-verification-step ${displayDocumentCount ? 'is-complete' : ''}`}>
                  <div className="op-verification-step-indicator">{displayDocumentCount ? <ShieldCheck size={18} /> : <span />}</div>
                  <div className="op-verification-step-copy"><strong>Government ID</strong><span>Upload a readable government identity document.</span>
                    {identityDocuments.map((item) => (
                      <div key={item.id} className="op-verification-document">
                        <span>{item.document_type || 'Government ID'} · {item.filename}</span>
                        {identityDocumentUrls[item.id] && <img src={identityDocumentUrls[item.id]} alt={item.filename} className="op-verification-document-preview" />}
                      </div>
                    ))}
                  </div>
                  <span className="op-verification-step-status">{identityBusy ? 'Uploading' : displayDocumentCount ? 'Completed' : 'Incomplete'}</span>
                  <div className="op-verification-actions">
                    <button type="button" disabled={identityBusy} onClick={() => openIdentityCompressor('document', 'camera')}>Live Camera</button>
                    <button type="button" disabled={identityBusy} onClick={() => openIdentityCompressor('document', 'upload')}>Upload Image</button>
                    <button type="button" disabled={identityBusy} onClick={() => identityPdfInput.current?.click()}>Upload PDF</button>
                  </div>
                </article>
              </div>
              <div className="mt-4">
                {identityCompressorPurpose === 'document' && (
                  <div className="w-full grid gap-2 sm:grid-cols-2">
                    <label className="text-xs font-semibold">Government ID type
                      <select value={identityDocumentType} onChange={(event) => setIdentityDocumentType(event.target.value)}
                        className="mt-1 h-10 w-full rounded-xl border px-3">
                        <option value="AADHAAR">Aadhaar</option>
                        <option value="PAN">PAN Card</option>
                        <option value="DRIVING_LICENCE">Driving Licence</option>
                        <option value="VOTER_ID">Voter ID</option>
                        <option value="PASSPORT">Passport</option>
                        <option value="OTHER">Other Government ID</option>
                      </select>
                    </label>
                    {identityDocumentType === 'OTHER' && (
                      <label className="text-xs font-semibold">Document description
                        <input value={identityDocumentDescription} onChange={(event) => setIdentityDocumentDescription(event.target.value)}
                          className="mt-1 h-10 w-full rounded-xl border px-3" />
                      </label>
                    )}
                  </div>
                )}
                <input ref={identityPdfInput} type="file" accept="application/pdf" hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) void receiveIdentityPdf(file);
                  }} />
              </div>
              <button type="button" disabled={identityBusy || identityStatus === 'PENDING' || identityStatus === 'APPROVED' || identityCompletion < 100}
                onClick={() => void submitIdentity()}
                className="mt-4 min-h-11 w-full rounded-xl bg-[#047857] px-4 text-sm font-semibold text-white disabled:opacity-50 dark:bg-[#34D399] dark:text-[#0B1220]">
                {identityBusy ? 'Submitting…' : identityStatus === 'PENDING' ? 'Verification Under Review' : identityStatus === 'APPROVED' ? 'Verified' : 'Submit for Verification'}
              </button>
              {panelError && <p role="alert" className="mt-3 text-xs text-red-600">{panelError}</p>}
            </div>
          </HomeSection>
        )}

        {identityCompressorOpen && (
          <TenantPhotoCompressorModal
            mediaPurpose={identityCompressorPurpose}
            initialMode={identityCompressorMode}
            onClose={() => setIdentityCompressorOpen(false)}
            onPhotoReceived={(file, source) => void receiveIdentityPhoto(file, source)}
          />
        )}

        {replacePhotoOpen && (
          <div className="op-replace-photo-backdrop" role="dialog" aria-modal="true" aria-labelledby="replace-photo-title">
            <section className="op-replace-photo-dialog">
              <h2 id="replace-photo-title">Replace Owner Photograph</h2>
              <p>Your existing confirmed photograph remains available until the replacement is confirmed.</p>
              <div className="op-replace-photo-actions">
                <button type="button" onClick={() => openIdentityCompressor('photo', 'camera')}>Live Camera</button>
                <button type="button" onClick={() => openIdentityCompressor('photo', 'upload')}>Upload from Gallery</button>
                <button type="button" onClick={() => setReplacePhotoOpen(false)}>Cancel</button>
              </div>
            </section>
          </div>
        )}

        <HomeSection className="op-secondary-section op-privacy-section" delay={330}>
          <button type="button" className="op-secondary-card" onClick={() => openPanel('privacy')}>
            <span className="op-secondary-icon"><ShieldCheck aria-hidden="true" /></span>
            <span className="op-secondary-copy">
              <strong><HomeText>Privacy &amp; Location</HomeText></strong>
              <span><HomeText>Manage consent and stored check-ins</HomeText></span>
            </span>
            <ChevronRight aria-hidden="true" />
          </button>
        </HomeSection>

        <HomeSection className="op-secondary-section op-support-section" delay={390}>
          <button type="button" className="op-secondary-card" onClick={() => openPanel('support')}>
            <span className="op-secondary-icon op-support-icon"><Headphones aria-hidden="true" /></span>
            <span className="op-secondary-copy">
              <strong><HomeText>My Support Tickets</HomeText></strong>
              <span>
                <HomeText>{isAuthenticated ? 'Ticket history unavailable' : `${ownerTickets.length} local demo tickets`}</HomeText>
              </span>
            </span>
            <ChevronRight aria-hidden="true" />
          </button>
        </HomeSection>

        <HomeSection className="op-logout-section" delay={450}>
          {auth.user && auth.role === 'PG_OWNER' && <button type="button" disabled={loggingOut} className="op-logout-button" onClick={() => navigate('/select-profile')}>
            <HomeText>Switch Account</HomeText>
          </button>}
          <button type="button" disabled={loggingOut} className="op-logout-button" onClick={() => void handleLogout()}>
            <LogOut aria-hidden="true" />
            <HomeText>{loggingOut ? 'Signing out…' : 'Log Out'}</HomeText>
          </button>
        </HomeSection>

        <ModalSheet
          open={panel !== null}
          onClose={() => setPanel(null)}
          title={panel ? panelTitle[panel] : ''}
          subtitle={panel === 'personal' && isAuthenticated ? 'Only fields available in your authenticated profile can be changed.' : undefined}
          maxWidth="max-w-xl"
        >
          {panel === 'personal' && (
            <form className="op-form" onSubmit={(event) => void saveProfile(event)}>
              <div className="op-profile-fields">
                <label>
                  <span>Full Name</span>
                  <input required value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" />
                </label>
                <label>
                  <span>Email</span>
                  <input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" />
                </label>
                <label>
                  <span>Primary Mobile</span>
                  <input type="tel" value={mobile} onChange={(event) => setMobile(event.target.value)} autoComplete="tel" />
                </label>
                <label>
                  <span>City</span>
                  <input value={city} onChange={(event) => setCity(event.target.value)} autoComplete="address-level2" />
                </label>
                {!isAuthenticated && (
                  <>
                    <label>
                      <span>Alternate Mobile</span>
                      <input type="tel" value={alternateMobile} onChange={(event) => setAlternateMobile(event.target.value)} />
                    </label>
                    <label>
                      <span>Business Name</span>
                      <input value={businessName} onChange={(event) => setBusinessName(event.target.value)} />
                    </label>
                    <label className="op-field-full">
                      <span>Business Address</span>
                      <input value={businessAddress} onChange={(event) => setBusinessAddress(event.target.value)} />
                    </label>
                  </>
                )}
              </div>
              {isAuthenticated ? (
                <p className="op-muted">
                  Alternate mobile, business name, business address and owner verification are not available in the current authenticated profile contract.
                </p>
              ) : (
                <p className="op-muted">This is local demo profile data and will not sync to an account.</p>
              )}
              {panelError && <p className="op-error" role="alert">{panelError}</p>}
              <button type="submit" className="op-primary-button" disabled={busy}>
                {busy ? 'Saving…' : 'Save Profile'}
              </button>
            </form>
          )}

          {panel === 'subscription' && (
            <div className="op-panel-copy">
              {isAuthenticated ? (
                <p className="op-muted" role="status">
                  Subscription status and billing are unavailable here: the current app integration has no authenticated owner-subscription data source.
                </p>
              ) : ownerSubscription ? (
                <div className="op-demo-record">
                  <strong>{ownerSubscription.planName} <span>(local demo data)</span></strong>
                  <p>{ownerSubscription.status} · {ownerSubscription.paymentStatus}</p>
                  <p>{formatINR(ownerSubscription.amountInr)} · Ends {ownerSubscription.endDate}</p>
                </div>
              ) : (
                <p className="op-muted">No local demo subscription record is available.</p>
              )}
              <Link to="/owner/more?section=subscription" className="op-primary-button" onClick={() => setPanel(null)}>
                Manage Plan
              </Link>
            </div>
          )}

          {panel === 'theme' && (
            <div className="op-panel-row">
              <div><strong>Theme Appearance</strong><p className="op-muted">Your theme preference is saved by the existing app theme provider.</p></div>
              <ThemeSwitch />
            </div>
          )}

          {panel === 'language' && (
            <div className="op-panel-copy">
              <label className="op-language-select">
                <span>Language</span>
                <select
                  value={currentUser?.languagePreference || 'English'}
                  disabled={languageBusy}
                  onChange={(event) => void saveLanguage(event.target.value as ProfileLanguage)}
                >
                  {(isAuthenticated ? LIVE_LANGUAGES : DEMO_LANGUAGES).map((language) => <option key={language} value={language}>{language}</option>)}
                </select>
              </label>
              {isAuthenticated && <p className="op-muted">The authenticated profile currently supports English, Hindi and Telugu.</p>}
              {panelError && <p className="op-error" role="alert">{panelError}</p>}
            </div>
          )}

          {panel === 'notifications' && (
            isAuthenticated
              ? <OwnerNotificationSettings ownerId={auth.user?.id} />
              : <p className="op-muted">Saved notification preferences are available only for an authenticated account.</p>
          )}

          {panel === 'password' && (
            isAuthenticated ? (
              <form className="op-form" onSubmit={(event) => void updatePassword(event)}>
                <label>
                  <span>New Password</span>
                  <input
                    type="password"
                    required
                    minLength={12}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                  />
                </label>
                <label>
                  <span>Confirm New Password</span>
                  <input
                    type="password"
                    required
                    minLength={12}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                  />
                </label>
                <p className="op-muted">Use at least 12 characters.</p>
                {panelError && <p className="op-error" role="alert">{panelError}</p>}
                <button type="submit" className="op-primary-button" disabled={busy}>
                  {busy ? 'Updating…' : 'Update Password'}
                </button>
              </form>
            ) : (
              <p className="op-muted">Password changes require an authenticated account.</p>
            )
          )}

          {panel === 'privacy' && (
            <div className="op-privacy-content">
              <LocationPrivacyControls />
              <div className="op-terms-copy">
                <strong>PG Finder Owner Privacy &amp; Terms</strong>
                <p>Owner business accounts isolate property financials, invoices and operating expenses from tenant personal expense trackers.</p>
                <p>Location sharing requests remain voluntary, are reviewed by Super Admin and expire after the tenant-approved duration.</p>
                <p>Confirmed rent payments and business expenses are protected against silent deletion; corrections use audit-logged reversals.</p>
              </div>
            </div>
          )}

          {panel === 'referrals' && (
            <div className="op-panel-copy">
              <p className="op-muted">
                Referral rewards and history are not backed by an authenticated owner data source yet. The referrals route currently uses demo data.
              </p>
              <Link to="/owner/referrals" className="op-primary-button" onClick={() => setPanel(null)}>Open Referrals</Link>
            </div>
          )}

          {panel === 'support' && (
            <div className="op-support-panel">
              {isAuthenticated ? (
                <p className="op-muted" role="status">
                  Support ticket history and submission are not connected to an authenticated support service. No ticket has been submitted.
                </p>
              ) : (
                <>
                  <p className="op-muted">Local demo tickets only; submissions are not sent to support.</p>
                  <form className="op-form" onSubmit={submitDemoTicket}>
                    <label>
                      <span>Category</span>
                      <select value={ticketCategory} onChange={(event) => setTicketCategory(event.target.value as SupportTicket['category'])}>
                        {TICKET_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
                      </select>
                    </label>
                    <label>
                      <span>Subject</span>
                      <input required value={ticketSubject} onChange={(event) => setTicketSubject(event.target.value)} />
                    </label>
                    <label>
                      <span>Description</span>
                      <textarea rows={3} value={ticketDescription} onChange={(event) => setTicketDescription(event.target.value)} />
                    </label>
                    {panelError && <p className="op-error" role="alert">{panelError}</p>}
                    <button type="submit" className="op-primary-button">Add Demo Ticket</button>
                  </form>
                  <div className="op-ticket-list">
                    <h3>My Support Tickets ({ownerTickets.length})</h3>
                    {ownerTickets.length === 0 ? (
                      <p className="op-muted">No local demo tickets have been created.</p>
                    ) : ownerTickets.map((ticket) => (
                      <article key={ticket.id} className="op-ticket">
                        <div className="op-ticket-heading"><strong>{ticket.subject}</strong><StatusText status={ticket.status} /></div>
                        <p>{ticket.category} · {ticket.createdAt}</p>
                        <p>{ticket.lastReply || 'No public reply yet.'}</p>
                      </article>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </ModalSheet>
      </div>
    </HomeEntranceContext.Provider>
  );
};
