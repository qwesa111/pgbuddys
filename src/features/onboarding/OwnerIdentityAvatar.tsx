import { Check } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { getOwnerIdentity, readOwnerIdentityMedia, type OwnerIdentityState } from './ownerIdentityApi';
import './ownerIdentityAvatar.css';

const EMPTY_IDENTITY: OwnerIdentityState = {
  verification: null,
  effectiveApprovedVerification: null,
  effectiveApprovedMedia: [],
  media: [],
};

export function OwnerIdentityAvatar({
  name,
  size = 44,
  className = '',
  refreshKey = 0,
  mediaId,
  verified,
}: {
  name: string;
  size?: number;
  className?: string;
  refreshKey?: string | number;
  mediaId?: string | null;
  verified?: boolean;
}) {
  const [identity, setIdentity] = useState<OwnerIdentityState>(EMPTY_IDENTITY);
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [identityLoaded, setIdentityLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    setIdentityLoaded(false);
    const refresh = () => {
      void getOwnerIdentity()
        .then((next) => {
          if (active) {
            setIdentity(next);
            setIdentityLoaded(true);
          }
        })
        .catch(() => {
          if (active) setIdentityLoaded(true);
        });
    };
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('owner-identity-updated', refresh);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
      window.removeEventListener('owner-identity-updated', refresh);
    };
  }, [refreshKey]);

  const approvedMediaId = mediaId
    ?? identity.effectiveApprovedMedia.find((item) => item.category === 'PHOTO' && item.upload_status === 'VERIFIED')?.id
    ?? null;
  const isVerified = verified ?? identity.effectiveApprovedVerification?.status === 'APPROVED';
  const approvedIdentity = useMemo(() => isVerified && Boolean(approvedMediaId), [approvedMediaId, isVerified]);

  useEffect(() => {
    let active = true;
    setUrl('');
    setFailed(false);
    setLoaded(false);
    if (!approvedIdentity || !approvedMediaId) return;
    void readOwnerIdentityMedia(approvedMediaId)
      .then((result) => {
        if (active) setUrl(result.url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => { active = false; };
  }, [approvedIdentity, approvedMediaId]);

  const initials = name.trim().split(/\s+/).filter(Boolean).map((part) => part[0]).join('').slice(0, 2).toUpperCase() || 'PG';

  return (
    <span
      className={`owner-identity-avatar ${isVerified ? 'is-verified' : ''} ${className}`}
      style={{ width: size, height: size }}
      aria-label={isVerified ? `${name || 'Owner'} - Verified Owner` : name || 'Owner'}
    >
      {url && !failed ? (
        <img
          src={url}
          alt=""
          className={loaded ? 'is-loaded' : ''}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="owner-identity-avatar-fallback">{identityLoaded || mediaId !== undefined ? initials : ''}</span>
      )}
      {isVerified && (
        <span className="owner-identity-avatar-badge" aria-label="Verified Owner">
          <Check aria-hidden="true" />
        </span>
      )}
    </span>
  );
}
