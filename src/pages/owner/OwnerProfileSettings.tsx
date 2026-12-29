import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { Skeleton } from '../../components/ui/AnimationAndSkeleton';
import { NotificationPermissionSettings } from '../../features/notifications/NotificationPermissionSettings';

const fields = [
  ['push_enabled', 'Push notifications'],
  ['in_app_enabled', 'In-app notifications'],
  ['transactional_enabled', 'Transactional alerts'],
  ['announcements_enabled', 'Announcements'],
  ['rent_reminders_enabled', 'Rent Due & Overdue Alerts'],
  ['startup_events_enabled', 'Startup events'],
  ['promotional_enabled', 'Promotional notifications'],
] as const;

type Preferences = Record<(typeof fields)[number][0], boolean>;

function isPreferences(value: unknown): value is Preferences {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return fields.every(([field]) => typeof record[field] === 'boolean');
}

function messageFrom(error: unknown, fallback: string) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    return error.message;
  }
  return fallback;
}

export function OwnerNotificationSettings({ ownerId }: { ownerId?: string }) {
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setPreferences(null);
    setError('');
    if (!ownerId) {
      setLoading(false);
      return () => { active = false; };
    }

    void (async () => {
      try {
        const { data, error: requestError } = await supabase
          .from('notification_preferences')
          .select(fields.map(([field]) => field).join(','))
          .eq('user_id', ownerId)
          .maybeSingle();
        if (!active) return;
        if (requestError) setError(requestError.message);
        else if (data && isPreferences(data)) setPreferences(data);
        else if (data) setError('Saved notification preferences have an unexpected format.');
      } catch (caught) {
        if (active) setError(messageFrom(caught, 'Notification preferences could not be loaded.'));
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => { active = false; };
  }, [ownerId, retry]);

  async function save(field: keyof Preferences, value: boolean) {
    if (!preferences || saving) return;
    setSaving(true);
    setError('');
    const next = { ...preferences, [field]: value };
    try {
      const { error: requestError } = await supabase.rpc('notification_update_preferences_v1', {
        p_push_enabled: next.push_enabled,
        p_in_app_enabled: next.in_app_enabled,
        p_transactional_enabled: next.transactional_enabled,
        p_announcements_enabled: next.announcements_enabled,
        p_rent_reminders_enabled: next.rent_reminders_enabled,
        p_startup_events_enabled: next.startup_events_enabled,
        p_promotional_enabled: next.promotional_enabled,
      });
      if (requestError) throw requestError;
      setPreferences(next);
    } catch (caught) {
      setError(messageFrom(caught, 'Notification preferences could not be saved.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="opr-settings-content">
      <NotificationPermissionSettings />
      {loading ? (
        <div role="status" aria-label="Loading notification preferences"><Skeleton className="h-40 w-full" /></div>
      ) : preferences ? (
        fields.map(([field, label]) => (
          <label key={field}>
            <span>{label}</span>
            <input
              type="checkbox"
              checked={preferences[field]}
              disabled={saving}
              onChange={(event) => void save(field, event.target.checked)}
            />
          </label>
        ))
      ) : (
        !error && <p>No saved notification preferences are available.</p>
      )}
      <p className="opr-muted">New Joining Request Alerts do not have a separate saved preference in the current integration.</p>
      {error && (
        <p role="alert">
          {error}
          <button type="button" onClick={() => setRetry((value) => value + 1)}>Retry</button>
        </p>
      )}
    </div>
  );
}
