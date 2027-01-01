import { supabase } from './supabase';
import { tenantPhotoCache } from './tenantPhotoCache';

export async function readTenantPhoto(mediaId: string): Promise<string> {
  if (!mediaId) throw new Error('A tenant photograph is required.');
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const session = data.session;
  tenantPhotoCache.setScope(session ? `${session.user.id}:${session.access_token}` : null);
  return tenantPhotoCache.read(mediaId, async () => {
    const { data, error } = await supabase.functions.invoke('tenant-media-read-url', {
      body: { mediaId, purpose: 'Tenant photograph' },
    });
    if (error) throw error;
    return data as { url: string; expiresIn: number };
  });
}
