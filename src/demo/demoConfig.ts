/** Removal boundary: only main.tsx and AuthPage.tsx import this lightweight module. */
export const DEMO_ENABLED = import.meta.env.VITE_ENABLE_DEMO_MODE === 'true';
export const isDemoHash = (hash: string) => /^#\/demo(?:\/|\?|$)/.test(hash);
export function openDemo(role: 'tenant' | 'owner') {
  // A fresh document disposes existing auth refresh timers, sockets and native providers.
  window.location.assign(`${window.location.pathname}${window.location.search}#/demo/${role}/dashboard`);
  window.location.reload();
}
