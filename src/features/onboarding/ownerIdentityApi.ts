import { supabase } from '../../lib/supabase';

type SignedOwnerMedia = { url: string; expiresIn: number };
type SignedOwnerMediaEntry = {
  url?: string;
  expiresAt: number;
  pending?: Promise<string>;
};

const ownerIdentityMediaCache = new Map<string, SignedOwnerMediaEntry>();
let ownerIdentityMediaScope: string | null = null;
let ownerIdentityRequest: Promise<OwnerIdentityState> | null = null;
let ownerIdentityGeneration = 0;

export function clearOwnerIdentityPrivateMediaCache() {
  ownerIdentityGeneration += 1;
  ownerIdentityMediaScope = null;
  ownerIdentityMediaCache.clear();
  ownerIdentityRequest = null;
}

export type OwnerIdentityStatus = 'INCOMPLETE' | 'PENDING' | 'APPROVED' | 'CORRECTION_REQUIRED' | 'REJECTED';

export interface OwnerIdentityVerification {
  id: string;
  owner_id: string;
  revision: number;
  status: OwnerIdentityStatus;
  submitted_at: string | null;
  reviewed_at: string | null;
  review_reason: string | null;
  correction_notes: string | null;
}

export interface OwnerIdentityMedia {
  id: string;
  category: 'PHOTO' | 'DOCUMENT';
  document_type: string | null;
  document_description: string | null;
  filename: string;
  mime: string;
  bytes: number;
  upload_status: 'PENDING' | 'FINALIZING' | 'VERIFIED' | 'FAILED' | 'REMOVED';
  verified_at: string | null;
  removed_at: string | null;
  upload_expires_at: string | null;
  finalization_expires_at: string | null;
  replaces_media_id: string | null;
  verification_id: string;
  owner_id: string;
}

export interface OwnerIdentityState {
  verification: OwnerIdentityVerification | null;
  effectiveApprovedVerification: OwnerIdentityVerification | null;
  effectiveApprovedMedia: OwnerIdentityMedia[];
  media: OwnerIdentityMedia[];
}

export async function getOwnerIdentity(): Promise<OwnerIdentityState> {
  if (ownerIdentityRequest) return ownerIdentityRequest;
  const generation = ownerIdentityGeneration;
  const request = (async () => {
    const { data, error } = await supabase.rpc('owner_identity_get_v1');
    if (generation !== ownerIdentityGeneration) throw new Error('The active account changed.');
    if (error) throw error;
    const state = (data ?? {
      verification: null,
      effectiveApprovedVerification: null,
      effectiveApprovedMedia: [],
      media: [],
    }) as OwnerIdentityState;
    const normalize = (items: OwnerIdentityMedia[] | null | undefined) =>
      (Array.isArray(items) ? items : []).map((item) => ({
        ...item,
        category: String(item.category).toUpperCase() as OwnerIdentityMedia['category'],
        upload_status: String(item.upload_status).toUpperCase() as OwnerIdentityMedia['upload_status'],
      }));
    return {
      ...state,
      verification: state.verification ?? null,
      effectiveApprovedVerification: state.effectiveApprovedVerification ?? null,
      effectiveApprovedMedia: normalize(state.effectiveApprovedMedia),
      media: normalize(state.media),
    };
  })().finally(() => {
    if (ownerIdentityRequest === request) ownerIdentityRequest = null;
  });
  ownerIdentityRequest = request;
  return request;
}

export async function ensureOwnerIdentityRevision(): Promise<string> {
  const { data, error } = await supabase.rpc('owner_identity_ensure_revision_v1');
  if (error) throw error;
  return String(data);
}

export async function submitOwnerIdentity(): Promise<OwnerIdentityVerification> {
  const { data, error } = await supabase.rpc('owner_identity_submit_v1');
  if (error) throw error;
  return data as OwnerIdentityVerification;
}

export async function reuseOwnerIdentityMedia(mediaId: string): Promise<void> {
  const { error } = await supabase.rpc('owner_identity_reuse_media_v1', { p_media_id: mediaId });
  if (error) throw error;
}

export async function reserveOwnerIdentityMedia(input: {
  verificationId: string;
  requestKey: string;
  category: 'PHOTO' | 'DOCUMENT';
  documentType?: string;
  documentDescription?: string;
  captureSource: 'CAMERA' | 'UPLOAD';
  file: File;
  bucket: string;
}) {
  const digest = await crypto.subtle.digest('SHA-256', await input.file.arrayBuffer());
  const sha256 = Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const { data, error } = await supabase.rpc('service_owner_identity_media_reserve_v1', {
    p_owner_id: (await supabase.auth.getUser()).data.user?.id,
    p_verification_id: input.verificationId,
    p_request_key: input.requestKey,
    p_category: input.category,
    p_document_type: input.documentType ?? null,
    p_document_description: input.documentDescription ?? null,
    p_capture_source: input.captureSource,
    p_filename: input.file.name,
    p_mime: input.file.type,
    p_bytes: input.file.size,
    p_sha256: sha256,
    p_bucket: input.bucket,
  });
  if (error) throw error;
  return data as OwnerIdentityMedia & { upload_key: string; object_key: string; upload_expires_at: string };
}

export async function confirmOwnerIdentityMedia(mediaId: string, action: 'BEGIN' | 'COMPLETE') {
  const { data, error } = await supabase.rpc('service_owner_identity_media_confirm_v1', {
    p_media_id: mediaId,
    p_action: action,
  });
  if (error) throw error;
  return data as OwnerIdentityMedia;
}

export async function readOwnerIdentityMedia(mediaId: string) {
  const session = (await supabase.auth.getSession()).data.session;
  const scope = session ? `${session.user.id}:${session.access_token}` : null;
  if (scope !== ownerIdentityMediaScope) {
    ownerIdentityMediaScope = scope;
    ownerIdentityMediaCache.clear();
  }
  if (!mediaId || !scope || !session) throw new Error('Owner identity media requires a signed-in session.');

  const cached = ownerIdentityMediaCache.get(mediaId);
  if (cached?.url && Date.now() < cached.expiresAt) return { url: cached.url };
  if (cached?.pending) return cached.pending.then((url) => ({ url }));

  const entry: SignedOwnerMediaEntry = cached ?? { expiresAt: 0 };
  ownerIdentityMediaCache.set(mediaId, entry);
  const accessToken = session.access_token;
  entry.pending = (async () => {
    const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/owner-identity-media`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action: 'read', mediaId }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
      throw new Error(body?.error?.message || `Owner identity media is unavailable (${response.status}).`);
    }
    const result = await response.json() as SignedOwnerMedia;
    if (scope !== ownerIdentityMediaScope || ownerIdentityMediaCache.get(mediaId) !== entry) {
      throw new Error('The active account changed.');
    }
    if (!result.url || !Number.isFinite(result.expiresIn) || result.expiresIn <= 0) {
      throw new Error('Invalid owner identity media response.');
    }
    entry.url = result.url;
    entry.expiresAt = Date.now() + Math.max(0, result.expiresIn * 1000 - 30_000);
    return result.url;
  })().finally(() => {
    entry.pending = undefined;
  });

  return entry.pending.then((url) => ({ url }));
}

export async function uploadOwnerIdentityMedia(input: {
  verificationId: string;
  category: 'PHOTO' | 'DOCUMENT';
  documentType?: string;
  documentDescription?: string;
  captureSource: 'CAMERA' | 'UPLOAD';
  file: File;
  replacesMediaId?: string;
}) {
  const requestKey = crypto.randomUUID();
  const digest = await crypto.subtle.digest('SHA-256', await input.file.arrayBuffer());
  const sha256 = Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const session = (await supabase.auth.getSession()).data.session;
  const endpoint = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/owner-identity-media`;
  const headers = {
    Authorization: `Bearer ${session?.access_token}`,
    'Content-Type': 'application/json',
  };
  const reserveResponse = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: 'reserve',
      verificationId: input.verificationId,
      requestKey,
      category: input.category,
      documentType: input.documentType ?? null,
      documentDescription: input.documentDescription ?? null,
      captureSource: input.captureSource,
      filename: input.file.name,
      mime: input.file.type,
      bytes: input.file.size,
      sha256,
      replacesMediaId: input.replacesMediaId ?? null,
      bucket: undefined,
    }),
  });
  if (!reserveResponse.ok) {
    const body = await reserveResponse.json().catch(() => null) as { error?: { message?: string } } | null;
    const message = body?.error?.message || `Owner identity media reservation failed (${reserveResponse.status}).`;
    if (message.includes('An owner photograph already exists')) {
      const refreshed = await getOwnerIdentity();
      const existing = refreshed.media.find((item) => item.category === 'PHOTO');
      if (existing?.upload_status === 'VERIFIED') {
        throw new Error('Owner photograph already exists. Use Replace Photo instead.');
      }
    }
    throw new Error(message);
  }
  const reservation = await reserveResponse.json() as { media: OwnerIdentityMedia & { upload_key: string }; uploadUrl: string };
  const uploadResponse = await fetch(reservation.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': input.file.type },
    body: input.file,
  });
  if (!uploadResponse.ok) throw new Error(`Owner identity media upload failed (${uploadResponse.status}).`);
  const confirmResponse = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'confirm', mediaId: reservation.media.id }),
  });
  if (!confirmResponse.ok) {
    const body = await confirmResponse.json().catch(() => null) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message || `Owner identity media confirmation failed (${confirmResponse.status}).`);
  }
  const confirmed = await confirmResponse.json() as { media: OwnerIdentityMedia };
  return confirmed.media;
}
