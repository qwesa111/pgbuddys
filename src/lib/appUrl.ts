const DEFAULT_PUBLIC_APP_URL = 'https://pgbuddy.vkishnu141.workers.dev';

export function normalizePublicAppUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error('VITE_APP_URL must be an absolute HTTP(S) URL.');
  }

  const localHttpHost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && localHttpHost))
    || url.username || url.password || url.search || url.hash) {
    throw new Error('VITE_APP_URL must be a safe HTTPS application URL (HTTP is allowed only for localhost).');
  }

  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

export const PUBLIC_APP_URL = normalizePublicAppUrl(
  import.meta.env?.VITE_APP_URL || DEFAULT_PUBLIC_APP_URL,
);

export function publicAppUrl(route: string, baseUrl = PUBLIC_APP_URL): string {
  const value = route.trim();
  const hashRoute = value.startsWith('#') ? value.slice(1) : value;
  const url = new URL(normalizePublicAppUrl(baseUrl));
  url.hash = hashRoute.startsWith('/') ? hashRoute : `/${hashRoute}`;
  return url.toString();
}
