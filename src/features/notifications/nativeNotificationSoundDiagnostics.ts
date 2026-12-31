import { registerPlugin } from '@capacitor/core';

export const NOTICE_SOUND_CHANNEL_ID = 'pgbuddy_notices_v3';
export const NOTICE_FCM_DIAGNOSTIC_EVENT = 'pgbuddy:notice-fcm-diagnostic';
export const NOTICE_SOUND_DIAGNOSTICS_ENABLED =
  import.meta.env.DEV || import.meta.env.VITE_ANDROID_SOUND_DIAGNOSTICS === 'true';

export type NoticeFcmDiagnostic = {
  receivedAt: string;
  source: 'received' | 'opened';
  channelId: string | null;
  category: string | null;
  eventType: string | null;
};

type NativeSoundInspection = Record<string, boolean | number | string | null>;

type NotificationSoundDiagnosticsPlugin = {
  inspect(): Promise<NativeSoundInspection>;
  playBundledSound(): Promise<{ started: boolean; durationMillis: number }>;
};

export const NativeNotificationSoundDiagnostics =
  registerPlugin<NotificationSoundDiagnosticsPlugin>('NotificationSoundDiagnostics');

export function reportNoticeFcmDiagnostic(
  data: Record<string, unknown> | undefined,
  source: NoticeFcmDiagnostic['source'],
): void {
  if (!NOTICE_SOUND_DIAGNOSTICS_ENABLED) return;
  const asString = (value: unknown) => typeof value === 'string' ? value : null;
  const detail: NoticeFcmDiagnostic = {
    receivedAt: new Date().toISOString(),
    source,
    channelId: asString(data?.channelId),
    category: asString(data?.category),
    eventType: asString(data?.eventType),
  };
  window.dispatchEvent(new CustomEvent(NOTICE_FCM_DIAGNOSTIC_EVENT, { detail }));
}
