import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Gift, ChevronRight, LogOut, ShieldCheck } from 'lucide-react';
import { usePGFinder } from '../../context/PGFinderContext';
import { StatusText, ThemeSwitch } from '../../components/ui/Primitives';
import { useTenantLanguage } from '../../utils/tenantI18n';
import { supabase } from '../../lib/supabase';
import { NotificationPermissionSettings } from '../../features/notifications/NotificationPermissionSettings';
import { useAuth } from '../../auth/AuthContext';

export const TenantProfilePage: React.FC = () => {
  const { language, setLanguage } = useTenantLanguage();
  const {
    currentUser,
    stays,
    properties,
    savedPropertyIds,
    savedEventIds,
    events,
    locationRequests,
    tenantRespondLocationRequest,
    autoImportConfirmedRent,
    setAutoImportConfirmedRent,
    supportTickets,
    createSupportTicket,
    logout,
  } = usePGFinder();
  const navigate = useNavigate();
  const auth = useAuth();
  const [logoutError, setLogoutError] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);

  const [rentReminders, setRentReminders] = useState(true);
  const [eventAlerts, setEventAlerts] = useState(true);
  const [pushEnabled, setPushEnabled] = useState(true);
  const [transactionalEnabled, setTransactionalEnabled] = useState(true);
  const [announcementsEnabled, setAnnouncementsEnabled] = useState(true);
  const [promoEnabled, setPromoEnabled] = useState(false);
  const [subject, setSubject] = useState('');
  const [ticketSent, setTicketSent] = useState(false);

  useEffect(() => {
    let active = true;
    if (!currentUser?.id) return () => { active = false; };
    void supabase.from('notification_preferences')
      .select('push_enabled,transactional_enabled,announcements_enabled,rent_reminders_enabled,startup_events_enabled,promotional_enabled')
      .eq('user_id', currentUser.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          console.warn('Notification preferences could not be loaded.');
          return;
        }
        if (!data) return;
        setPushEnabled(data.push_enabled);
        setTransactionalEnabled(data.transactional_enabled);
        setAnnouncementsEnabled(data.announcements_enabled);
        setRentReminders(data.rent_reminders_enabled);
        setEventAlerts(data.startup_events_enabled);
        setPromoEnabled(data.promotional_enabled);
      });
    return () => { active = false; };
  }, [currentUser?.id]);

  const myStays = stays.filter((s) => s.tenantId === currentUser?.id);
  const myLocationRequests = locationRequests.filter((l) => l.tenantId === currentUser?.id);
  const myTickets = supportTickets.filter((t) => t.userId === currentUser?.id);
  const savedPgs = properties.filter((p) => savedPropertyIds.includes(p.id));
  const savePushPreferences = async (patch: {
    pushEnabled?: boolean;
    transactionalEnabled?: boolean;
    announcementsEnabled?: boolean;
    rentReminders?: boolean;
    eventAlerts?: boolean;
    promotionalEnabled?: boolean;
  }) => {
    const next = {
      pushEnabled: patch.pushEnabled ?? pushEnabled,
      transactionalEnabled: patch.transactionalEnabled ?? transactionalEnabled,
      announcementsEnabled: patch.announcementsEnabled ?? announcementsEnabled,
      rentReminders: patch.rentReminders ?? rentReminders,
      eventAlerts: patch.eventAlerts ?? eventAlerts,
      promotionalEnabled: patch.promotionalEnabled ?? promoEnabled,
    };

    setPushEnabled(next.pushEnabled);
    setTransactionalEnabled(next.transactionalEnabled);
    setAnnouncementsEnabled(next.announcementsEnabled);
    setRentReminders(next.rentReminders);
    setEventAlerts(next.eventAlerts);
    setPromoEnabled(next.promotionalEnabled);
    await supabase.rpc('notification_update_preferences_v1', {
      p_push_enabled: next.pushEnabled,
      p_in_app_enabled: true,
      p_transactional_enabled: next.transactionalEnabled,
      p_announcements_enabled: next.announcementsEnabled,
      p_rent_reminders_enabled: next.rentReminders,
      p_startup_events_enabled: next.eventAlerts,
      p_promotional_enabled: next.promotionalEnabled,
    });
  };
  const savedEvts = events.filter((e) => savedEventIds.includes(e.id));

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-bold font-display">Profile &amp; Settings</h1>

      <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#374151] bg-white dark:bg-[#111827] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-full bg-[#047857]/15 dark:bg-[#34D399]/15 text-[#047857] dark:text-[#34D399] font-bold flex items-center justify-center">
            {currentUser?.avatarInitials || 'AS'}
          </div>

          <button
            type="button"
            onClick={() => navigate('/tenant/referrals')}
            className="pg-card-interactive flex w-full items-center justify-between rounded-2xl border border-[#E2E8F0] bg-white p-4 text-left dark:border-[#374151] dark:bg-[#111827]"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#047857]/10 text-[#047857] dark:bg-[#34D399]/10 dark:text-[#34D399]">
                <Gift className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-semibold">Refer &amp; Earn</div>
                <div className="text-xs text-[#64748B] dark:text-[#9CA3AF]">Invite friends and grow your referral rewards.</div>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#64748B]" />
          </button>
          <div>
            <div className="text-base font-semibold">{currentUser?.name}</div>
            <div className="text-xs text-[#64748B] dark:text-[#9CA3AF]">
              {currentUser?.email} · {currentUser?.mobile} · {currentUser?.city}
            </div>
          </div>
        </div>
        <button
          type="button"
          disabled={loggingOut}
          onClick={async () => {
            setLoggingOut(true); setLogoutError('');
            try {
              if (auth.user) {
                const result = await auth.signOutWithResult();
                if (!result.localSessionRemoved) { setLogoutError(result.message || 'Could not confirm sign out.'); return; }
                navigate('/auth', { replace: true, state: { normalLogin: true, logoutNotice: result.message } });
              } else { await logout(); navigate('/auth'); }
            } catch { setLogoutError('Could not sign out. Please retry.'); }
            finally { setLoggingOut(false); }
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#374151] text-xs font-semibold text-[#DC2626] dark:text-[#F87171] hover:bg-slate-50 dark:hover:bg-slate-800 self-start"
        >
          <LogOut className="w-3.5 h-3.5" /> Logout
        </button>
        {logoutError && <p role="alert" className="text-xs text-red-600">{logoutError}</p>}
      </div>

      {myLocationRequests.length > 0 && (
        <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#374151] bg-white dark:bg-[#111827] p-4 space-y-2.5 text-xs">
          <h2 className="text-sm font-semibold">Safety &amp; Handover Location Sharing Requests (Voluntary Consent)</h2>
          <p className="text-[#64748B] dark:text-[#9CA3AF]">
            PG Finder never tracks your background location. Only requests approved by Super Admin appear here for your explicit permission.
          </p>
          {myLocationRequests.map((lr) => (
            <div key={lr.id} className="p-3 rounded-xl border border-[#E2E8F0] dark:border-[#374151] flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold">
                  {lr.ownerName} · {lr.category}
                </div>
                <div className="text-[#64748B]">
                  {lr.reason} ({lr.requestedDurationHours}h window)
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusText status={lr.status} />
                {lr.status === 'Awaiting Tenant Permission' && (
                  <>
                    <button
                      type="button"
                      onClick={() => tenantRespondLocationRequest(lr.id, 'Voluntarily Shared')}
                      className="px-3 py-1.5 rounded-lg bg-[#047857] text-white font-semibold"
                    >
                      Accept &amp; Share Location
                    </button>
                    <button
                      type="button"
                      onClick={() => tenantRespondLocationRequest(lr.id, 'Declined by Tenant')}
                      className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#374151] text-[#DC2626] font-semibold"
                    >
                      Decline
                    </button>
                  </>
                )}
                {lr.status === 'Voluntarily Shared' && (
                  <button
                    type="button"
                    onClick={() => tenantRespondLocationRequest(lr.id, 'Revoked')}
                    className="px-3 py-1.5 rounded-lg border border-[#DC2626] text-[#DC2626] font-semibold"
                  >
                    Revoke Access
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#374151] bg-white dark:bg-[#111827] p-4 space-y-3">
          <h2 className="text-sm font-semibold">Preferences &amp; Privacy</h2>
          <NotificationPermissionSettings />
          <div className="flex items-center justify-between text-xs py-1.5 border-b border-[#E2E8F0] dark:border-[#374151]">
            <span>App Language</span>
            <select
              value={language}
              onChange={(event) => setLanguage(event.target.value as 'en' | 'hi' | 'te')}
              aria-label="App language"
              className="h-9 rounded-lg border border-[#E2E8F0] bg-white px-3 dark:border-[#374151] dark:bg-[#111827]"
            >
              <option value="en">English</option>
              <option value="hi">हिन्दी</option>
              <option value="te">తెలుగు</option>
            </select>
          </div>
          <div className="flex items-center justify-between text-xs py-1.5 border-b border-[#E2E8F0] dark:border-[#374151]">
            <span>Appearance Theme</span>
            <ThemeSwitch />
          </div>
          <label className="flex items-center justify-between text-xs py-1.5 border-b border-[#E2E8F0] dark:border-[#374151]">
            <span>Native push notifications</span>
            <input type="checkbox" checked={pushEnabled} onChange={(e)=>void savePushPreferences({pushEnabled:e.target.checked})} className="accent-[#047857]" />
          </label>
          <label className="flex items-center justify-between text-xs py-1.5 border-b border-[#E2E8F0] dark:border-[#374151]">
            <span>Transactional alerts</span>
            <input type="checkbox" checked={transactionalEnabled} onChange={(e)=>void savePushPreferences({transactionalEnabled:e.target.checked})} className="accent-[#047857]" />
          </label>
          <label className="flex items-center justify-between text-xs py-1.5 border-b border-[#E2E8F0] dark:border-[#374151]">
            <span>Announcements</span>
            <input type="checkbox" checked={announcementsEnabled} onChange={(e)=>void savePushPreferences({announcementsEnabled:e.target.checked})} className="accent-[#047857]" />
          </label>
          <label className="flex items-center justify-between text-xs py-1.5 border-b border-[#E2E8F0] dark:border-[#374151]">
            <span>Import confirmed rent to personal expense tracker</span>
            <input
              type="checkbox"
              checked={autoImportConfirmedRent}
              onChange={(e) => setAutoImportConfirmedRent(e.target.checked)}
              className="accent-[#047857]"
            />
          </label>
          <label className="flex items-center justify-between text-xs py-1.5 border-b border-[#E2E8F0] dark:border-[#374151]">
            <span>Rent due reminders</span>
            <input
              type="checkbox"
              checked={rentReminders}
              onChange={(e) => void savePushPreferences({ rentReminders: e.target.checked })}
              className="accent-[#047857]"
            />
          </label>
          <label className="flex items-center justify-between text-xs py-1.5">
            <span>Startup event notifications</span>
            <input
              type="checkbox"
              checked={eventAlerts}
              onChange={(e) => void savePushPreferences({ eventAlerts: e.target.checked })}
              className="accent-[#047857]"
            />
          </label>
          <label className="flex items-center justify-between text-xs py-1.5">
            <span>Promotional notifications (opt-in)</span>
            <input type="checkbox" checked={promoEnabled} onChange={(e)=>void savePushPreferences({promotionalEnabled:e.target.checked})} className="accent-[#047857]" />
          </label>
          <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#1F2937]/60 text-xs text-[#64748B] dark:text-[#9CA3AF] flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-[#047857] dark:text-[#34D399] shrink-0 mt-0.5" />
            <span>
              Data minimization active: Aadhaar copies are not required by default, and users under 18 require verified guardian consent for stay agreements.
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#374151] bg-white dark:bg-[#111827] p-4 space-y-3">
          <h2 className="text-sm font-semibold">Stay History, Saved PGs &amp; Events</h2>
          <div className="space-y-2 text-xs">
            {myStays.map((s) => {
              const p = properties.find((x) => x.id === s.propertyId);
              return (
                <div key={s.id} className="p-2.5 rounded-xl border border-[#E2E8F0] dark:border-[#374151] flex items-center justify-between">
                  <div>
                    <div className="font-semibold">{p?.name}</div>
                    <div className="text-[#64748B]">Joined {s.joiningDate}</div>
                  </div>
                  <StatusText status={s.status} />
                </div>
              );
            })}
            <div className="text-[#64748B] dark:text-[#9CA3AF] pt-1">
              Saved PGs: {savedPgs.map((p) => p.name).join(', ') || 'None'}
            </div>
            <div className="text-[#64748B] dark:text-[#9CA3AF]">
              Bookmarked Events: {savedEvts.map((e) => e.title).join(', ') || 'None'}
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!subject.trim() || !currentUser) return;
              createSupportTicket({
                userId: currentUser.id,
                userName: currentUser.name,
                userRole: currentUser.role,
                category: 'Account',
                subject: subject.trim(),
                priority: 'Medium',
              });
              setSubject('');
              setTicketSent(true);
            }}
            className="pt-3 border-t border-[#E2E8F0] dark:border-[#374151] space-y-2"
          >
            <div className="text-xs font-semibold">Help &amp; Support</div>
            <div className="flex gap-2">
              <input
                type="text"
                value={subject}
                onChange={(e) => {
                  setSubject(e.target.value);
                  setTicketSent(false);
                }}
                placeholder="Describe an issue for PG Finder Support..."
                className="flex-1 h-9 px-3 rounded-xl border border-[#E2E8F0] dark:border-[#374151] bg-[#F8FAFC] dark:bg-[#1F2937] text-xs"
              />
              <button type="submit" className="px-3.5 h-9 rounded-xl bg-[#047857] text-white text-xs font-semibold">
                Submit
              </button>
            </div>
            {ticketSent && <p className="text-xs text-[#059669]">Support ticket logged for Super Admin review.</p>}
            {myTickets.length > 0 && (
              <div className="space-y-1.5 pt-2">
                {myTickets.map((t) => (
                  <div key={t.id} className="p-2.5 rounded-xl border border-[#E2E8F0] dark:border-[#374151] text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold truncate">{t.subject}</span>
                      <StatusText status={t.status} />
                    </div>
                    <div className="text-[#64748B] dark:text-[#9CA3AF]">Latest reply: {t.lastReply}</div>
                  </div>
                ))}
              </div>
            )}
          </form>
        </div>
      </div>
    </div>
  );
};
