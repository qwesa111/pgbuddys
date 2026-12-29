import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Geolocation } from '@capacitor/geolocation';
import { ModalSheet } from '../components/ui/Primitives';
import { useAuth } from '../auth/AuthContext';
import { saveLocationPreferences } from '../features/location/locationApi';
import { useLoginLocationSync } from '../features/governance/useLoginLocationSync';

export type LocationPermissionStatus = 'unknown' | 'prompt' | 'granted' | 'denied' | 'unsupported';
export type LocationSource = 'GPS' | 'MANUAL' | 'CAPACITOR';

export interface CurrentLocation {
  latitude: number;
  longitude: number;
  accuracy: number;
  capturedAt: string;
  permissionStatus: LocationPermissionStatus;
  source: LocationSource;
  stale: boolean;
}

interface LocationContextValue {
  loginLocationEnabled: boolean;
  setLoginLocationConsent: (enabled: boolean) => Promise<void>;
  loginLocationNotice: string;
  location: CurrentLocation | null;
  permissionStatus: LocationPermissionStatus;
  loading: boolean;
  error: string | null;
  unsupported: boolean;
  dismissedThisSession: boolean;
  requestLocation: () => Promise<CurrentLocation | null>;
  refreshLocation: () => Promise<CurrentLocation | null>;
  dismissPermissionPrompt: () => void;
  openLocationPrompt: () => void;
  openLocationRequired: () => void;
  closeLocationRequired: () => void;
  locationRequiredOpen: boolean;
  onLocationRequiredEnabled: React.MutableRefObject<(() => void) | null>;
}

const noop = async () => null;
const noopVoid = () => undefined;
const fallbackRef: React.MutableRefObject<(() => void) | null> = { current: null };

const fallbackLocationContext: LocationContextValue = {
  loginLocationEnabled: false, setLoginLocationConsent: async () => undefined, loginLocationNotice: '',
  location: null,
  permissionStatus: 'unknown',
  loading: false,
  error: null,
  unsupported: false,
  dismissedThisSession: false,
  requestLocation: noop,
  refreshLocation: noop,
  dismissPermissionPrompt: noopVoid,
  openLocationPrompt: noopVoid,
  openLocationRequired: noopVoid,
  closeLocationRequired: noopVoid,
  locationRequiredOpen: false,
  onLocationRequiredEnabled: fallbackRef,
};

const LocationContext = createContext<LocationContextValue>(fallbackLocationContext);
const FRESHNESS_MS = 10 * 60 * 1000;

export const LocationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, role, profile } = useAuth();
  const loginLocation = useLoginLocationSync();
  const [nearbyChoice, setNearbyChoice] = useState(true);
  const [loginChoice, setLoginChoice] = useState(false);
  const userId = user?.id;
  const [location, setLocation] = useState<CurrentLocation | null>(null);
  const [permissionStatus, setPermissionStatus] = useState<LocationPermissionStatus>('unknown');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const [locationRequiredOpen, setLocationRequiredOpen] = useState(false);
  const [notificationFlowReady, setNotificationFlowReady] = useState(false);
  const dismissedThisSession = useRef(false);
  const [dismissedVersion, setDismissedVersion] = useState(0);
  const onLocationRequiredEnabled = useRef<(() => void) | null>(null);

  useEffect(() => {
    const refreshNotificationFlow = (event?: Event) => {
      const eventUserId = (event as CustomEvent<{ userId?: string }> | undefined)?.detail?.userId;
      if (eventUserId && eventUserId !== user?.id) return;
      try {
        setNotificationFlowReady(Boolean(user?.id
          && localStorage.getItem(`pgbuddy.notification-flow-complete:${user.id}`) === '1'));
      } catch {
        setNotificationFlowReady(true);
      }
    };
    refreshNotificationFlow();
    window.addEventListener('pgbuddy:notification-flow-complete', refreshNotificationFlow);
    return () => window.removeEventListener('pgbuddy:notification-flow-complete', refreshNotificationFlow);
  }, [user?.id]);

  const checkPermission = useCallback(async () => {
    if (Capacitor.isNativePlatform()) {
      try {
        const result = await Geolocation.checkPermissions();
        const status = result.location === 'granted' ? 'granted'
          : result.location === 'prompt' || result.location === 'prompt-with-rationale' ? 'prompt'
          : 'denied';
        setUnsupported(false);
        setPermissionStatus(status);
        return status;
      } catch {
        setUnsupported(true);
        setPermissionStatus('unsupported');
        return 'unsupported';
      }
    }
    if (!navigator.geolocation) {
      setUnsupported(true);
      setPermissionStatus('unsupported');
      return 'unsupported' as LocationPermissionStatus;
    }
    setUnsupported(false);
    if ('permissions' in navigator && navigator.permissions?.query) {
      try {
        const result = await navigator.permissions.query({ name: 'geolocation' });
        const status = result.state === 'prompt' ? 'prompt' : result.state === 'granted' ? 'granted' : 'denied';
        setPermissionStatus(status);
        return status;
      } catch {
        // Browser does not expose a usable permission state.
      }
    }
    return 'unknown' as LocationPermissionStatus;
  }, []);

  useEffect(() => {
    void checkPermission();
  }, [checkPermission]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let remove: (() => void) | undefined;
    void App.addListener('appStateChange', (state) => {
      if (state.isActive) void checkPermission();
    }).then((handle) => {
      remove = () => { void handle.remove(); };
    });
    return () => { remove?.(); };
  }, [checkPermission]);

  useEffect(() => {
    dismissedThisSession.current = false;
    setDismissedVersion((value) => value + 1);
    setPromptOpen(false);
    setLocation(null);
  }, [user?.id]);

  useEffect(() => {
    if (!userId || permissionStatus === 'unknown') return;
    let active = true;
    const persistedStatus = permissionStatus.toUpperCase() as 'PROMPT' | 'GRANTED' | 'DENIED' | 'UNSUPPORTED';
    void saveLocationPreferences({ permissionStatus: persistedStatus }).catch((reason: unknown) => {
      if (active) {
        const message = reason instanceof Error ? reason.message : 'Location preference could not be saved.';
        setError(message);
      }
    });
    return () => { active = false; };
  }, [userId, permissionStatus]);

  useEffect(() => {
    if (!user || !notificationFlowReady || !['PG_OWNER', 'TENANT'].includes(role || '') || profile?.registration_status !== 'COMPLETED' || dismissedThisSession.current) return;
    try {
      if (['1', '2'].includes(localStorage.getItem(`pgbuddy-location-prompted:${user.id}`) || '')) return;
    } catch { return; }
    setPromptOpen(true);
  }, [notificationFlowReady, role, user?.id, profile?.registration_status]);

  const requestLocation = useCallback(async (forceFresh = false): Promise<CurrentLocation | null> => {
    if (Capacitor.isNativePlatform()) {
      setLoading(true);
      setError(null);
      try {
        const permission = await Geolocation.requestPermissions();
        if (permission.location !== 'granted') {
          setPermissionStatus('denied');
          setError('Location permission was denied. Enable it from device settings or search manually.');
          return null;
        }
        const position = await Geolocation.getCurrentPosition({
          enableHighAccuracy: true,
          timeout: 15000,
          maximumAge: forceFresh ? 0 : FRESHNESS_MS,
        });
        const next: CurrentLocation = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          capturedAt: new Date(position.timestamp || Date.now()).toISOString(),
          permissionStatus: 'granted',
          source: 'CAPACITOR',
          stale: false,
        };
        setLocation(next);
        setPermissionStatus('granted');
        setLocationRequiredOpen(false);
        onLocationRequiredEnabled.current?.();
        return next;
      } catch (reason) {
        setPermissionStatus('denied');
        setError(reason instanceof Error ? reason.message : 'Unable to retrieve your location.');
        return null;
      } finally {
        setLoading(false);
      }
    }
    if (!navigator.geolocation) {
      setUnsupported(true);
      setPermissionStatus('unsupported');
      setError('Location services are not supported by this browser.');
      return null;
    }
    setLoading(true);
    setError(null);
    try {
      const position = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 15000,
          maximumAge: forceFresh ? 0 : FRESHNESS_MS,
        });
      });
      const capturedAt = new Date(position.timestamp || Date.now()).toISOString();
      const next: CurrentLocation = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy,
        capturedAt,
        permissionStatus: 'granted',
        source: 'GPS',
        stale: false,
      };
      setLocation(next);
      setPermissionStatus('granted');
      setLocationRequiredOpen(false);
      onLocationRequiredEnabled.current?.();
      return next;
    } catch (reason) {
      const geoError = reason as GeolocationPositionError;
      if (geoError.code === geoError.PERMISSION_DENIED) {
        setLocation(null);
        setPermissionStatus('denied');
        setError('Location permission was denied. Enable it from browser or device settings, or search manually.');
      } else if (geoError.code === geoError.TIMEOUT) {
        setError('The location request timed out. Retry or search manually.');
      } else if (geoError.code === geoError.POSITION_UNAVAILABLE) {
        setError('Location is unavailable. Check device GPS settings or search manually.');
      } else {
        setError('Unable to retrieve your location. Retry or search manually.');
      }
      return null;
    } finally {
      setLoading(false);
    }
  }, [user]);

  const refreshLocation = useCallback(async () => {
    return requestLocation(true);
  }, [requestLocation]);

  const dismissPermissionPrompt = useCallback(() => {
    dismissedThisSession.current = true;
    try { if (userId) localStorage.setItem(`pgbuddy-location-prompted:${userId}`, '2'); } catch { /* Session dismissal still applies. */ }
    setDismissedVersion((value) => value + 1);
    setPromptOpen(false);
  }, [userId]);

  const openLocationPrompt = useCallback(() => {
    setLoginChoice(loginLocation.enabled);
    setPromptOpen(true);
  }, [loginLocation.enabled]);

  const openLocationRequired = useCallback(() => setLocationRequiredOpen(true), []);
  const closeLocationRequired = useCallback(() => setLocationRequiredOpen(false), []);
  const openSettings = useCallback(() => {
    if (!Capacitor.isNativePlatform()) return;
    setError('Open Android Settings → Apps → PG Buddy → Permissions → Location. Choose “Allow only while using the app”, then return to PG Buddy. Menu names may vary by device.');
  }, []);

  const value = useMemo<LocationContextValue>(() => ({
    loginLocationEnabled: loginLocation.enabled, setLoginLocationConsent: loginLocation.setConsent, loginLocationNotice: loginLocation.notice,
    location,
    permissionStatus,
    loading,
    error,
    unsupported,
    dismissedThisSession: dismissedVersion >= 0 && dismissedThisSession.current,
    requestLocation,
    refreshLocation,
    dismissPermissionPrompt,
    openLocationPrompt,
    openLocationRequired,
    closeLocationRequired,
    locationRequiredOpen,
    onLocationRequiredEnabled,
  }), [loginLocation.enabled, loginLocation.setConsent, loginLocation.notice, location, permissionStatus, loading, error, unsupported, dismissedVersion, requestLocation, refreshLocation, dismissPermissionPrompt, openLocationPrompt, openLocationRequired, closeLocationRequired, locationRequiredOpen]);

  return (
    <LocationContext.Provider value={value}>
      {children}
      <ModalSheet open={promptOpen} onClose={dismissPermissionPrompt} title="Enable Location Access" subtitle="Allow location access to discover nearby PGs and local services. Separately, you can include an approximate area in your login security history.">
        <div className="mb-4 space-y-3 text-sm">
          <label className="flex gap-2"><input type="checkbox" checked={nearbyChoice} onChange={e => setNearbyChoice(e.target.checked)} className="accent-emerald-700"/>Nearby-service location access</label>
          <label className="flex gap-2"><input type="checkbox" checked={loginChoice} onChange={e => setLoginChoice(e.target.checked)} className="accent-emerald-700"/>Record approximate login location for security history</label>
          <p className="text-xs text-slate-500">Login areas are client-reported, visible to authorized administrators and retained for up to 30 days. They are not proof of physical presence. No background tracking. Change these choices in Location privacy settings.</p>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => { dismissPermissionPrompt(); void loginLocation.setConsent(false); }} className="min-h-11 rounded-xl border px-4 text-sm font-semibold">Not Now</button>
          <button type="button" onClick={() => { dismissPermissionPrompt(); void (async () => { if (nearbyChoice) await requestLocation(); await loginLocation.setConsent(loginChoice); })(); }} className="min-h-11 rounded-xl bg-[#047857] px-4 text-sm font-semibold text-white">Allow Location</button>
        </div>
      </ModalSheet>
      <ModalSheet open={locationRequiredOpen} onClose={closeLocationRequired} title="Turn On Location" subtitle="Enable your location to discover PGs and local services within 5 km of your current location.">
        {error && <p role="alert" className="mb-3 text-sm text-red-600">{error}</p>}
        {permissionStatus === 'denied' && <p className="mb-3 text-sm text-[#64748B]">To enable location, open this browser or device settings and allow location access for PG Buddy.</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={closeLocationRequired} className="min-h-11 rounded-xl border border-[#E2E8F0] px-4 text-sm font-semibold">Cancel</button>
          <button type="button" onClick={() => { closeLocationRequired(); window.dispatchEvent(new CustomEvent('pgbuddy-search-manual')); }} className="min-h-11 rounded-xl border border-[#047857] px-4 text-sm font-semibold text-[#047857]">Search Manually</button>
          {permissionStatus === 'denied' && Capacitor.isNativePlatform() && (
            <button type="button" onClick={openSettings} className="min-h-11 rounded-xl border border-[#047857] px-4 text-sm font-semibold text-[#047857]">How to change settings</button>
          )}
          <button type="button" disabled={loading || unsupported} onClick={() => void requestLocation()} className="min-h-11 rounded-xl bg-[#047857] px-4 text-sm font-semibold text-white disabled:opacity-60">
            {loading ? 'Retrieving location…' : 'Turn On Location'}
          </button>
        </div>
      </ModalSheet>
    </LocationContext.Provider>
  );
};

export function useLocation(): LocationContextValue {
  return useContext(LocationContext);
}
