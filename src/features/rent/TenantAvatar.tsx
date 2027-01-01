import React, { useEffect, useState } from 'react';
import { readTenantPhoto } from '../../lib/tenantPhoto';
import { useAuth } from '../../auth/AuthContext';

export function TenantAvatar({
  mediaId,
  name,
  size = 44,
}: {
  mediaId: string | null;
  name: string;
  size?: number;
}) {
  const { user } = useAuth();
  const identity = `${user?.id ?? ''}:${mediaId ?? ''}`;
  const [photo, setPhoto] = useState({ identity: '', url: '' });
  const url = photo.identity === identity ? photo.url : '';
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setFailed(false);
    if (!mediaId || !user?.id) return () => { active = false; };
    void readTenantPhoto(mediaId)
      .then((value) => { if (active) setPhoto({ identity, url: value }); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [mediaId, user?.id, identity]);
  const initials = name.trim().split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase() || 'PG';
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#D1FAE5] text-[#065F46] font-semibold"
      style={{ width: size, height: size }}
    >
      {url && !failed
        ? <img src={url} alt="" className="h-full w-full object-cover" onError={() => setFailed(true)} />
        : initials}
    </span>
  );
}
