import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import { App } from '@capacitor/app';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { PushNotifications, type Token } from '@capacitor/push-notifications';
import { useAuth } from '../../auth/AuthContext';
import { supabase } from '../../lib/supabase';
import {
  deleteToken,
  getWebMessaging,
  getWebMessagingToken,
  isFirebaseWebConfigured,
  isSupported,
  onMessage,
} from './firebaseWeb';

const INSTALLATION_KEY = 'pgbuddy.push.installationId';
const INSTALLATION_SECRET_KEY = 'pgbuddy.push.installationSecret';
const PENDING_NOTIFICATION_KEY = 'pgbuddy.pending.notification';
const SUPPORTED_ROLES = new Set(['TENANT', 'PG_OWNER', 'SUPER_ADMIN']);
const NOTICE_CHANNEL_ID = 'pgbuddy_notices_v1';
const NOTIFICATION_FLOW_KEY = 'pgbuddy.notification-flow-complete:';
const PERMISSION_ASKED_KEY = 'pgbuddy.push.permissionAsked:';

type AuthSnapshot = { userId: string | null; role: string | null; loading: boolean; epoch: number };
type NotificationPermissionStatus = 'checking' | 'granted' | 'denied' | 'prompt' | 'unsupported';
type NotificationLogoutPreparation = { userId: string; prepare?: () => Promise<void> };
type NotificationPermissionContextValue = {
  enableNotifications: () => Promise<void>;
  permissionStatus: NotificationPermissionStatus;
  permissionMessage: string;
};

const NotificationPermissionContext = createContext<NotificationPermissionContextValue | null>(null);

export function useNotificationPermission(): NotificationPermissionContextValue {
  const context = useContext(NotificationPermissionContext);
  if (!context) throw new Error('useNotificationPermission must be used within NativeNotificationProvider.');
  return context;
}

function randomHex(byteLength: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function getInstallationId(): string {
  const platformPrefix = Capacitor.isNativePlatform() ? 'android-' : 'web-';
  let value = localStorage.getItem(INSTALLATION_KEY);
  if (!value || (!Capacitor.isNativePlatform() && !value.startsWith('web-'))) {
    value = `${platformPrefix}${typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : randomHex(24)}`;
    localStorage.setItem(INSTALLATION_KEY, value);
  }
  return value;
}

function getInstallationSecret(): string {
  let value = localStorage.getItem(INSTALLATION_SECRET_KEY);
  if (!value) {
    value = randomHex(32);
    localStorage.setItem(INSTALLATION_SECRET_KEY, value);
  }
  return value;
}

function userPermissionKey(userId: string): string {
  return `${PERMISSION_ASKED_KEY}${userId}`;
}

function hasPermissionBeenAsked(userId: string): boolean {
  return localStorage.getItem(userPermissionKey(userId)) === '1';
}

function persistPermissionAsked(userId: string): void {
  localStorage.setItem(userPermissionKey(userId), '1');
}

function completeNotificationFlow(userId: string): void {
  localStorage.setItem(`${NOTIFICATION_FLOW_KEY}${userId}`, '1');
  window.dispatchEvent(new CustomEvent('pgbuddy:notification-flow-complete', {
    detail: { userId },
  }));
}

function notificationWasAsked(userId: string): boolean {
  return localStorage.getItem(`${NOTIFICATION_FLOW_KEY}${userId}`) === '1';
}

async function registerDeviceToken(
  token: Token,
  expected: AuthSnapshot,
  isCurrent: () => boolean,
): Promise<void> {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !isCurrent() || sessionData.session?.user.id !== expected.userId) return;
  const { error } = await supabase.rpc('notification_register_device_v2', {
    p_installation_id: getInstallationId(),
    p_installation_secret: getInstallationSecret(),
    p_expected_user_id: expected.userId,
    p_fcm_token: token.value,
    p_permission_status: 'GRANTED',
    p_app_version: null,
  });
  if (error) console.warn('Device notification registration was not confirmed.');
}

async function revokeInstallation(reason: string, expectedUserId: string): Promise<void> {
  try {
    const installationId = localStorage.getItem(INSTALLATION_KEY);
    const installationSecret = localStorage.getItem(INSTALLATION_SECRET_KEY);
    if (!installationId || !installationSecret) return;
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || sessionData.session?.user.id !== expectedUserId) return;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 4000);
    const result = await Promise.resolve(
      supabase.rpc('notification_revoke_device_v2', {
        p_installation_id: installationId,
        p_installation_secret: installationSecret,
        p_expected_user_id: expectedUserId,
        p_reason: reason,
      }).abortSignal(controller.signal),
    ).finally(() => window.clearTimeout(timeoutId));
    if (result.error) console.warn('Device notification revocation was not confirmed.');
  } catch {
    console.warn('Device notification revocation could not be completed.');
  }
}

function notificationIdFrom(value: unknown): string | null {
  if (typeof value !== 'string'
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    return null;
  }
  return value;
}

function claimNotificationAlert(userId: string, notificationId: string): boolean {
  const key = `pgbuddy.push.alerts:${userId}`;
  try {
    const stored = localStorage.getItem(key);
    const ids: string[] = stored ? JSON.parse(stored) as string[] : [];
    if (ids.includes(notificationId)) return false;
    localStorage.setItem(key, JSON.stringify([...ids.slice(-299), notificationId]));
  } catch {
    console.warn('Cross-tab notification deduplication is unavailable.');
  }
  return true;
}

function localNotificationId(id: string): number {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) | 0;
  }
  return Math.abs(hash) || 1;
}

export const NativeNotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, role, profile, loading, profileLoading } = useAuth();
  const authPending = loading || profileLoading;
  const nativeAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  const authSnapshot = useRef<AuthSnapshot>({
    userId: user?.id ?? null,
    role,
    loading: authPending,
    epoch: 0,
  });
  const nativeToken = useRef<string | null>(null);
  const webMessageUnsubscribe = useRef<(() => void) | null>(null);
  const logoutPendingUser = useRef<string | null>(null);
  const seenNotificationIds = useRef(new Set<string>());
  const pendingNotificationId = useRef<string | null>(null);
  const permissionStatusRef = useRef<NotificationPermissionStatus>('checking');
  const nativeHandlers = useRef<{
    handleNotificationAction: (id: string) => void;
    isExpectedCurrent: (snapshot: AuthSnapshot) => boolean;
    refreshNotifications: () => void;
    registerNativeToken: (token: Token, snapshot: AuthSnapshot) => Promise<void>;
    showNotice: (id: string, title: string, body: string) => void;
  }>({
    handleNotificationAction: (_id: string) => undefined,
    isExpectedCurrent: (_snapshot: AuthSnapshot) => false,
    refreshNotifications: () => undefined,
    registerNativeToken: async () => {},
    showNotice: (_id: string, _title: string, _body: string) => undefined,
  });
  const [permissionPrompt, setPermissionPrompt] = useState(false);
  const [permissionStatus, setPermissionStatus] = useState<NotificationPermissionStatus>('checking');
  const [permissionMessage, setPermissionMessage] = useState('');
  const [permissionRevision, setPermissionRevision] = useState(0);
  permissionStatusRef.current = permissionStatus;

  if (authSnapshot.current.userId !== (user?.id ?? null)) {
    authSnapshot.current = {
      userId: user?.id ?? null,
      role,
      loading: authPending,
      epoch: authSnapshot.current.epoch + 1,
    };
    logoutPendingUser.current = null;
    seenNotificationIds.current.clear();
  } else {
    authSnapshot.current = { ...authSnapshot.current, role, loading: authPending };
  }

  const canRegister = useCallback((snapshot: AuthSnapshot) => (
    snapshot.userId !== null && snapshot.role !== null && SUPPORTED_ROLES.has(snapshot.role)
  ), []);

  const isExpectedCurrent = useCallback((expected: AuthSnapshot) => {
    const current = authSnapshot.current;
    return current.userId === expected.userId && current.epoch === expected.epoch
      && !current.loading && logoutPendingUser.current !== expected.userId
      && canRegister(current);
  }, [canRegister]);

  const refreshNotifications = useCallback(() => {
    window.dispatchEvent(new Event('pgbuddy:notifications-refresh'));
  }, []);

  const openNotification = useCallback(async (notificationId: string, expected: AuthSnapshot) => {
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || sessionData.session?.user.id !== expected.userId) return;
    const { data, error } = await supabase.rpc('notification_deep_link_resolve_v1', {
      p_notification_id: notificationId,
    });
    if (error || !data || typeof data !== 'object') return;
    const current = authSnapshot.current;
    const route = (data as { route?: unknown }).route;
    if (current.userId !== expected.userId || current.epoch !== expected.epoch
        || current.loading || !canRegister(current) || typeof route !== 'string'
        || route.length > 300 || !route.startsWith('/') || route.startsWith('//')
        || route.includes('\\') || route.includes('..')) return;
    const allowed =
      (current.role === 'TENANT' && route.startsWith('/tenant/'))
      || (current.role === 'PG_OWNER' && route.startsWith('/owner/'))
      || (current.role === 'SUPER_ADMIN' && route.startsWith('/admin/'));
    if (!allowed) return;
    window.location.hash = `#${route}`;
    const markRead = await supabase.rpc('app_notification_mark_read_v1', {
      p_notification_id: notificationId,
    });
    if (markRead.error) console.warn('Opened notification could not be marked read.');
    else refreshNotifications();
  }, [canRegister, refreshNotifications]);

  const handleNotificationAction = useCallback((notificationId: string) => {
    const snapshot = authSnapshot.current;
    if (snapshot.loading) {
      pendingNotificationId.current = notificationId;
      return;
    }
    if (!snapshot.userId || !canRegister(snapshot)) {
      pendingNotificationId.current = notificationId;
      try { sessionStorage.setItem(PENDING_NOTIFICATION_KEY, notificationId); } catch { /* session storage is optional */ }
      window.location.hash = '#/auth';
      return;
    }
    void openNotification(notificationId, snapshot).catch(() => {
      console.warn('Notification link could not be opened.');
    });
  }, [canRegister, openNotification]);

  const showNotice = useCallback((id: string, title: string, body: string) => {
    const notificationId = notificationIdFrom(id);
    if (!notificationId || seenNotificationIds.current.has(notificationId)) return;
    seenNotificationIds.current.add(notificationId);
    if (seenNotificationIds.current.size > 300) {
      seenNotificationIds.current = new Set(Array.from(seenNotificationIds.current).slice(-150));
    }
    refreshNotifications();
    const userId = authSnapshot.current.userId;
    if (!userId) return;
    if (!claimNotificationAlert(userId, notificationId)) return;
    void (async () => {
      try {
        const { data, error } = await supabase.from('notification_preferences')
          .select('push_enabled,announcements_enabled')
          .eq('user_id', userId)
          .maybeSingle();
        if (error) {
          console.warn('Notice delivery preferences could not be checked.');
          return;
        }
        if (authSnapshot.current.userId !== userId
            || data?.push_enabled === false || data?.announcements_enabled === false
            || document.visibilityState !== 'visible') return;
        if (nativeAndroid ? permissionStatus !== 'granted'
          : typeof Notification === 'undefined' || Notification.permission !== 'granted') return;

        if (nativeAndroid) {
          void LocalNotifications.schedule({
            notifications: [{
              id: localNotificationId(notificationId),
              title,
              body,
              channelId: NOTICE_CHANNEL_ID,
              sound: 'pgbuddy_notice',
              extra: { appNotificationId: notificationId },
            }],
          }).catch(() => console.warn('Foreground notice could not be displayed on Android.'));
          return;
        }
        try {
          const audio = new Audio('/sounds/pgbuddy_notice.mp3');
          void audio.play().catch(() => undefined);
          const notification = new Notification(title, {
            body,
            icon: '/favicon.ico',
            tag: notificationId,
          });
          notification.onclick = () => {
            window.focus();
            handleNotificationAction(notificationId);
            notification.close();
          };
          if ('vibrate' in navigator) navigator.vibrate([0, 200, 100, 200]);
        } catch {
          // Browser notification UI, sound, and vibration are optional capabilities.
        }
      } catch {
        console.warn('Notice delivery preferences could not be checked.');
      }
    })();
  }, [handleNotificationAction, nativeAndroid, permissionStatus, refreshNotifications]);

  const revokeForPermissionDenied = useCallback(async (expected: AuthSnapshot) => {
    const userId = expected.userId;
    if (!userId || authSnapshot.current.userId !== userId) return;
    if (nativeAndroid) {
      try {
        await PushNotifications.unregister();
      } catch {
        console.warn('Android push registration could not be invalidated locally.');
      }
    } else {
      try {
        const registration = await navigator.serviceWorker?.getRegistration('/');
        registration?.active?.postMessage({ type: 'PG_BUDDY_CLEAR_NOTIFICATIONS' });
      } catch {
        console.warn('Displayed browser notifications could not be cleared.');
      }
      try {
        const messaging = await getWebMessaging();
        await deleteToken(messaging);
      } catch {
        if (isFirebaseWebConfigured()) console.warn('Web push registration could not be invalidated locally.');
      }
    }
    await revokeInstallation('PERMISSION_DENIED', userId);
  }, [nativeAndroid]);

  const registerNativeToken = useCallback(async (token: Token, expected: AuthSnapshot) => {
    if (!isExpectedCurrent(expected) || permissionStatus !== 'granted') return;
    nativeToken.current = token.value;
    try {
      await registerDeviceToken(token, expected, () => isExpectedCurrent(expected));
    } catch {
      console.warn('Android push registration could not be completed.');
    }
  }, [isExpectedCurrent, permissionStatus]);

  const registerWebToken = useCallback(async (expected: AuthSnapshot) => {
    if (!isExpectedCurrent(expected) || typeof Notification === 'undefined'
        || Notification.permission !== 'granted') return;
    if (!isFirebaseWebConfigured()) {
      setPermissionMessage('Web push is not configured for this deployment. Contact the administrator.');
      return;
    }
    try {
      const { messaging, token } = await getWebMessagingToken();
      if (!isExpectedCurrent(expected) || Notification.permission !== 'granted') return;
      await registerDeviceToken({ value: token }, expected, () => (
        isExpectedCurrent(expected) && Notification.permission === 'granted'
      ));
      const unsubscribe = onMessage(messaging, (payload) => {
        const data = payload.data || {};
        const notificationId = notificationIdFrom(data.appNotificationId);
        refreshNotifications();
        if (notificationId && (data.category === 'NOTICE' || data.eventType === 'OWNER_NOTICE')) {
          showNotice(
            notificationId,
            payload.notification?.title || 'PG Buddy',
            payload.notification?.body || 'A new notice is available from your PG.',
          );
        }
      });
      webMessageUnsubscribe.current?.();
      webMessageUnsubscribe.current = unsubscribe;
      setPermissionMessage('');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Web push registration could not be completed.';
      setPermissionMessage(message);
      console.warn('Web push registration could not be completed.', error);
    }
  }, [isExpectedCurrent, refreshNotifications, showNotice]);

  const checkPermission = useCallback(async (expected: AuthSnapshot, askIfNeeded: boolean) => {
    const userId = expected.userId;
    if (!userId || !isExpectedCurrent(expected)) return;
    try {
      if (nativeAndroid) {
        const result = await LocalNotifications.checkPermissions();
        if (!isExpectedCurrent(expected)) return;
        if (result.display === 'granted') {
          setPermissionStatus('granted');
          setPermissionPrompt(false);
          completeNotificationFlow(userId);
          if (nativeToken.current) await registerNativeToken({ value: nativeToken.current }, expected);
          else await PushNotifications.register();
          return;
        }
        if (result.display === 'prompt' || result.display === 'prompt-with-rationale') {
          setPermissionStatus('prompt');
          if (askIfNeeded && !hasPermissionBeenAsked(userId)) setPermissionPrompt(true);
          else if (!notificationWasAsked(userId)) completeNotificationFlow(userId);
          await revokeForPermissionDenied(expected);
          return;
        }
        setPermissionStatus('denied');
        setPermissionPrompt(false);
        completeNotificationFlow(userId);
        await revokeForPermissionDenied(expected);
        return;
      }

      if (typeof Notification === 'undefined' || !('serviceWorker' in navigator)
          || !await isSupported()) {
        setPermissionStatus('unsupported');
        setPermissionPrompt(false);
        completeNotificationFlow(userId);
        return;
      }
      if (!isExpectedCurrent(expected)) return;
      if (Notification.permission === 'granted') {
        setPermissionStatus('granted');
        setPermissionPrompt(false);
        completeNotificationFlow(userId);
        await registerWebToken(expected);
      } else if (Notification.permission === 'default') {
        setPermissionStatus('prompt');
        if (askIfNeeded && !hasPermissionBeenAsked(userId)) setPermissionPrompt(true);
        else if (!notificationWasAsked(userId)) completeNotificationFlow(userId);
        await revokeForPermissionDenied(expected);
      } else {
        setPermissionStatus('denied');
        setPermissionPrompt(false);
        completeNotificationFlow(userId);
        await revokeForPermissionDenied(expected);
      }
    } catch (error) {
      if (!isExpectedCurrent(expected)) return;
      setPermissionMessage(error instanceof Error ? error.message : 'Notification permission could not be checked.');
      setPermissionStatus('unsupported');
      setPermissionPrompt(false);
      completeNotificationFlow(userId);
      console.warn('Notification permission could not be checked.', error);
    }
  }, [isExpectedCurrent, nativeAndroid, registerNativeToken, registerWebToken, revokeForPermissionDenied]);

  const enableNotifications = useCallback(async () => {
    const expected = authSnapshot.current;
    if (!expected.userId || !canRegister(expected) || expected.loading) return;
    setPermissionMessage('');
    if (!nativeAndroid && typeof Notification !== 'undefined' && Notification.permission === 'denied') {
      setPermissionStatus('denied');
      setPermissionMessage('Notifications are blocked. Enable them in your browser site settings or Android Settings > Apps > PG Buddy > Notifications.');
      return;
    }
    persistPermissionAsked(expected.userId);
    try {
      let granted = false;
      if (nativeAndroid) {
        const current = await LocalNotifications.checkPermissions();
        if (current.display === 'denied') {
          setPermissionStatus('denied');
          setPermissionMessage('Notifications are blocked. Enable them in Android Settings > Apps > PG Buddy > Notifications.');
          return;
        }
        const result = current.display === 'granted'
          ? current
          : await LocalNotifications.requestPermissions();
        granted = result.display === 'granted';
      } else if (typeof Notification !== 'undefined') {
        granted = await Notification.requestPermission() === 'granted';
      }
      if (!isExpectedCurrent(expected)) return;
      setPermissionPrompt(false);
      if (!granted) {
        setPermissionStatus('denied');
        setPermissionMessage('Notifications were not enabled. You can continue using PG Buddy and change this later in device or browser settings.');
        completeNotificationFlow(expected.userId);
        await revokeForPermissionDenied(expected);
      } else {
        setPermissionStatus('granted');
        setPermissionMessage('');
        completeNotificationFlow(expected.userId);
        if (nativeAndroid) {
          if (nativeToken.current) await registerNativeToken({ value: nativeToken.current }, expected);
          else await PushNotifications.register();
        } else {
          await registerWebToken(expected);
        }
      }
    } catch (error) {
      if (!isExpectedCurrent(expected)) return;
      setPermissionPrompt(false);
      setPermissionStatus('denied');
      setPermissionMessage('Notification permission could not be enabled. You can change it later in browser or device settings.');
      completeNotificationFlow(expected.userId);
      console.warn('Notification permission request failed.', error);
    }
  }, [canRegister, isExpectedCurrent, nativeAndroid, registerNativeToken, registerWebToken, revokeForPermissionDenied]);

  const skipNotifications = useCallback(() => {
    const userId = authSnapshot.current.userId;
    if (!userId) return;
    persistPermissionAsked(userId);
    completeNotificationFlow(userId);
    setPermissionPrompt(false);
    setPermissionMessage('');
  }, [permissionStatus]);

  nativeHandlers.current = {
    handleNotificationAction,
    isExpectedCurrent,
    refreshNotifications,
    registerNativeToken,
    showNotice,
  };

  useEffect(() => {
    if (!nativeAndroid) return;
    let disposed = false;
    const handles: PluginListenerHandle[] = [];
    const addHandle = async (promise: Promise<PluginListenerHandle>) => {
      const handle = await promise;
      if (disposed) await handle.remove();
      else handles.push(handle);
    };
    const initialize = async () => {
      await addHandle(PushNotifications.addListener('registration', (token) => {
        if (disposed) return;
        const snapshot = authSnapshot.current;
        if (!snapshot.userId || !nativeHandlers.current.isExpectedCurrent(snapshot)) return;
        nativeToken.current = token.value;
        if (!snapshot.loading && permissionStatusRef.current === 'granted') {
          void nativeHandlers.current.registerNativeToken(token, snapshot);
        }
      }));
      await addHandle(PushNotifications.addListener('registrationError', () => {
        if (!disposed) console.warn('Android push registration failed.');
      }));
      await addHandle(PushNotifications.addListener('pushNotificationReceived', (event) => {
        if (disposed) return;
        const data = event.data as Record<string, unknown> | undefined;
        nativeHandlers.current.refreshNotifications();
        if (data?.category === 'NOTICE' || data?.eventType === 'OWNER_NOTICE') {
          const id = notificationIdFrom(data.appNotificationId);
          if (id) nativeHandlers.current.showNotice(id, event.title || 'PG Buddy', event.body || 'A new notice is available from your PG.');
        }
      }));
      await addHandle(PushNotifications.addListener('pushNotificationActionPerformed', (event) => {
        if (disposed) return;
        const data = event.notification.data as Record<string, unknown> | undefined;
        const id = notificationIdFrom(data?.appNotificationId);
        if (id) nativeHandlers.current.handleNotificationAction(id);
      }));
      await addHandle(LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
        const extra = event.notification.extra as Record<string, unknown> | undefined;
        const id = notificationIdFrom(extra?.appNotificationId);
        if (id) nativeHandlers.current.handleNotificationAction(id);
      }));
      try {
        const noticeChannel = {
          id: NOTICE_CHANNEL_ID,
          name: 'PG Notices',
          description: 'Important notices from your PG',
          importance: 5 as const,
          vibration: true,
          sound: 'pgbuddy_notice',
          visibility: 0 as const,
        };
        await PushNotifications.createChannel(noticeChannel);
        await LocalNotifications.createChannel(noticeChannel);
        await PushNotifications.createChannel({
          id: 'pgbuddy_transactional_v1',
          name: 'PG Buddy Notifications',
          description: 'Rent, joining, complaints, checkout and account alerts',
          importance: 4,
          vibration: true,
          visibility: 0,
        });
        await PushNotifications.createChannel({
          id: 'pgbuddy_announcements_v1',
          name: 'PG Buddy Announcements',
          description: 'General announcements and community updates',
          importance: 3,
          vibration: true,
          visibility: 0,
        });
      } catch {
        console.warn('Android notification channels could not be initialized.');
      }
      if (!disposed) {
        setPermissionRevision((value) => value + 1);
      }
    };
    void initialize().catch(() => {
      if (!disposed) console.warn('Android notifications could not be initialized.');
    });
    return () => {
      disposed = true;
      for (const handle of handles) void handle.remove();
    };
  }, [nativeAndroid]);

  useEffect(() => {
    if (authPending || !user?.id || !role || profile?.registration_status !== 'COMPLETED'
        || !canRegister(authSnapshot.current)) return;
    const expected = authSnapshot.current;
    void checkPermission(expected, true);
    const checkAgain = () => {
      if (document.visibilityState === 'visible') void checkPermission(authSnapshot.current, false);
    };
    window.addEventListener('focus', checkAgain);
    window.addEventListener('online', checkAgain);
    document.addEventListener('visibilitychange', checkAgain);
    let appStateHandle: PluginListenerHandle | null = null;
    if (nativeAndroid) {
      void App.addListener('appStateChange', (state) => {
        if (state.isActive) void checkPermission(authSnapshot.current, false);
      }).then((handle) => { appStateHandle = handle; });
    }
    return () => {
      window.removeEventListener('focus', checkAgain);
      window.removeEventListener('online', checkAgain);
      document.removeEventListener('visibilitychange', checkAgain);
      if (appStateHandle) void appStateHandle.remove();
    };
  }, [authPending, canRegister, checkPermission, nativeAndroid, permissionRevision, profile?.registration_status, role, user?.id]);

  useEffect(() => {
    if (!user?.id || authPending || !canRegister(authSnapshot.current)) return;
    let active = true;
    const channel = supabase.channel(`app-notifications:${user.id}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'app_notifications',
        filter: `user_id=eq.${user.id}`,
      }, (event) => {
        if (!active) return;
        const row = event.new as Record<string, unknown>;
        refreshNotifications();
        if ((row.event_type === 'OWNER_NOTICE' || row.category === 'NOTICE')
            && typeof row.id === 'string') {
          showNotice(row.id, String(row.title || 'PG Buddy'), String(row.body || 'A new notice is available from your PG.'));
        }
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn('Live notification updates are temporarily unavailable.');
        }
      });
    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [authPending, canRegister, refreshNotifications, showNotice, user?.id]);

  useEffect(() => {
    const onEnableRequest = () => void enableNotifications();
    window.addEventListener('pgbuddy:notification-enable', onEnableRequest);
    return () => window.removeEventListener('pgbuddy:notification-enable', onEnableRequest);
  }, [enableNotifications]);

  useEffect(() => {
    const handleLogoutStart = (event: Event) => {
      const detail = (event as CustomEvent<NotificationLogoutPreparation>).detail;
      if (!detail || detail.userId !== authSnapshot.current.userId) return;
      logoutPendingUser.current = detail.userId;
      authSnapshot.current = {
        ...authSnapshot.current,
        loading: true,
        epoch: authSnapshot.current.epoch + 1,
      };
      nativeToken.current = null;
      pendingNotificationId.current = null;
      setPermissionPrompt(false);
      detail.prepare = async () => {
        if (navigator.onLine) await revokeInstallation('USER_LOGOUT', detail.userId);
        else console.warn('Offline logout cannot confirm remote device notification revocation.');
        webMessageUnsubscribe.current?.();
        webMessageUnsubscribe.current = null;
        if (nativeAndroid) {
          try { await PushNotifications.unregister(); } catch { console.warn('Android push token cleanup failed.'); }
          try { await LocalNotifications.cancelAll(); } catch { console.warn('Scheduled Android notification cleanup failed.'); }
          try { await LocalNotifications.removeAllDeliveredNotifications(); } catch { console.warn('Displayed Android notification cleanup failed.'); }
        } else {
          try {
            const messaging = await getWebMessaging();
            await deleteToken(messaging);
          } catch {
            if (isFirebaseWebConfigured()) console.warn('Web push token cleanup could not be confirmed.');
          }
        }
      };
    };
    window.addEventListener('pgbuddy:notification-logout-start', handleLogoutStart);
    return () => window.removeEventListener('pgbuddy:notification-logout-start', handleLogoutStart);
  }, [nativeAndroid]);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const fromUrl = notificationIdFrom(query.get('notificationId'));
    if (fromUrl) {
      pendingNotificationId.current = fromUrl;
      try { sessionStorage.setItem(PENDING_NOTIFICATION_KEY, fromUrl); } catch { /* session storage is optional */ }
      query.delete('notificationId');
      const search = query.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`);
    }
    let saved: string | null = null;
    try { saved = notificationIdFrom(sessionStorage.getItem(PENDING_NOTIFICATION_KEY)); } catch { /* session storage is optional */ }
    if (saved) pendingNotificationId.current = saved;
    const pending = pendingNotificationId.current;
    if (!pending || authSnapshot.current.loading) return;
    pendingNotificationId.current = null;
    try { sessionStorage.removeItem(PENDING_NOTIFICATION_KEY); } catch { /* session storage is optional */ }
    handleNotificationAction(pending);
  }, [handleNotificationAction, loading, profileLoading, role, user?.id]);

  useEffect(() => {
    const checkRevocation = () => {
      if (nativeAndroid || !user?.id || authPending || permissionStatus !== 'granted'
          || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      void registerWebToken(authSnapshot.current);
    };
    window.addEventListener('focus', checkRevocation);
    return () => window.removeEventListener('focus', checkRevocation);
  }, [authPending, nativeAndroid, permissionStatus, registerWebToken, user?.id]);

  const contextValue = useMemo<NotificationPermissionContextValue>(() => ({
    enableNotifications,
    permissionStatus,
    permissionMessage,
  }), [enableNotifications, permissionMessage, permissionStatus]);

  return (
    <NotificationPermissionContext.Provider value={contextValue}>
      {children}
      {permissionPrompt && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/45 p-4" role="presentation">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="notification-permission-title"
            className="w-full max-w-sm rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-2xl dark:border-[#374151] dark:bg-[#111827]"
          >
            <h1 id="notification-permission-title" className="text-lg font-semibold">Enable Notifications</h1>
            <p className="mt-2 text-sm text-[#64748B] dark:text-[#9CA3AF]">
              Stay updated with important PG notices, rent reminders and other updates.
            </p>
            {permissionMessage && <p role="alert" className="mt-3 text-xs text-[#B91C1C]">{permissionMessage}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className="h-10 rounded-xl border border-[#E2E8F0] px-4 text-sm dark:border-[#374151]"
                onClick={skipNotifications}
              >
                Not Now
              </button>
              <button
                type="button"
                className="h-10 rounded-xl bg-[#047857] px-4 text-sm font-semibold text-white"
                onClick={() => void enableNotifications()}
              >
                Allow Notifications
              </button>
            </div>
          </section>
        </div>
      )}
    </NotificationPermissionContext.Provider>
  );
};
