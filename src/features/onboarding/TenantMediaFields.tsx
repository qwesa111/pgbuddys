import React, { useEffect, useRef, useState } from 'react';
import { Camera, FileImage, FileText, Upload } from 'lucide-react';
import { documentTypes, MediaItem, onboardingError, onboardingRpc, Policy, tenantMedia, uploadTenantMedia } from './onboardingApi';
import { TenantPhotoCompressorModal } from './TenantPhotoCompressorModal';
import { readTenantPhoto } from '../../lib/tenantPhoto';
import { tenantPhotoCache } from '../../lib/tenantPhotoCache';

const MAX_TENANT_PHOTO_BYTES = 3 * 1024 * 1024;
const MAX_TENANT_PHOTO_EDGE = 1600;

export interface LocalMedia {
  key: string;
  file: File;
  category: 'DOCUMENT' | 'PHOTO';
  source: 'CAMERA' | 'UPLOAD';
  documentType?: string;
  description?: string;
  mediaId?: string;
  replacesMediaId?: string;
  verified?: boolean;
  confirmationPending?: boolean;
  progress: number;
  error?: string;
}

function FilePreview({ file }: { file: File }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (file.type === 'application/pdf') return;
    const value = URL.createObjectURL(file);
    setUrl(value);
    return () => URL.revokeObjectURL(value);
  }, [file]);

  if (file.type === 'application/pdf') {
    return <div className="on-actions"><FileText size={20} /><span>{file.name}</span></div>;
  }
  return url ? <img className="on-photo" src={url} alt="Selected file preview" /> : null;
}

export function SecureMediaButton({ media, portrait = false }: { media: MediaItem; portrait?: boolean }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isPdf = media.mime === 'application/pdf';
  const isImage = media.mime.startsWith('image/');
  useEffect(() => {
    // An already loaded photograph remains visible after its download URL
    // expires; expiry only matters when requesting the image again.
    if (!url || portrait) return;
    const timer = window.setTimeout(() => setUrl(''), 55000);
    return () => window.clearTimeout(timer);
  }, [url, portrait]);

  return <div className="on-secure-file">
    {isPdf
      ? <div className="on-actions"><FileText size={20} /><strong>{media.filename}</strong></div>
      : <strong>{media.filename || (portrait ? 'Tenant photograph' : 'Government ID')}</strong>}
    <small>{media.status === 'VERIFIED' ? 'Uploaded (not government-verified)' : media.status}</small>
    {url && isImage && <img className="on-photo" src={url} alt={portrait ? 'Tenant photograph' : 'Government ID preview'} referrerPolicy="no-referrer" />}
    <button type="button" disabled={busy} onClick={async () => {
      setBusy(true);
      setError('');
      try {
        if (media.category === 'PHOTO') setUrl(await readTenantPhoto(media.id));
        else {
          const result = await tenantMedia<{ url: string }>('tenant-media-read-url', { mediaId: media.id });
          setUrl(result.url);
        }
      } catch (reason) {
        setError(onboardingError(reason));
      } finally {
        setBusy(false);
      }
    }}>{busy ? 'Authorizing...' : isPdf ? 'Prepare secure PDF view' : 'Secure View'}</button>
    {url && isPdf && <a href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">View PDF</a>}
    {url && !isPdf && !portrait && <a href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">Open / download document (link expires shortly)</a>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

export function CameraCapture({
  facing,
  filename,
  onCapture,
  onClose,
}: {
  facing: 'user' | 'environment';
  filename: string;
  onCapture: (file: File) => void;
  onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState(facing);
  const [captured, setCaptured] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!captured) return;
    const url = URL.createObjectURL(captured);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [captured]);

  useEffect(() => {
    let active = true;
    setReady(false);
    setError('');
    if (captured) return () => { active = false; };
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError('Camera preview is unavailable here. Use the upload button or device camera.');
      return () => { active = false; };
    }

    void navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facingMode } }, audio: false })
      .then(async (value) => {
        if (!active) {
          value.getTracks().forEach((track) => track.stop());
          return;
        }
        stream.current = value;
        if (video.current) {
          video.current.srcObject = value;
          await video.current.play();
          if (active) setReady(true);
        }
      })
      .catch(() => {
        if (active) setError('Camera permission denied or camera unavailable. Use the upload button instead.');
      });

    return () => {
      active = false;
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = null;
    };
  }, [captured, cameraAttempt, facingMode]);

  const capture = () => {
    const element = video.current;
    if (!element?.videoWidth || !element.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = element.videoWidth;
    canvas.height = element.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) {
      setError('Camera capture is unavailable. Use the upload button instead.');
      return;
    }
    context.drawImage(element, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) {
        setError('The photograph could not be captured. Please try again.');
        return;
      }
      setCaptured(new File([blob], filename, { type: 'image/jpeg' }));
      setReady(false);
    }, 'image/jpeg', 0.9);
  };

  return <div className="on-camera" role="group" aria-label="Camera capture">
    {captured && previewUrl
      ? <img className="on-photo" src={previewUrl} alt="Captured photograph preview" />
      : <video ref={video} playsInline muted autoPlay />}
    {error && <p role="alert">{error}</p>}
    <div className="on-actions">
      {captured
        ? <>
          <button type="button" onClick={() => {
            setCaptured(null);
            setPreviewUrl('');
            setCameraAttempt((attempt) => attempt + 1);
          }}>Retake</button>
          <button type="button" onClick={() => onCapture(captured)}>Confirm Photograph</button>
        </>
        : <>
          <button type="button" onClick={() => setFacingMode((mode) => mode === 'user' ? 'environment' : 'user')}>Switch Camera</button>
          <button type="button" disabled={!ready} onClick={capture}>Capture</button>
        </>}
      <button type="button" onClick={onClose}>Close camera</button>
    </div>
  </div>;
}

async function portraitImage(file: File): Promise<File> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error('Choose a JPEG, PNG or WebP photograph up to 10 MB.');
  }
  if (typeof createImageBitmap !== 'function') {
    throw new Error('This browser cannot safely optimize photographs. Try a current browser.');
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This file could not be decoded as a photograph.');
  }
  try {
    if (bitmap.width * bitmap.height > 50000000) throw new Error('This image is too large. Choose a smaller photo.');
    let width = Math.min(bitmap.width, MAX_TENANT_PHOTO_EDGE);
    let height = Math.max(1, Math.round(bitmap.height * width / bitmap.width));
    let quality = 0.88;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Photo processing unavailable.');
    for (let attempt = 0; attempt < 12; attempt += 1) {
      canvas.width = width;
      canvas.height = height;
      context.drawImage(bitmap, 0, 0, width, height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (!blob) throw new Error('Could not prepare this photo.');
      if (blob.size <= MAX_TENANT_PHOTO_BYTES) {
        return new File([blob], 'tenant-portrait.jpg', { type: 'image/jpeg', lastModified: Date.now() });
      }
      if (quality > 0.72) {
        quality = Math.max(0.72, quality - 0.08);
        continue;
      }
      const nextWidth = Math.max(640, Math.round(width * 0.88));
      if (nextWidth === width) {
        if (quality <= 0.5) break;
        quality = Math.max(0.5, quality - 0.06);
      } else {
        height = Math.max(1, Math.round(height * nextWidth / width));
        width = nextWidth;
        quality = 0.86;
      }
    }
    throw new Error('This photograph could not be compressed below 3 MB. Choose a smaller photograph.');
  } finally {
    bitmap.close();
  }
}

export function TenantMediaFields({
  id,
  category,
  policy,
  existing,
  local,
  setLocal,
  onRefresh,
  busy,
  setBusy,
}: {
  id: string;
  category: 'DOCUMENT' | 'PHOTO';
  policy: Policy;
  existing: MediaItem[];
  local: LocalMedia[];
  setLocal: React.Dispatch<React.SetStateAction<LocalMedia[]>>;
  onRefresh: () => Promise<void>;
  busy: boolean;
  setBusy: (value: boolean) => void;
}) {
  const [documentType, setDocumentType] = useState('AADHAAR');
  const [description, setDescription] = useState('');
  const [compressorOpen, setCompressorOpen] = useState(false);
  const [documentCompressorOpen, setDocumentCompressorOpen] = useState(false);
  const [compressorError, setCompressorError] = useState('');
  const [error, setError] = useState('');
  const uploadInFlight = useRef(false);
  const relevant = local.filter((item) => item.category === category);
  const stored = existing.filter((item) => item.category === category && !local.some((file) => file.mediaId === item.id));
  const count = relevant.length + stored.length;
  const limit = category === 'PHOTO' ? policy.photoFiles : policy.documentFiles;

  const add = async (file: File, source: 'CAMERA' | 'UPLOAD') => {
    setError('');
    setBusy(true);
    try {
      if (count >= limit) throw new Error('Remove the existing file before replacing it.');
      if (category === 'DOCUMENT' && documentType === 'OTHER' && !description.trim()) {
        throw new Error('Describe the government ID type.');
      }
      const prepared = category === 'PHOTO' ? await portraitImage(file) : file;
      const max = category === 'PHOTO'
        ? MAX_TENANT_PHOTO_BYTES
        : prepared.type === 'application/pdf' ? policy.pdfBytes : policy.imageBytes;
      if (!['image/jpeg', 'image/png', 'image/webp', ...(category === 'DOCUMENT' ? ['application/pdf'] : [])]
        .includes(prepared.type) || prepared.size < 1 || prepared.size > max) {
        throw new Error(`Choose a supported file up to ${max / 1024 / 1024} MB.`);
      }
      setLocal((items) => [...items, {
        key: crypto.randomUUID(),
        file: prepared,
        category,
        source,
        documentType: category === 'DOCUMENT' ? documentType : undefined,
        description: description.trim(),
        progress: 0,
      }]);
    } catch (reason) {
      setError(onboardingError(reason));
      throw reason;
    } finally {
      setBusy(false);
    }
  };

  const update = (key: string, patch: Partial<LocalMedia>) => {
    setLocal((items) => items.map((item) => item.key === key ? { ...item, ...patch } : item));
  };

  const remove = async (mediaId?: string, key?: string) => {
    setBusy(true);
    setError('');
    try {
      if (mediaId) {
        await onboardingRpc('tenant_media_remove_v1', { p_media: mediaId });
        tenantPhotoCache.invalidate(mediaId);
      }
      if (key) setLocal((items) => items.filter((item) => item.key !== key));
      await onRefresh();
    } catch (reason) {
      setError(onboardingError(reason));
    } finally {
      setBusy(false);
    }
  };

  const retryConfirmation = async (mediaId: string) => {
    setBusy(true);
    setError('');
    try {
      const result = await tenantMedia<{ verified?: boolean; pending?: boolean }>('tenant-media-confirm', { mediaId });
      if (result.pending) {
        await onRefresh();
        setError('Upload confirmation is still in progress. Retry shortly.');
        return;
      }
      if (!result.verified) throw new Error('Upload confirmation was not completed. Retry shortly.');
      await onRefresh();
    } catch (reason) {
      setError(onboardingError(reason));
    } finally {
      setBusy(false);
    }
  };

  return <div className="on-fields">
    {category === 'DOCUMENT'
      ? <>
        <p>Upload at least one government ID. Aadhaar is optional; prefer a masked copy. Images: 5 MB; PDFs: 10 MB; up to three files, including optional front/back images.</p>
        <label>Government ID Type
          <select value={documentType} onChange={(event) => setDocumentType(event.target.value)}>
            {Object.entries(documentTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {documentType === 'OTHER' && <label>ID Description
          <input maxLength={200} value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>}
        <div className="on-actions">
          <button type="button" disabled={busy || count >= limit} onClick={() => setDocumentCompressorOpen(true)}>
            <Camera size={18} /> Live Capture Photo
          </button>
          <label className="on-upload">
            <Upload size={18} /> Choose File
            <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf"
              disabled={busy || count >= limit}
              onChange={(event) => {
                const input = event.currentTarget;
                const file = input.files?.[0];
                input.value = '';
                if (file) void add(file, 'UPLOAD').catch(() => undefined);
              }} />
          </label>
        </div>
        {documentCompressorOpen && <TenantPhotoCompressorModal
          mediaPurpose="document"
          onClose={() => setDocumentCompressorOpen(false)}
          onPhotoReceived={(file, source) => {
            setDocumentCompressorOpen(false);
            void add(file, source).catch(() => undefined);
          }}
        />}
      </>
      : <>
        <div className="on-photo-placeholder"><Camera size={42} /><span>Confirm a clear tenant photograph</span></div>
        <p>A camera photograph is not identity verification or verified liveness.</p>
        <button type="button" disabled={busy} onClick={() => {
          setCompressorError('');
          setCompressorOpen(true);
        }}>
          {relevant.length ? 'Change Photo' : '+ Add Photo'}
        </button>
        {compressorError && <p role="alert" className="on-error">{compressorError}</p>}
        {compressorOpen && <TenantPhotoCompressorModal
          onClose={() => setCompressorOpen(false)}
          mediaPurpose="photo"
          onPhotoReceived={(file, source) => {
            setCompressorError('');
            setError('');
            setLocal((items) => [
              ...items.filter((item) => item.category !== 'PHOTO'),
              {
                key: crypto.randomUUID(),
                file,
                category: 'PHOTO',
                source,
                progress: 0,
                replacesMediaId: stored.find((media) => media.status === 'VERIFIED')?.id,
              },
            ]);
          }}
        />}
      </>}

    {stored.map((media) => {
      const leaseActive = media.status === 'FINALIZING'
        && !!media.finalizationExpiresAt
        && new Date(media.finalizationExpiresAt).getTime() > Date.now();
      return <div key={media.id} className="on-panel">
        {media.status === 'VERIFIED'
          ? <SecureMediaButton media={media} portrait={category === 'PHOTO'} />
          : <><FileImage size={20} /><span>{media.filename}</span><small>{media.status === 'FINALIZING' && leaseActive ? 'Confirmation in progress' : 'Incomplete upload'}</small></>}
        <div className="on-actions">
          {['PENDING', 'FINALIZING', 'FAILED'].includes(media.status) && <button type="button" disabled={busy || leaseActive} onClick={() => void retryConfirmation(media.id)}>
            {leaseActive ? 'Confirmation in progress' : 'Retry confirmation'}
          </button>}
          <button type="button" disabled={busy || leaseActive} onClick={() => {
            if (!window.confirm(`Delete this ${category === 'PHOTO' ? 'photograph' : 'government ID'}?`)) return;
            void remove(media.id);
          }}>{leaseActive ? 'Delete temporarily unavailable' : 'Delete'}</button>
        </div>
      </div>;
    })}

    {relevant.map((item) => <div key={item.key} className="on-panel">
      <FileImage size={20} /><span>{item.file.name}</span><FilePreview file={item.file} />
      {category === 'PHOTO' && <small>{item.file.size.toLocaleString()} bytes (compressed WebP)</small>}
      <progress value={item.progress} max={100} aria-label="Upload progress" />
      <small>{item.verified ? 'Uploaded (not government-verified)' : `${item.progress}%`}</small>
      {item.error && <p role="alert">{item.error}</p>}
      <div className="on-actions">
        {!item.verified && <button type="button" disabled={busy} onClick={async () => {
          if (busy || uploadInFlight.current) return;
          uploadInFlight.current = true;
          setBusy(true);
          update(item.key, { error: '' });
          try {
            const mediaId = await uploadTenantMedia(
              id,
              item.key,
              item.file,
              {
                category,
                documentType: item.documentType,
                description: item.description,
                captureSource: category === 'PHOTO' ? item.source : undefined,
                replacesMediaId: item.replacesMediaId,
              },
              (progress) => update(item.key, { progress }),
              (mediaId) => update(item.key, { mediaId }),
              (confirmationPending) => update(item.key, { confirmationPending }),
            );
            update(item.key, { mediaId, verified: true, confirmationPending: false, progress: 100 });
            if (item.replacesMediaId) tenantPhotoCache.invalidate(item.replacesMediaId);
            await onRefresh();
            setLocal((items) => items.filter((current) => current.key !== item.key));
          } catch (reason) {
            const message = onboardingError(reason);
            if (item.replacesMediaId && /upload expired or removed/i.test(message)) {
              update(item.key, {
                key: crypto.randomUUID(),
                mediaId: undefined,
                confirmationPending: false,
                progress: 0,
                error: 'The expired reservation was closed. Retry to create a fresh replacement reservation.',
              });
            } else {
              update(item.key, { error: message });
            }
          } finally {
            uploadInFlight.current = false;
            setBusy(false);
          }
        }}>{item.error ? 'Retry Upload' : category === 'PHOTO' ? 'Upload' : 'Upload Document'}</button>}
        <button type="button" disabled={busy || item.confirmationPending} onClick={() => void remove(item.mediaId, item.key)}>
          {category === 'PHOTO' ? 'Remove / Retake' : 'Remove / Replace'}
        </button>
      </div>
    </div>)}

    {error && <p role="alert">{error}</p>}
  </div>;
}
