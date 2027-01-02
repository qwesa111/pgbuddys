import { resolveServiceNotification } from '../features/parcels-visitors/api';
import React, { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bell,
  Building2,
  CalendarDays,
  ClipboardCheck,
  ChevronLeft,
  Compass,
  CreditCard,
  FileCheck2,
  HelpCircle,
  House,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  MapPin,
  Megaphone,
  QrCode,
  Search,
  ShieldCheck,
  Star,
  Sparkles,
  Sun,
  Moon,
  UserRound,
  Users,
  Wallet,
  ReceiptIndianRupee,
  Store,
} from 'lucide-react';
import '../pages/owner/ownerDashboard.css';
import { useAuth } from '../auth/AuthContext';
import { HomeText } from '../pages/tenant/tenantHomeMotion';
import { usePGFinder } from '../context/PGFinderContext';
import { useTheme } from '../context/ThemeContext';
import { ThemeSwitch, ModalSheet } from '../components/ui/Primitives';
import { UserRole } from '../types/pgfinder';
import { AnimatedPage, Skeleton, SplitBlurText } from '../components/ui/AnimationAndSkeleton';
import { OwnerIdentityAvatar } from '../features/onboarding/OwnerIdentityAvatar';

interface NavItem {
  label: string;
  to: string;
  icon: React.ReactNode;
  group?: string;
}

const TENANT_BOTTOM_TABS: NavItem[] = [
  { label: 'Home', to: '/tenant/home', icon: <House className="w-5 h-5" /> },
  { label: 'Explore', to: '/tenant/explore', icon: <Search className="w-5 h-5" /> },
  { label: 'Connect', to: '/tenant/events', icon: <CalendarDays className="w-5 h-5" /> },
  { label: 'My PG', to: '/tenant/my-pg', icon: <Building2 className="w-5 h-5" /> },
  { label: 'Profile', to: '/tenant/profile', icon: <UserRound className="w-5 h-5" /> },
];

const TENANT_SIDEBAR: NavItem[] = [
  { group: 'Overview', label: 'Home', to: '/tenant/home', icon: <House className="w-4 h-4" /> },
  { group: 'Overview', label: 'Explore PGs', to: '/tenant/explore', icon: <Search className="w-4 h-4" /> },
  { group: 'Stay & Finance', label: 'My PG', to: '/tenant/my-pg', icon: <Building2 className="w-4 h-4" /> },
  { group: 'Stay & Finance', label: 'My Reviews', to: '/tenant/reviews', icon: <Star className="w-4 h-4" /> },
  { group: 'Stay & Finance', label: 'Visitor Pass', to: '/tenant/visitor-pass', icon: <QrCode className="w-4 h-4" /> },
  { group: 'Stay & Finance', label: 'Expense Tracker', to: '/tenant/expenses', icon: <ReceiptIndianRupee className="w-4 h-4" /> },
  { group: 'Community', label: 'Startup Events', to: '/tenant/events', icon: <CalendarDays className="w-4 h-4" /> },
  { group: 'Community', label: 'PG Finder Local', to: '/tenant/local', icon: <Store className="w-4 h-4" /> },
  { group: 'Account', label: 'Profile & Settings', to: '/tenant/profile', icon: <UserRound className="w-4 h-4" /> },
];

const OWNER_BOTTOM_TABS: NavItem[] = [
  { label: 'Home', to: '/owner/dashboard', icon: <House className="w-5 h-5" /> },
  { label: 'Properties', to: '/owner/properties', icon: <Building2 className="w-5 h-5" /> },
  { label: 'Tenants', to: '/owner/tenant-onboarding', icon: <Users className="w-5 h-5" /> },
  { label: 'Finance', to: '/owner/finance', icon: <Wallet className="w-5 h-5" /> },
  { label: 'Profile', to: '/owner/profile', icon: <UserRound className="w-5 h-5" /> },
];

const OWNER_SIDEBAR: NavItem[] = [
  { group: 'Main', label: 'Home', to: '/owner/dashboard', icon: <House className="w-4 h-4" /> },
  { group: 'Main', label: 'Properties', to: '/owner/properties', icon: <Building2 className="w-4 h-4" /> },
  { group: 'Main', label: 'Tenants', to: '/owner/tenants', icon: <Users className="w-4 h-4" /> },
  { group: 'Main', label: 'Finance', to: '/owner/finance', icon: <Wallet className="w-4 h-4" /> },
  { group: 'Main', label: 'Security Deposits', to: '/owner/security-deposits', icon: <Wallet className="w-4 h-4" /> },
  { group: 'Management', label: 'Guest Passes', to: '/owner/visitor-management', icon: <QrCode className="w-4 h-4" /> },
  { group: 'Management', label: 'Daily Operations', to: '/owner/maintenance', icon: <ClipboardCheck className="w-4 h-4" /> },
  { group: 'Management', label: 'Analytics', to: '/owner/tracking-analytics', icon: <Activity className="w-4 h-4" /> },
  { group: 'Management', label: 'All Services', to: '/owner/more', icon: <LayoutGrid className="w-4 h-4" /> },
  { group: 'Account', label: 'Profile', to: '/owner/profile', icon: <UserRound className="w-4 h-4" /> },
];

const ADMIN_BOTTOM_TABS: NavItem[] = [
  { label: 'Home', to: '/admin/dashboard', icon: <LayoutDashboard className="w-5 h-5" /> },
  { label: 'Properties', to: '/admin/properties', icon: <Building2 className="w-5 h-5" /> },
  { label: 'Users', to: '/admin/users', icon: <Users className="w-5 h-5" /> },
  { label: 'Approvals', to: '/admin/approvals', icon: <ClipboardCheck className="w-5 h-5" /> },
  { label: 'Profile', to: '/admin/profile', icon: <UserRound className="w-5 h-5" /> },
];

const ADMIN_SIDEBAR: NavItem[] = [
  { group: 'Overview', label: 'Dashboard', to: '/admin/dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
  { group: 'Verification', label: 'Property Approvals', to: '/admin/approvals', icon: <ClipboardCheck className="w-4 h-4" /> },
  { group: 'Verification', label: 'Location Verification', to: '/admin/locations', icon: <MapPin className="w-4 h-4" /> },
  { group: 'Verification', label: 'Document Center', to: '/admin/documents', icon: <FileCheck2 className="w-4 h-4" /> },
  { group: 'Entities', label: 'All Properties', to: '/admin/properties', icon: <Building2 className="w-4 h-4" /> },
  { group: 'Entities', label: 'Owners & Tenants', to: '/admin/users', icon: <Users className="w-4 h-4" /> },
  { group: 'Monetization', label: 'Subscriptions & Plans', to: '/admin/subscriptions', icon: <CreditCard className="w-4 h-4" /> },
  { group: 'Monetization', label: 'Featured PGs', to: '/admin/featured', icon: <Sparkles className="w-4 h-4" /> },
  { group: 'Monetization', label: 'Local Ads & Advertisers', to: '/admin/local-ads', icon: <Store className="w-4 h-4" /> },
  { group: 'Governance', label: 'Notifications', to: '/admin/notifications', icon: <Megaphone className="w-4 h-4" /> },
  { group: 'Governance', label: 'Checkout Disputes', to: '/admin/checkout-disputes', icon: <ShieldCheck className="w-4 h-4" /> },
  { group: 'Governance', label: 'Reviews & Ratings', to: '/admin/reviews-ratings', icon: <Star className="w-4 h-4" /> },
  { group: 'Governance', label: 'Support & Reviews', to: '/admin/support', icon: <HelpCircle className="w-4 h-4" /> },
  { group: 'Governance', label: 'Audit Logs', to: '/admin/audit', icon: <Activity className="w-4 h-4" /> },
  { group: 'Platform', label: 'Startup Events', to: '/admin/startup-events', icon: <CalendarDays className="w-4 h-4" /> },
  { group: 'Platform', label: 'AdMob & CMS', to: '/admin/more?section=cms', icon: <ShieldCheck className="w-4 h-4" /> },
  { group: 'Platform', label: 'Admin Profile', to: '/admin/profile', icon: <UserRound className="w-4 h-4" /> },
];

export const DashboardShell: React.FC<{ role: UserRole }> = ({ role }) => {
  const { currentUser, notifications, notificationsLoading, notificationsError, refreshNotifications, markNotificationRead, markAllNotificationsRead, logout, selectedCity } = usePGFinder();
  const navigate = useNavigate();
  const location = useLocation();
  const { resolvedTheme, setPreference } = useTheme();
  const [notifOpen, setNotifOpen] = useState(false);
  const { profile, profileLoading, user: authUser, signOutWithResult } = useAuth();
  const [logoutError, setLogoutError] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);
  const ownerName = profile?.full_name?.trim() || currentUser?.name?.trim() || '';
  const isTenantPropertyDetails =
    role === 'TENANT' && /^\/tenant\/explore\/[^/]+/.test(location.pathname);
  const ownerHome = role === 'PG_OWNER' && location.pathname === '/owner/dashboard';
  const ownerProfile = role === 'PG_OWNER' && location.pathname === '/owner/profile';
  const ownerComplaintsScreen = role === 'PG_OWNER'
    && location.pathname === '/owner/more'
    && new URLSearchParams(location.search).get('section') === 'complaints';
  const ownerFoodMenuScreen = role === 'PG_OWNER'
    && location.pathname === '/owner/more'
    && new URLSearchParams(location.search).get('section') === 'food';
  const ownerOnboardingRoute = role === 'PG_OWNER' && location.pathname.startsWith('/owner/tenant-onboarding');
  const ownerOnboardingAdd = ownerOnboardingRoute
    && (location.pathname.endsWith('/add') || new URLSearchParams(location.search).get('manual') === '1');
  const ownerOnboardingDetail = ownerOnboardingRoute
    && /^\/owner\/tenant-onboarding\/[^/]+$/.test(location.pathname)
    && !ownerOnboardingAdd;
  const ownerOnboardingQr = ownerOnboardingRoute && new URLSearchParams(location.search).get('tab') === 'qr';
  const ownerOnboardingList = ownerOnboardingRoute && !ownerOnboardingAdd && !ownerOnboardingDetail && !ownerOnboardingQr;
  const ownerOnboardingScreen = ownerOnboardingRoute;
  const ownerOnboardingReturnTo = (location.state as { returnTo?: string } | null)?.returnTo;
  const ownerOnboardingScrollTop = (location.state as { scrollTop?: number } | null)?.scrollTop;
  const ownerPropertyDetail = role === 'PG_OWNER' && /^\/owner\/properties\/[^/]+/.test(location.pathname);
  const ownerPropertyScreen = role === 'PG_OWNER' && /^\/owner\/properties(?:\/[^/]+)?$/.test(location.pathname);
  const ownerInventoryScreen = role === 'PG_OWNER' && /^\/owner\/floors-beds(?:\/|$)/.test(location.pathname);
  const ownerInventoryDetail = role === 'PG_OWNER' && /^\/owner\/floors-beds\/[^/]+\/[^/]+/.test(location.pathname);
  const ownerTitles: Record<string,string> = {
    '/owner/dashboard':'Owner Home',
    '/owner/properties':'My Properties',
    '/owner/floors-beds':'Property Setup',
    '/owner/tenants':'All Tenants',
    '/owner/tenant-onboarding':'Joining Requests',
    '/owner/finance':'Rent Collection',
    '/owner/payment-history':'Payment History',
    '/owner/expenses':'Expenses',
    '/owner/maintenance':'Repairs',
    '/owner/tracking-analytics':'Analytics',
    '/owner/reviews':'Reviews',
    '/owner/profile':'My Profile',
    '/owner/referrals':'Refer & Grow',
    '/owner/events':'Startup Events',
    '/owner/local':'PG Finder Local',
    '/owner/more':'All Features',
    '/owner/customize-dashboard':'Customize Dashboard',
    '/owner/visitor-management':'Guest Passes',
  };
  const inventorySegments = location.pathname.split('/').filter(Boolean);
  const bedDetailRoute = new URLSearchParams(location.search).has('bedId');
  const ownerTitle =
    ownerOnboardingAdd ? 'Add Tenant' :
    ownerOnboardingDetail ? 'Tenant Details' :
    ownerOnboardingQr ? 'Property QR Codes' :
    role === 'PG_OWNER' && /^\/owner\/tenants\/[^/]+/.test(location.pathname) ? 'Tenant Details' :
    role === 'PG_OWNER' && location.pathname === '/owner/expenses' && new URLSearchParams(location.search).get('action') === 'add' ? 'Add Expense' :
    role === 'PG_OWNER' && inventorySegments[1] === 'floors-beds' && bedDetailRoute
      ? 'Bed Details'
      : role === 'PG_OWNER' && inventorySegments[1] === 'floors-beds' && inventorySegments.length >= 5
      ? 'Room Details'
      : role === 'PG_OWNER' && inventorySegments[1] === 'floors-beds' && inventorySegments.length === 4
      ? 'View Floor'
      : Object.entries(ownerTitles).find(([path]) => location.pathname===path || location.pathname.startsWith(`${path}/`))?.[1] || 'PG Owner';

  const bottomTabs =
    role === 'TENANT' ? TENANT_BOTTOM_TABS : role === 'PG_OWNER' ? OWNER_BOTTOM_TABS : ADMIN_BOTTOM_TABS;
  const sidebarItems =
    role === 'TENANT' ? TENANT_SIDEBAR : role === 'PG_OWNER' ? OWNER_SIDEBAR : ADMIN_SIDEBAR;

  const groupedSidebar = sidebarItems.reduce<Record<string, NavItem[]>>((acc, item) => {
    const g = item.group || 'Menu';
    acc[g] = acc[g] || [];
    acc[g].push(item);
    return acc;
  }, {});

  const roleNotifications = notifications.filter((n) => n.targetRole === role || n.targetRole === 'ALL');
  const unreadCount = roleNotifications.filter((n) => !n.read).length;

  return (
    <div className={`flex h-dvh min-h-0 flex-col overflow-hidden bg-[#F8FAFC] dark:bg-[#0B1220] text-[#111827] dark:text-[#F9FAFB] ${role === 'PG_OWNER' ? 'owner-app-shell' : ''} ${ownerProfile ? 'owner-profile-shell' : ''}`}>
      {/* Fixed non-scrolling top header (compact height to honor <= 15% mobile sticky cap) */}
      <header className={`shrink-0 border-b border-[#E2E8F0] dark:border-[#374151] bg-white/95 dark:bg-[#111827]/95 backdrop-blur-md px-4 lg:px-6 flex items-center justify-between gap-3 z-30 ${role==='PG_OWNER'?'owner-shell-header':'h-13'}`}>
        {role === 'PG_OWNER' ? (
          <div className={`owner-shell-header-content ${ownerHome || ownerFoodMenuScreen || ownerPropertyScreen || ownerOnboardingScreen ? `od-home-header ${ownerPropertyScreen ? 'op-shell-header' : ''} ${ownerOnboardingScreen ? 'owner-onboarding-header' : ''}` : ownerInventoryScreen ? 'owner-inventory-header' : ownerProfile ? 'od-profile-header' : ownerComplaintsScreen ? 'owner-complaints-header' : 'od-page-header'}`}>
            {ownerHome ? (
              <>
                {role === 'PG_OWNER' && <OwnerIdentityAvatar name={ownerName} size={42} refreshKey={location.pathname} className="od-header-owner-avatar" />}
                <h1 className="od-header-greeting">
                  {profileLoading
                    ? <span role="status" aria-label="Loading owner name"><Skeleton className="h-5 w-32 max-w-full" /></span>
                    : <HomeText key={ownerName}>{ownerName ? `Hi, ${ownerName}` : 'Hi'}</HomeText>}
                </h1>
              </>
            ) : ownerPropertyScreen ? (
              <div className="op-header-title">{ownerPropertyDetail && <button type="button" onClick={() => navigate('/owner/properties', { replace: true })} aria-label="Back"><ChevronLeft size={22} /></button>}<h1><HomeText>{ownerPropertyDetail ? 'Property Details' : 'My Properties'}</HomeText></h1></div>
            ) : ownerOnboardingScreen ? (
              ownerOnboardingList ? (
                <h1 className="od-header-greeting"><HomeText>Joining Requests</HomeText></h1>
              ) : (
                <div className="owner-onboarding-header-title">
                  <button
                    type="button"
                    onClick={() => navigate(ownerOnboardingReturnTo || '/owner/tenant-onboarding', {
                      state: typeof ownerOnboardingScrollTop === 'number' ? { restoreScrollTop: ownerOnboardingScrollTop } : null,
                    })}
                    aria-label="Back"
                  >
                    <ChevronLeft size={22} />
                  </button>
                  <h1><HomeText>{ownerTitle}</HomeText></h1>
                </div>
              )
            ) : ownerProfile ? (
              <SplitBlurText as="h1" text="My Profile" className="op-shell-title" />
            ) : ownerComplaintsScreen ? (
              <div className="owner-complaints-title">
                <button type="button" onClick={() => navigate('/owner/more')} aria-label="Back to All Features"><ChevronLeft size={22} /></button>
                <div className="owner-complaints-heading">
                  <h1><HomeText>Complaints Management</HomeText></h1>
                  <p>Tenant complaints for your authorized properties</p>
                </div>
              </div>
            ) : ownerFoodMenuScreen ? (
              <div className="flex min-w-0 items-center gap-2 text-white">
                <button type="button" onClick={() => navigate('/owner/more')} aria-label="Back to All Services" className="grid size-10 shrink-0 place-items-center rounded-xl">
                  <ChevronLeft size={22} />
                </button>
                <div className="min-w-0">
                  <h1 className="truncate text-base font-bold"><HomeText>Food &amp; Mess Menu</HomeText></h1>
                  <p className="truncate text-[10px] text-emerald-100">Manage food facilities, timings and weekly menu</p>
                </div>
              </div>
            ) : ownerInventoryScreen ? (
              <div className="op-header-title">
                <button type="button" onClick={() => navigate('/owner/properties')} aria-label="Back to properties"><ChevronLeft size={22} /></button>
                <h1><HomeText>Property Setup</HomeText></h1>
              </div>
            ) : (
              <button type="button" onClick={() => navigate(-1)} className="owner-shell-back" aria-label="Back"><ChevronLeft /></button>
            )}
            {ownerHome || ownerFoodMenuScreen || ownerPropertyScreen || ownerProfile || ownerOnboardingScreen || ownerComplaintsScreen || ownerInventoryScreen ? (
              <div className="od-home-header-actions">
                <button
                  type="button"
                  className="od-home-theme"
                  aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} mode`}
                  onClick={() => setPreference(resolvedTheme === 'dark' ? 'light' : 'dark')}
                >
                  <Sun size={22} aria-hidden="true" className={resolvedTheme === 'light' ? 'is-active' : ''} />
                  <Moon size={22} aria-hidden="true" className={resolvedTheme === 'dark' ? 'is-active' : ''} />
                </button>
                <button type="button" onClick={() => setNotifOpen(true)} aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`} className="owner-shell-notification">
                  <Bell />
                  {!notificationsLoading && !notificationsError && unreadCount > 0 && <span>{unreadCount > 9 ? '9+' : unreadCount}</span>}
                </button>
              </div>
            ) : (
              <>
                <div className="owner-shell-header-copy"><h1>{ownerTitle}</h1></div>
                <button type="button" onClick={() => setNotifOpen(true)} aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`} className="owner-shell-notification">
                  <Bell />
                  {unreadCount > 0 && <span>{unreadCount}</span>}
                </button>
              </>
            )}
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 min-w-0">
              <button type="button" onClick={() => navigate('/')} className="text-base font-bold font-display tracking-tight text-[#047857] dark:text-[#34D399] whitespace-nowrap shrink-0">PG Finder</button>
              <span className="hidden sm:inline text-xs text-[#64748B] dark:text-[#9CA3AF] truncate">{role === 'TENANT' ? `Tenant · ${selectedCity}` : 'Super Admin Console'}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <div className="hidden sm:block"><ThemeSwitch compact /></div>
              <button type="button" onClick={() => setNotifOpen(true)} aria-label="Notifications" className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-[#E2E8F0] dark:border-[#374151] bg-white dark:bg-[#1F2937]">
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#047857] text-white text-[10px] font-bold flex items-center justify-center">{unreadCount}</span>}
              </button>
            </div>
          </>
        )}
      </header>

      {/* Middle area: Desktop sidebar + Independently scrollable main */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside className={`hidden lg:flex ${role === 'PG_OWNER' ? 'w-64' : 'w-60'} shrink-0 flex-col border-r border-[#E2E8F0] dark:border-[#374151] bg-white dark:bg-[#111827] overflow-y-auto p-3`}>
          <div className="mb-3 px-2 py-2 rounded-xl bg-[#F8FAFC] dark:bg-[#1F2937]/60 border border-[#E2E8F0] dark:border-[#374151]">
            <div className="flex items-center gap-2.5">
              {role === 'PG_OWNER' && <OwnerIdentityAvatar name={ownerName} size={38} refreshKey={location.pathname} />}
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#111827] dark:text-[#F9FAFB] truncate">
                  {ownerName || currentUser?.name || 'Demo User'}
                </div>
                <div className="text-[11px] text-[#64748B] dark:text-[#9CA3AF] truncate flex items-center gap-1 mt-0.5">
                  <MapPin className="w-3 h-3 shrink-0" />
                  <span>{currentUser?.city || 'Bengaluru'}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="flex-1 space-y-4">
            {Object.entries(groupedSidebar).map(([group, items]) => (
              <div key={group}>
                <div className="px-2 mb-1 text-[11px] font-medium text-[#64748B] dark:text-[#9CA3AF]">
                  {group}
                </div>
                <div className="space-y-0.5">
                  {items.map((item) => (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      className={({ isActive }) =>
                        `flex items-center gap-2.5 rounded-lg px-2.5 ${role === 'PG_OWNER' ? 'py-2.5 text-sm' : 'py-2 text-xs'} font-medium transition-colors ${
                          isActive || (role === 'PG_OWNER' && item.to === '/owner/finance' && (location.pathname.startsWith('/owner/expenses') || location.pathname === '/owner/payment-history'))
                            ? 'bg-[#047857]/10 dark:bg-[#34D399]/15 text-[#047857] dark:text-[#34D399]'
                            : 'text-[#64748B] dark:text-[#9CA3AF] hover:bg-slate-100 dark:hover:bg-[#1F2937] hover:text-[#111827] dark:hover:text-[#F9FAFB]'
                        }`
                      }
                    >
                      {item.icon}
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="pt-3 mt-3 border-t border-[#E2E8F0] dark:border-[#374151]">
            {authUser && role === 'PG_OWNER' && <button type="button" disabled={loggingOut} className="w-full min-h-11 text-left px-2.5 text-xs font-medium" onClick={() => navigate('/select-profile')}>Switch Account</button>}
            {logoutError && <p role="alert" className="text-xs text-red-600">{logoutError}</p>}
            <button
              type="button"
              disabled={loggingOut}
              onClick={async () => {
                setLoggingOut(true); setLogoutError('');
                try {
                  if (authUser && role === 'PG_OWNER') {
                    const result = await signOutWithResult();
                    if (!result.localSessionRemoved) { setLogoutError(result.message || 'Could not confirm sign out.'); return; }
                    navigate('/auth', { replace: true, state: { normalLogin: true, logoutNotice: result.message } });
                  } else { await logout(); navigate('/auth'); }
                } catch { setLogoutError('Could not sign out. Please retry.'); }
                finally { setLoggingOut(false); }
              }}
              className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-[#64748B] dark:text-[#9CA3AF] hover:text-[#DC2626] dark:hover:text-[#F87171] hover:bg-slate-100 dark:hover:bg-[#1F2937] transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </aside>

        {/* Independently scrollable main viewport */}
        <main className={`min-h-0 flex-1 overflow-y-auto ${role === 'PG_OWNER' ? `owner-main-scroll ${ownerOnboardingRoute ? 'owner-onboarding-scroll' : ''}` : ''}`}>
          {/* Theme controls stay in the scrollable header area on smaller screens. */}
          {!isTenantPropertyDetails && role !== 'PG_OWNER' && (
            <div className="md:hidden px-4 pt-2.5 pb-1 flex justify-end border-b border-[#E2E8F0] dark:border-[#374151] bg-white dark:bg-[#111827]">
              <ThemeSwitch compact />
            </div>
          )}

          <div className={`mx-auto w-full max-w-6xl ${ownerHome || ownerPropertyScreen || ownerOnboardingRoute ? 'px-3 py-3' : 'px-4 sm:px-6 py-4 sm:py-6'}`}>
            <AnimatedPage>
              <Outlet />
            </AnimatedPage>
          </div>
        </main>
      </div>

      {/* Permanently visible mobile bottom navigation (never inside scrollable content) */}
      <nav
        aria-label="Mobile navigation"
        className={`${isTenantPropertyDetails || (ownerPropertyDetail && !ownerPropertyScreen) || ownerInventoryDetail ? 'hidden' : 'shrink-0'} lg:hidden pb-safe border-t border-[#E2E8F0] dark:border-[#374151] bg-white/95 dark:bg-[#111827]/95 backdrop-blur-md z-30`}
      >
        <div className="grid h-16 items-center" style={{ gridTemplateColumns: `repeat(${bottomTabs.length}, minmax(0, 1fr))` }}>
          {bottomTabs.map((tab) => {
            const active =
              location.pathname === tab.to ||
              location.pathname.startsWith(`${tab.to}/`) ||
              (role === 'PG_OWNER' && tab.to === '/owner/finance' && (location.pathname.startsWith('/owner/expenses') || location.pathname === '/owner/payment-history'));
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                aria-label={tab.label}
                className={`flex flex-col items-center justify-center min-h-[48px] px-1 transition-colors ${
                  active
                    ? 'text-[#047857] dark:text-[#34D399]'
                    : 'text-[#64748B] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-[#F9FAFB]'
                }`}
              >
                <span className={`flex h-8 w-10 items-center justify-center rounded-xl transition-colors ${
                  active ? 'bg-[#D1FAE5] dark:bg-[#064E3B]' : ''
                }`}>
                  {role === 'PG_OWNER' && tab.to === '/owner/profile'
                    ? <OwnerIdentityAvatar name={ownerName} size={32} refreshKey={location.pathname} />
                    : tab.icon}
                </span>
                <span className="text-[10px] font-medium tracking-tight mt-0.5 truncate max-w-full">
                  {tab.label}
                </span>
              </NavLink>
            );
          })}
        </div>
      </nav>

      <ModalSheet open={notifOpen} onClose={() => setNotifOpen(false)} title="Notifications" subtitle="Role updates and alerts">
        <div className="space-y-2.5">
          {roleNotifications.some((n) => !n.read) && (
            <button type="button" className="text-xs font-semibold text-[#047857]" onClick={() => void markAllNotificationsRead()}>
              Mark all as read
            </button>
          )}
          {notificationsLoading && <p role="status" className="text-sm text-[#64748B] py-3">Loading notifications...</p>}
          {notificationsError && <p role="alert" className="text-sm text-red-700">{notificationsError} <button type="button" onClick={refreshNotifications}>Retry</button></p>}
          {roleNotifications.length === 0 ? (
            !notificationsLoading && !notificationsError && <p className="text-sm text-[#64748B] dark:text-[#9CA3AF] py-6 text-center">No notifications right now.</p>
          ) : (
            roleNotifications.map((n) => (
              <div
                key={n.id}
                onClick={() => {
                  if (n.category === 'PARCEL' || n.category === 'VISITOR') {
                    void resolveServiceNotification(n.id).then(async (route) => { setNotifOpen(false); navigate(route); await markNotificationRead(n.id); }).catch(() => { if (n.route) { setNotifOpen(false); navigate(n.route); } });
                    return;
                  }
                  void markNotificationRead(n.id).then(() => {
                    if (n.route) {
                      setNotifOpen(false);
                      navigate(n.route);
                    }
                  }).catch(() => undefined);
                }}
                className={`p-3 rounded-xl border cursor-pointer transition-colors ${
                  n.read
                    ? 'border-[#E2E8F0] dark:border-[#374151] bg-white dark:bg-[#111827]'
                    : 'border-[#047857]/30 dark:border-[#34D399]/30 bg-[#047857]/5 dark:bg-[#34D399]/10'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#111827] dark:text-[#F9FAFB]">{n.title}</span>
                  <span className="text-[11px] text-[#64748B] dark:text-[#9CA3AF] shrink-0">{n.createdAt}</span>
                </div>
                <p className="text-xs text-[#64748B] dark:text-[#9CA3AF] mt-1">{n.body}</p>
              </div>
            ))
          )}
        </div>
      </ModalSheet>
    </div>
  );
};
