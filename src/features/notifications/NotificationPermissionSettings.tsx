import React from 'react';
import { useNotificationPermission } from './NativeNotificationProvider';

export function NotificationPermissionSettings() {
  const { enableNotifications, permissionStatus, permissionMessage } = useNotificationPermission();
  const unavailable = permissionStatus === 'unsupported';

  return (
    <div className="rounded-xl border border-[#E2E8F0] p-3 dark:border-[#374151]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold">Enable Notifications</div>
          <p className="mt-1 text-xs text-[#64748B] dark:text-[#9CA3AF]">
            {permissionStatus === 'granted'
              ? 'Notifications are enabled on this device.'
              : unavailable
                ? 'Push notifications are not supported or configured on this device.'
                : 'Allow important PG notices, rent reminders and other updates.'}
          </p>
        </div>
        <button
          type="button"
          disabled={permissionStatus === 'granted' || unavailable}
          onClick={() => void enableNotifications()}
          className="h-9 rounded-lg bg-[#047857] px-3 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {permissionStatus === 'granted' ? 'Enabled' : 'Enable Notifications'}
        </button>
      </div>
      {(permissionMessage || permissionStatus === 'denied') && (
        <p role="status" className="mt-2 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">
          {permissionMessage || 'Notifications are blocked. Enable them in your browser site settings or Android Settings > Apps > PG Buddy > Notifications.'}
        </p>
      )}
    </div>
  );
}
