import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import {
  NativeNotificationSoundDiagnostics,
  NOTICE_FCM_DIAGNOSTIC_EVENT,
  NOTICE_SOUND_DIAGNOSTICS_ENABLED,
  NOTICE_SOUND_CHANNEL_ID,
  type NoticeFcmDiagnostic,
} from './nativeNotificationSoundDiagnostics';

export function NotificationSoundDiagnostics() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [report, setReport] = useState('');
  const [error, setError] = useState('');
  const [lastFcm, setLastFcm] = useState<NoticeFcmDiagnostic | null>(null);

  useEffect(() => {
    const handleFcmDiagnostic = (event: Event) => {
      setLastFcm((event as CustomEvent<NoticeFcmDiagnostic>).detail);
    };
    window.addEventListener(NOTICE_FCM_DIAGNOSTIC_EVENT, handleFcmDiagnostic);
    return () => window.removeEventListener(NOTICE_FCM_DIAGNOSTIC_EVENT, handleFcmDiagnostic);
  }, []);

  if (!NOTICE_SOUND_DIAGNOSTICS_ENABLED || Capacitor.getPlatform() !== 'android') return null;

  const run = async (action: string, operation: () => Promise<unknown>) => {
    setBusy(action);
    setError('');
    try {
      const result = await operation();
      setReport(JSON.stringify(result, null, 2));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy('');
    }
  };

  const postLocalTest = async () => {
    const id = Math.max(1, Date.now() % 2147483647);
    await LocalNotifications.schedule({
      notifications: [{
        id,
        title: 'PG Buddy sound diagnostic',
        body: `Local Android test on ${NOTICE_SOUND_CHANNEL_ID}.`,
        channelId: NOTICE_SOUND_CHANNEL_ID,
      }],
    });
    return { scheduled: true, id, channelId: NOTICE_SOUND_CHANNEL_ID };
  };

  return (
    <div className="fixed bottom-24 right-3 z-[120]">
      {open && (
        <section
          aria-label="Android notification sound diagnostics"
          className="mb-2 w-[min(22rem,calc(100vw-1.5rem))] max-h-[72vh] overflow-y-auto rounded-2xl border border-[#CBD5E1] bg-white p-4 text-[#0F172A] shadow-2xl dark:border-[#475569] dark:bg-[#111827] dark:text-[#F8FAFC]"
        >
          <div className="mb-3">
            <h2 className="text-sm font-bold">Android sound diagnostics</h2>
            <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
              Debug-only. The test notification uses the v3 channel and a fresh ID.
            </p>
          </div>
          <div className="grid gap-2">
            <button type="button" disabled={!!busy} onClick={() => void run('Inspecting', () => NativeNotificationSoundDiagnostics.inspect())}
              className="rounded-lg bg-[#047857] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
              {busy === 'Inspecting' ? 'Inspecting…' : 'Inspect native audio and channel'}
            </button>
            <button type="button" disabled={!!busy} onClick={() => void run('Playing', () => NativeNotificationSoundDiagnostics.playBundledSound())}
              className="rounded-lg border border-[#CBD5E1] px-3 py-2 text-xs font-semibold disabled:opacity-50 dark:border-[#475569]">
              {busy === 'Playing' ? 'Starting playback…' : 'Play bundled MP3 with MediaPlayer'}
            </button>
            <button type="button" disabled={!!busy} onClick={() => void run('Scheduling', postLocalTest)}
              className="rounded-lg border border-[#CBD5E1] px-3 py-2 text-xs font-semibold disabled:opacity-50 dark:border-[#475569]">
              {busy === 'Scheduling' ? 'Posting…' : 'Post native v3 test notification'}
            </button>
          </div>
          {error && <p role="alert" className="mt-3 text-xs text-red-600">{error}</p>}
          {report && <pre className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-[#F1F5F9] p-2 text-[10px] dark:bg-[#1F2937]">{report}</pre>}
          <div className="mt-3 border-t border-[#E2E8F0] pt-3 text-[10px] dark:border-[#374151]">
            <p className="font-semibold">Last FCM event (custom data)</p>
            <pre className="mt-1 whitespace-pre-wrap break-words text-[#64748B] dark:text-[#94A3B8]">
              {lastFcm ? JSON.stringify(lastFcm, null, 2) : 'No notice FCM event received while this debug build was open.'}
            </pre>
          </div>
        </section>
      )}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="rounded-full bg-[#0F172A] px-3 py-2 text-xs font-bold text-white shadow-lg"
      >
        {open ? 'Close sound debug' : 'Sound debug'}
      </button>
    </div>
  );
}
