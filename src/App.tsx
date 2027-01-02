import { TransferRequests, TransferRequestDetail } from './features/transfers/TransferRequests';
const SecurityDepositsPage = lazy(() => import('./features/security-deposits/SecurityDepositsPage').then(m => ({ default: m.SecurityDepositsPage })));
const SecurityDepositDetailsPage = lazy(() => import('./features/security-deposits/SecurityDepositDetailsPage').then(m => ({ default: m.SecurityDepositDetailsPage })));
import { TenantNavigationTracker } from './features/onboarding/tenantDetailNavigation';
import React, { lazy, Suspense } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider } from './auth/AuthContext';
import { RequireRole } from './auth/RequireRole';
import { hasPendingEntryIntent } from './auth/profileNavigation';
import { LocationProvider } from './context/LocationContext';
import { NativeNotificationProvider } from './features/notifications/NativeNotificationProvider';
import { NotificationSoundDiagnostics } from './features/notifications/NotificationSoundDiagnostics';

const TenantParcelsPage = lazy(() => import('./features/parcels-visitors/ParcelsVisitorsPage').then(m => ({ default: m.TenantParcelsPage })));
const TenantVisitorsPage = lazy(() => import('./features/parcels-visitors/ParcelsVisitorsPage').then(m => ({ default: m.TenantVisitorsPage })));
const OwnerParcelsPage = lazy(() => import('./features/parcels-visitors/ParcelsVisitorsPage').then(m => ({ default: m.OwnerParcelsPage })));
const OwnerVisitorsPage = lazy(() => import('./features/parcels-visitors/ParcelsVisitorsPage').then(m => ({ default: m.OwnerVisitorsPage })));
const VisitorPassPresentation = lazy(() => import('./features/parcels-visitors/VisitorPass').then(m => ({ default: m.VisitorPassPresentation })));
const LazyPGFinderProvider = lazy(() => import('./context/PGFinderContext').then((module) => ({ default: module.PGFinderProvider })));
const TenantLayout = lazy(() => import('./layouts/TenantLayout').then((module) => ({ default: module.TenantLayout })));
const DashboardShell = lazy(() => import('./layouts/DashboardShell').then((module) => ({ default: module.DashboardShell })));
const LandingPage = lazy(() => import('./pages/public/LandingPage').then((module) => ({ default: module.LandingPage })));
const WelcomePage = lazy(() => import('./pages/public/WelcomePage').then((module) => ({ default: module.WelcomePage })));
const AuthPage = lazy(() => import('./pages/public/AuthPage').then((module) => ({ default: module.AuthPage })));
const RememberedProfilesPage = lazy(() => import('./pages/public/RememberedProfilesPage').then(module => ({ default: module.RememberedProfilesPage })));
const JoinPropertyPage = lazy(() => import('./pages/public/JoinPropertyPage').then((module) => ({ default: module.JoinPropertyPage })));
const PropertyQrLandingPage = lazy(() => import('./features/onboarding/TenantQrJoinPage').then((module) => ({ default: module.TenantQrJoinPage })));
const VisitorRequestPage = lazy(() => import('./pages/shared/VisitorRequestPage').then((module) => ({ default: module.VisitorRequestPage })));
const TenantHomePage = lazy(() => import('./pages/tenant/TenantHomePage').then((module) => ({ default: module.TenantHomePage })));
const TenantJoinPgPage = lazy(() => import('./pages/tenant/TenantJoinPgPage').then((module) => ({ default: module.TenantJoinPgPage })));
const TenantMyPgPage = lazy(() => import('./features/tenant-dashboard/TenantModuleRoutes').then((module) => ({ default: module.TenantMyPgRoute })));
const TenantFoodMenuPage = lazy(() => import('./features/tenant-dashboard/TenantFoodMenuPage').then(m => ({ default: m.TenantFoodMenuPage })));
const TenantRentPage = lazy(() => import('./features/tenant-dashboard/TenantRentPage').then(m => ({ default: m.TenantRentPage })));
const TenantComplaintsPage = lazy(() => import('./features/tenant-dashboard/ComplaintsPage').then(m => ({ default: m.ComplaintsPage })));
const TenantNoticeStream = lazy(() => import('./features/tenant-dashboard/TenantModuleRoutes').then(m => ({ default: m.TenantNoticeStream })));
const TenantRulesPage = lazy(() => import('./features/tenant-dashboard/TenantModuleRoutes').then(m => ({ default: m.TenantRulesPage })));
const TenantDocumentsRoute = lazy(() => import('./features/tenant-dashboard/TenantModuleRoutes').then(m => ({ default: m.TenantDocumentsRoute })));
const TenantExpensesPage = lazy(() => import('./pages/tenant/TenantExpensesPage').then((module) => ({ default: module.TenantExpensesPage })));
const TenantProfilePage = lazy(() => import('./pages/tenant/TenantProfilePage').then((module) => ({ default: module.TenantProfilePage })));
const TenantAccountPage = lazy(() => import('./pages/tenant/TenantServicePages').then((module) => ({ default: module.TenantAccountPage })));
const TenantSettingsPage = lazy(() => import('./pages/tenant/TenantServicePages').then((module) => ({ default: module.TenantSettingsPage })));
const TenantLanguagePage = lazy(() => import('./pages/tenant/TenantServicePages').then((module) => ({ default: module.TenantLanguagePage })));
const TenantEditProfilePage = lazy(() => import('./pages/tenant/TenantServicePages').then((module) => ({ default: module.TenantEditProfilePage })));
const TenantNotificationsPage = lazy(() => import('./pages/tenant/TenantServicePages').then((module) => ({ default: module.TenantNotificationsPage })));
const TenantRequestsPage = lazy(() => import('./features/onboarding/OnboardingPages').then((module) => ({ default: module.TenantRequestsLivePage })));
const TenantRewardsPage = lazy(() => import('./pages/tenant/TenantServicePages').then((module) => ({ default: module.TenantRewardsPage })));
const TenantSupportPage = lazy(() => import('./pages/tenant/TenantServicePages').then((module) => ({ default: module.TenantSupportPage })));
const TenantMaintenancePage = lazy(() => import('./pages/tenant/TenantServicePages').then((module) => ({ default: module.TenantMaintenancePage })));
const OwnerDashboardPage = lazy(() => import('./pages/owner/OwnerDashboardPage').then((module) => ({ default: module.OwnerDashboardPage })));
const OwnerManageBedsPage = lazy(() => import('./features/properties/OwnerManageBedsPage').then((module) => ({ default: module.OwnerManageBedsPage })));
const OwnerTenantsPage = lazy(() => import('./features/onboarding/OnboardingPages').then((module) => ({ default: module.OwnerOperationalTenantsPage })));
const OwnerFinancePage = lazy(() => import('./pages/owner/OwnerFinanceRedesign').then((module) => ({ default: module.OwnerFinanceRoute })));
const OwnerPaymentHistoryPage = lazy(() => import('./features/rent/RentManagementPage').then((module) => ({ default: module.PaymentHistoryPage })));
const RentTenantDetailsPage = lazy(() => import('./features/rent/RentTenantDetailsPage').then((module) => ({ default: module.RentTenantDetailsPage })));
const StayTypeConversionRequestsPage = lazy(() => import('./features/rent/StayTypeConversion').then((module) => ({ default: module.StayTypeConversionRequestsPage })));
const StayTypeConversionDetailPage = lazy(() => import('./features/rent/StayTypeConversion').then((module) => ({ default: module.StayTypeConversionDetailPage })));
const OwnerMaintenancePage = lazy(() => import('./pages/owner/OwnerMaintenancePage').then((module) => ({ default: module.OwnerMaintenancePage })));
const OwnerReviewsPage = lazy(() => import('./pages/owner/OwnerReviewsLivePage').then((module) => ({ default: module.OwnerReviewsLivePage })));
const OwnerProfilePage = lazy(() => import('./pages/owner/OwnerProfilePage').then((module) => ({ default: module.OwnerProfilePage })));
const OwnerTenantManagementPage = lazy(() => import('./features/onboarding/OwnerTenantManagement').then((module) => ({ default: module.OwnerTenantManagementPage })));
const OwnerTenantDetailPage = lazy(() => import('./features/onboarding/OwnerTenantManagement').then((module) => ({ default: module.OwnerTenantDetailPage })));
const TrackingAnalyticsPage = lazy(() => import('./pages/owner/TrackingAnalyticsPage').then((module) => ({ default: module.TrackingAnalyticsPage })));
const OwnerVisitorManagementPage = lazy(() => import('./pages/owner/OwnerVisitorManagementPage').then((module) => ({ default: module.OwnerVisitorManagementPage })));
const AdminDashboardPage = lazy(() => import('./pages/admin/AdminDashboardPage').then((module) => ({ default: module.AdminDashboardPage })));
const AdminUsersPage = lazy(() => import('./pages/admin/AdminUsersPage').then((module) => ({ default: module.AdminUsersPage })));
const AdminInvitationsPage = lazy(() => import('./pages/admin/AdminInvitationsPage').then((module) => ({ default: module.AdminInvitationsPage })));
const AdminDocumentsPage = lazy(() => import('./pages/admin/AdminDocumentsPage').then((module) => ({ default: module.AdminDocumentsPage })));
const AdminSubscriptionsPage = lazy(() => import('./pages/admin/AdminSubscriptionsPage').then((module) => ({ default: module.AdminSubscriptionsPage })));
const AdminPromotionsPage = lazy(() => import('./pages/admin/AdminPromotionsPage').then((module) => ({ default: module.AdminPromotionsPage })));
const AdminNotificationsPage = lazy(() => import('./pages/admin/AdminNotificationsPage').then((module) => ({ default: module.AdminNotificationsPage })));
const AdminSupportPage = lazy(() => import('./pages/admin/AdminSupportPage').then((module) => ({ default: module.AdminSupportPage })));
const AdminCheckoutDisputesPage = lazy(() => import('./pages/admin/AdminCheckoutDisputesPage').then((module) => ({ default: module.AdminCheckoutDisputesPage })));
const AdminAuditPage = lazy(() => import('./pages/admin/AdminAuditPage').then((module) => ({ default: module.AdminAuditPage })));
const AdminProfilePage = lazy(() => import('./pages/admin/AdminProfilePage').then((module) => ({ default: module.AdminProfilePage })));
const AdminMorePage = lazy(() => import('./pages/admin/AdminMorePage').then((module) => ({ default: module.AdminMorePage })));
const ConnectEventsPage = lazy(() => import('./pages/shared/ConnectEventsPage').then((module) => ({ default: module.ConnectEventsPage })));
const AdminStartupEvents = lazy(() => import('./features/startup-events/AdminStartupEvents').then((module) => ({ default: module.AdminStartupEvents })));
const EventsExplore = lazy(() => import('./features/startup-events/EventsExplore').then((module) => ({ default: module.EventsExplore })));
const LocalServicesPage = lazy(() => import('./pages/shared/LocalServicesPage').then((module) => ({ default: module.LocalServicesPage })));
const ReferralPage = lazy(() => import('./pages/shared/ReferralPage').then((module) => ({ default: module.ReferralPage })));
const AdminReferralManagementPage = lazy(() => import('./pages/admin/AdminReferralManagementPage').then((module) => ({ default: module.AdminReferralManagementPage })));
const MorePage = lazy(() => import('./pages/shared/MorePage').then((module) => ({ default: module.MorePage })));
const OwnerMoreRoute = lazy(() => import('./pages/shared/MorePage').then((module) => ({ default: module.OwnerMoreRoute })));
const TenantExplorePage = lazy(() => import('./features/properties/TenantExplorePage').then((module) => ({ default: module.TenantExplorePage })));
const TenantPgDetailsPage = lazy(() => import('./features/properties/TenantPgDetailsPage').then((module) => ({ default: module.TenantPgDetailsPage })));
const OwnerPropertiesPage = lazy(() => import('./features/properties/OwnerPropertiesPage').then((module) => ({ default: module.OwnerPropertiesPage })));
const OwnerPropertyDetailsPage = lazy(() => import('./features/properties/OwnerPropertyDetailsPage').then((module) => ({ default: module.OwnerPropertyDetailsPage })));
const OwnerPropertyModulePage = lazy(() => import('./features/properties/OwnerPropertyModulePage').then((module) => ({ default: module.OwnerPropertyModulePage })));
const OwnerPropertyEditPage = lazy(() => import('./features/properties/OwnerPropertyEditPage').then((module) => ({ default: module.OwnerPropertyEditPage })));
const AdminPropertiesPage = lazy(() => import('./features/properties/AdminPropertiesPage').then((module) => ({ default: module.AdminPropertiesPage })));

const OwnerCustomizeDashboardPage = lazy(() => import('./pages/owner/OwnerFeaturePages').then((module) => ({ default: module.OwnerCustomizeDashboardPage })));

const OnboardingDetailPage = lazy(() => import('./features/onboarding/OnboardingPages').then((module) => ({ default: module.OnboardingDetailPage })));
const SecureTenantDocumentPage = lazy(() => import('./features/onboarding/SecureTenantDocumentPage').then(module => ({default:module.SecureTenantDocumentPage})));
const TenantClaimStayPage = lazy(() => import('./features/onboarding/OnboardingPages').then((module) => ({ default: module.TenantClaimStayPage })));
const TenantStayHistoryPage = lazy(() => import('./features/checkout/TenantStayHistoryPage').then((module) => ({ default: module.TenantStayHistoryPage })));
const TenantReviewsPage = lazy(() => import('./features/reviews/TenantReviewsPage').then((module) => ({ default: module.TenantReviewsPage })));
const TenantReviewComposerPage = lazy(() => import('./features/reviews/TenantReviewComposerPage').then((module) => ({ default: module.TenantReviewComposerPage })));
const AdminReviewModerationPage = lazy(() => import('./features/reviews/AdminReviewModerationPage').then((module) => ({ default: module.AdminReviewModerationPage })));

const pendingEntryIntent = hasPendingEntryIntent();
export default function App() {
  return (
    <AuthProvider>
      <NativeNotificationProvider>
        <ThemeProvider>
          <LocationProvider>
          <HashRouter>
          <TenantNavigationTracker/>
          <NotificationSoundDiagnostics />
          <Suspense fallback={<div role="status" className="min-h-40 p-6 text-sm text-[#64748B]">Loading page…</div>}>
          <Routes>
            {/* Public Routes */}
            <Route path="/" element={<WelcomePage skipProfilePicker={pendingEntryIntent} />} />
            <Route path="/discover" element={<LazyPGFinderProvider><LandingPage /></LazyPGFinderProvider>} />
            <Route path="/auth" element={<AuthPage />} />
            <Route path="/select-profile" element={<RememberedProfilesPage />} />
            <Route path="/register" element={<AuthPage />} />
            <Route path="/forgot-password" element={<AuthPage />} />
            <Route path="/join/:propertyId" element={<LazyPGFinderProvider><JoinPropertyPage /></LazyPGFinderProvider>} />
            <Route path="/join-pg/:token" element={<PropertyQrLandingPage />} />
            <Route path="/visitor-request/:requestId" element={<VisitorRequestPage />} />
            <Route path="/visitor-pass-present/:credential" element={<VisitorPassPresentation />} />

            {/* Tenant Dashboard */}
            <Route path="/tenant" element={<RequireRole role="TENANT"><LazyPGFinderProvider><TenantLayout /></LazyPGFinderProvider></RequireRole>}>
              <Route index element={<Navigate to="home" replace />} />
              <Route path="home" element={<TenantHomePage />} />
              <Route path="join" element={<TenantJoinPgPage />} />
              <Route path="explore" element={<EventsExplore />} />
              <Route path="explore/:propertyId" element={<TenantPgDetailsPage />} />
              <Route path="events" element={<ConnectEventsPage />} />
              <Route path="local" element={<LocalServicesPage />} />
              <Route path="my-pg" element={<TenantMyPgPage />} />
              <Route path="security-deposit/:stayId" element={<SecurityDepositDetailsPage tenant />} />
              <Route path="food-menu" element={<TenantFoodMenuPage />} />
              <Route path="rent" element={<TenantRentPage />} />
              <Route path="complaints" element={<TenantComplaintsPage />} />
              <Route path="notices" element={<TenantNoticeStream />} />
              <Route path="parcels" element={<TenantParcelsPage />} />
              <Route path="parcels/:recordId" element={<TenantParcelsPage />} />
              <Route path="visitors" element={<TenantVisitorsPage />} />
              <Route path="visitors/:recordId" element={<TenantVisitorsPage />} />
              <Route path="visitors/:recordId/pass" element={<TenantVisitorsPage />} />
              <Route path="documents" element={<TenantDocumentsRoute />} />
              <Route path="pg-rules" element={<TenantRulesPage />} />
              <Route path="expenses" element={<TenantExpensesPage />} />
              <Route path="profile" element={<TenantAccountPage />} />
              <Route path="account-preferences" element={<TenantProfilePage />} />
              <Route path="connect" element={<ConnectEventsPage heading="Connects" subtitle="Startup Events & Community" />} />
              <Route path="settings" element={<TenantSettingsPage />} />
              <Route path="language" element={<TenantLanguagePage />} />
              <Route path="edit-profile" element={<TenantEditProfilePage />} />
              <Route path="notifications" element={<TenantNotificationsPage />} />
              <Route path="requests" element={<TenantRequestsPage />} />
              <Route path="requests/transfers/:requestId" element={<TransferRequestDetail />} />
              <Route path="requests/stay-conversion" element={<StayTypeConversionRequestsPage owner={false} />} />
              <Route path="requests/stay-conversion/:requestId" element={<StayTypeConversionDetailPage owner={false} />} />
              <Route path="requests/:onboardingId" element={<OnboardingDetailPage owner={false} />} />
              <Route path="claim-stay" element={<TenantClaimStayPage />} />
              <Route path="stay-history" element={<TenantStayHistoryPage />} />
              <Route path="reviews" element={<TenantReviewsPage />} />
              <Route path="reviews/:propertyId" element={<TenantReviewComposerPage />} />
              <Route path="rewards" element={<TenantRewardsPage />} />
              <Route path="support" element={<TenantSupportPage />} />
              <Route path="maintenance" element={<Navigate to="/tenant/complaints?category=Room%20Maintenance" replace />} />
              <Route path="referrals" element={<ReferralPage role="TENANT" />} />
              <Route path="more" element={<MorePage role="TENANT" />} />
              <Route path="visitor-pass" element={<TenantVisitorsPage />} />
            </Route>

            {/* PG Owner Dashboard */}
            <Route path="/owner" element={<RequireRole role="PG_OWNER"><LazyPGFinderProvider><DashboardShell role="PG_OWNER" /></LazyPGFinderProvider></RequireRole>}>
              <Route index element={<Navigate to="dashboard" replace />} />
              <Route path="dashboard" element={<OwnerDashboardPage />} />
              <Route path="customize-dashboard" element={<OwnerCustomizeDashboardPage />} />
              <Route path="properties" element={<OwnerPropertiesPage />} />
              <Route path="properties/:propertyId/modules/:section" element={<OwnerPropertyModulePage />} />
              <Route path="properties/:propertyId/edit" element={<OwnerPropertyEditPage />} />
              <Route path="properties/:propertyId" element={<OwnerPropertyDetailsPage />} />
              <Route path="vacancies" element={<OwnerManageBedsPage />} />
              <Route path="floors" element={<OwnerManageBedsPage />} />
              <Route path="floors-beds" element={<OwnerManageBedsPage />} />
              <Route path="floors-beds/:propertyId" element={<OwnerManageBedsPage />} />
              <Route path="floors-beds/:propertyId/:floorId" element={<OwnerManageBedsPage />} />
              <Route path="floors-beds/:propertyId/:floorId/:roomId" element={<OwnerManageBedsPage />} />
              <Route path="rooms-beds" element={<Navigate to="/owner/floors-beds" replace />} />
              <Route path="tenants" element={<OwnerTenantsPage />} />
              <Route path="tenants/:onboardingId" element={<OnboardingDetailPage owner />} />
              <Route path="tenants/:onboardingId/documents/:documentId" element={<SecureTenantDocumentPage />} />
              <Route path="tenant-transfers" element={<TransferRequests owner />} />
              <Route path="tenant-transfers/:requestId" element={<TransferRequestDetail owner />} />
              <Route path="stay-conversions" element={<StayTypeConversionRequestsPage owner />} />
              <Route path="stay-conversions/:requestId" element={<StayTypeConversionDetailPage owner />} />
              <Route path="tenant-onboarding" element={<OwnerTenantManagementPage />} />
              <Route path="tenant-onboarding/add" element={<OwnerTenantManagementPage />} />
              <Route path="tenant-onboarding/:onboardingId" element={<OwnerTenantDetailPage />} />
              <Route path="finance" element={<OwnerFinancePage />} />
              <Route path="security-deposits" element={<SecurityDepositsPage />} />
              <Route path="security-deposits/:stayId" element={<SecurityDepositDetailsPage />} />
              <Route path="payment-history" element={<OwnerPaymentHistoryPage />} />
              <Route path="rent/tenants/:stayId" element={<RentTenantDetailsPage />} />
              <Route path="expenses" element={<OwnerFinancePage />} />
              <Route path="maintenance" element={<OwnerMaintenancePage />} />
              <Route path="rules" element={<OwnerMaintenancePage />} />
              <Route path="tracking" element={<Navigate to="/owner/tracking-analytics" replace />} />
              <Route path="reports" element={<Navigate to="/owner/tracking-analytics?tab=reports" replace />} />
              <Route path="tracking-analytics" element={<TrackingAnalyticsPage />} />
              <Route path="reviews" element={<OwnerReviewsPage />} />
              <Route path="profile" element={<OwnerProfilePage />} />
              <Route path="referrals" element={<ReferralPage role="PG_OWNER" />} />
              <Route path="explore" element={<EventsExplore />} />
              <Route path="events" element={<ConnectEventsPage />} />
              <Route path="local" element={<LocalServicesPage />} />
              <Route path="more" element={<OwnerMoreRoute />} />
              <Route path="visitor-management" element={<OwnerVisitorManagementPage />} />
              <Route path="parcels" element={<OwnerParcelsPage />} />
              <Route path="parcels/:recordId" element={<OwnerParcelsPage />} />
              <Route path="visitors" element={<OwnerVisitorsPage />} />
              <Route path="visitors/:recordId" element={<OwnerVisitorsPage />} />
            </Route>

            {/* Super Admin Dashboard */}
            <Route path="/admin" element={<RequireRole role="SUPER_ADMIN" superAdminOnly><LazyPGFinderProvider><DashboardShell role="SUPER_ADMIN" /></LazyPGFinderProvider></RequireRole>}>
              <Route index element={<Navigate to="dashboard" replace />} />
              <Route path="dashboard" element={<AdminDashboardPage />} />
              <Route path="startup-events" element={<AdminStartupEvents />} />
              <Route path="properties" element={<AdminPropertiesPage />} />
              <Route path="approvals" element={<AdminPropertiesPage />} />
              <Route path="locations" element={<AdminPropertiesPage forcedTab="location" />} />
              <Route path="documents" element={<AdminDocumentsPage />} />
              <Route path="users" element={<AdminUsersPage />} />
              <Route path="referrals" element={<AdminReferralManagementPage />} />
              <Route path="invitations" element={<AdminInvitationsPage />} />
              <Route path="subscriptions" element={<AdminSubscriptionsPage />} />
              <Route path="featured" element={<AdminPromotionsPage forcedSection="featured" />} />
              <Route path="local-ads" element={<AdminPromotionsPage forcedSection="local-ads" />} />
              <Route path="notifications" element={<AdminNotificationsPage />} />
              <Route path="support" element={<AdminSupportPage />} />
              <Route path="checkout-disputes" element={<AdminCheckoutDisputesPage />} />
              <Route path="reviews" element={<AdminReviewModerationPage />} />
              <Route path="reviews-ratings" element={<AdminReviewModerationPage />} />
              <Route path="audit" element={<AdminAuditPage />} />
              <Route path="profile" element={<AdminProfilePage />} />
              <Route path="more" element={<AdminMorePage />} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
          </HashRouter>
          </LocationProvider>
        </ThemeProvider>
      </NativeNotificationProvider>
    </AuthProvider>
  );
}
