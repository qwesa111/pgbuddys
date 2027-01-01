const DEFAULT_IMAGE_COMPRESSOR_URL = 'https://image-compresser.vkishnu141.workers.dev';

function normalizeImageCompressorUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error('VITE_IMAGE_COMPRESSOR_URL must be an absolute HTTPS URL.');
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('VITE_IMAGE_COMPRESSOR_URL must be a safe HTTPS URL without credentials, query, or hash.');
  }
  return url;
}

export const IMAGE_COMPRESSOR_URL = normalizeImageCompressorUrl(
  import.meta.env?.VITE_IMAGE_COMPRESSOR_URL || DEFAULT_IMAGE_COMPRESSOR_URL,
).toString();

export const IMAGE_COMPRESSOR_ORIGIN = new URL(IMAGE_COMPRESSOR_URL).origin;

export function buildPGBuddyCompressorUrl(
  purpose: 'document' | 'photo' | 'expense-bill' | 'property-photo',
  mode: 'upload' | 'camera' = 'upload',
): string {
  const url = new URL(IMAGE_COMPRESSOR_URL);
  url.searchParams.set('mode', 'pgbuddy');
  url.searchParams.set('parentOrigin', window.location.origin);
  url.searchParams.set('purpose', purpose);
  url.searchParams.set('flow', mode);
  return url.toString();
}
