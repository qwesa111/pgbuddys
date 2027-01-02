import React from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { readRememberedProfiles } from '../../auth/rememberedProfiles';
import { websiteOAuthCallback } from '../../auth/websiteOAuth';
import { shouldOfferProfilePicker } from '../../auth/profileNavigation';

const WelcomeWordmark: React.FC = () => (
  <div className="pg-welcome-wordmark flex items-baseline gap-1 text-5xl font-bold tracking-tight sm:text-6xl" aria-label="PG Buddy">
    <span className="text-[#087F23]">
      <span className="pg-welcome-p">P</span>
      <span className="pg-welcome-g">G</span>
    </span>{' '}
    <span className="text-[#B52B25]">
      <span className="pg-welcome-b">B</span>
      <span className="pg-welcome-u">u</span>
      <span className="pg-welcome-d1">d</span>
      <span className="pg-welcome-d2">d</span>
      <span className="pg-welcome-y">y</span>
    </span>
  </div>
);

export const WelcomePage: React.FC<{ skipProfilePicker?: boolean }> = ({ skipProfilePicker = false }) => {
  const auth = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  if (auth.loading || auth.profileLoading) {
    return <div className="min-h-[100dvh] bg-white" aria-busy="true" />;
  }

  // Only the normal entry point selects profiles. Deep links and protected refreshes stay intact.
  if (shouldOfferProfilePicker({ pathname: location.pathname, search: location.search, state: location.state,
    callback: websiteOAuthCallback, pendingReturn: skipProfilePicker, savedCount: readRememberedProfiles().length,
    userId: auth.user?.id, role: auth.role, registration: auth.profile?.registration_status, accountError: Boolean(auth.profileLoadError) })) {
    return <Navigate to="/select-profile" replace />;
  }

  // A returning authenticated user should see the profile picker, not be sent to /auth.
  if (auth.user) {
    const profiles = readRememberedProfiles();
    if (profiles.length > 0 && auth.role !== 'SUPER_ADMIN') {
      return <Navigate to="/select-profile" replace />;
    }
    return (
      <Navigate
        to={{ pathname: '/auth', search: location.search }}
        state={location.state}
        replace
      />
    );
  }

  return (
    <main className="pg-welcome fixed inset-0 flex min-h-[100dvh] items-center justify-center overflow-hidden bg-white">
      <WelcomeWordmark />
      <button
        type="button"
        onClick={() => navigate('/auth')}
        className="pg-welcome-button absolute bottom-[calc(2rem+env(safe-area-inset-bottom))] left-6 right-6 mx-auto flex min-h-[52px] w-fit items-center gap-3 rounded-full bg-[#087F23] px-7 text-sm font-semibold text-white shadow-sm"
      >
        Get Started
        <ArrowRight className="h-4 w-4" />
      </button>
    </main>
  );
};
