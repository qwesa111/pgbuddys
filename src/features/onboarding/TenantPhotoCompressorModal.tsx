import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { X } from 'lucide-react';
import { buildPGBuddyCompressorUrl, IMAGE_COMPRESSOR_ORIGIN } from '../../lib/imageCompressor';
import { TenantPhotoDiagnostics } from './TenantPhotoDiagnostics';
import './TenantPhotoCompressorModal.css';

const CLOSE_ANIMATION_MS = 220;
const LOAD_TIMEOUT_MS = 25000;
const PROTOCOL_VERSION = 1;
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 50_000_000;
const MAX_IMAGE_EDGE = 32_768;
const SELECTION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

type PhotoReadyPayload = {
  type: 'PGBUDDY_PHOTO_READY';
  protocolVersion: number;
  requestId: string;
  selectionId: string;
  blob: Blob;
  filename: string;
  mimeType: 'image/webp';
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
  source: 'gallery' | 'camera';
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeFilename(filename: string): string {
  const safe = filename
    .replace(/[\u0000-\u001F\u007F<>:"/\\|?*]/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 120);
  const base = safe.replace(/\.webp$/i, '') || 'tenant-photo';
  return `${base}.webp`;
}

async function isWebPBlob(blob: Blob): Promise<boolean> {
  const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  return String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF'
    && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
}

async function validatePhoto(payload: PhotoReadyPayload, mediaPurpose: 'document' | 'photo' | 'expense-bill' | 'property-photo'): Promise<File> {
  const maxBytes = mediaPurpose === 'document'
    || mediaPurpose === 'expense-bill'
    || mediaPurpose === 'property-photo'
    ? 5 * 1024 * 1024
    : MAX_PHOTO_BYTES;
  if (!(payload.blob instanceof Blob) || payload.blob.size < 1 || payload.blob.size > maxBytes) {
    throw new Error(`The compressed photograph is empty or exceeds ${mediaPurpose === 'document'
      || mediaPurpose === 'expense-bill'
      || mediaPurpose === 'property-photo' ? '5' : '3'} MB.`);
  }
  if (payload.blob.size !== payload.compressedBytes) {
    throw new Error('The compressed photograph size does not match the received metadata.');
  }
  if (payload.mimeType !== 'image/webp' || payload.blob.type !== 'image/webp') {
    throw new Error('The received photograph is not a WebP image.');
  }
  if (!await isWebPBlob(payload.blob)) {
    throw new Error('The received file is not a valid WebP image.');
  }
  if (!Number.isSafeInteger(payload.width) || payload.width < 1
    || !Number.isSafeInteger(payload.height) || payload.height < 1
    || payload.width > MAX_IMAGE_EDGE || payload.height > MAX_IMAGE_EDGE
    || payload.width * payload.height > MAX_IMAGE_PIXELS) {
    throw new Error('The received photograph has invalid dimensions.');
  }
  if (!Number.isSafeInteger(payload.originalBytes) || payload.originalBytes < payload.blob.size
    || !Number.isSafeInteger(payload.compressedBytes) || payload.compressedBytes !== payload.blob.size) {
    throw new Error('The received photograph metadata is invalid.');
  }
  if (typeof payload.filename !== 'string' || !payload.filename.trim()
    || (payload.source !== 'gallery' && payload.source !== 'camera')) {
    throw new Error('The received photograph metadata is invalid.');
  }
  if (typeof createImageBitmap !== 'function') {
    throw new Error('This browser cannot safely validate photographs.');
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(payload.blob);
  } catch {
    throw new Error('The received photograph could not be decoded.');
  }
  try {
    if (bitmap.width !== payload.width || bitmap.height !== payload.height
      || bitmap.width < 1 || bitmap.height < 1) {
      throw new Error('The received photograph dimensions could not be verified.');
    }
  } finally {
    bitmap.close();
  }
  return new File([payload.blob], sanitizeFilename(payload.filename), {
    type: 'image/webp',
    lastModified: Date.now(),
  });
}

export function TenantPhotoCompressorModal({
  onClose,
  onPhotoReceived,
  mediaPurpose = 'photo',
  initialMode = 'upload',
}: {
  onClose: () => void;
  onPhotoReceived: (file: File, source: 'CAMERA' | 'UPLOAD') => void;
  mediaPurpose?: 'document' | 'photo' | 'expense-bill' | 'property-photo';
  initialMode?: 'upload' | 'camera';
}) {
  const [visible, setVisible] = useState(false);
  const [closing, setClosing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loadState, setLoadState] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const [iframeMounted, setIframeMounted] = useState(false);
  const [isolated, setIsolated] = useState(false);
  const [protocolError, setProtocolError] = useState('');
  const isolatedRef = useRef(isolated);
  isolatedRef.current = isolated;
  const content = useRef<HTMLDivElement>(null);
  const modal = useRef<HTMLElement>(null);
  const iframe = useRef<HTMLIFrameElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  const onPhotoReceivedRef = useRef(onPhotoReceived);
  const closingRef = useRef(false);
  const requestIdRef = useRef(crypto.randomUUID());
  const activeRef = useRef(true);
  const readySentRef = useRef(false);
  const receivedSelectionRef = useRef<string | null>(null);
  onCloseRef.current = onClose;
  onPhotoReceivedRef.current = onPhotoReceived;

  const close = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    const requestId = activeRef.current ? requestIdRef.current : null;
    activeRef.current = false;
    readySentRef.current = false;
    if (requestId) {
      iframe.current?.contentWindow?.postMessage({
        type: 'PGBUDDY_COMPRESSOR_CANCEL',
        protocolVersion: PROTOCOL_VERSION,
        requestId,
      }, IMAGE_COMPRESSOR_ORIGIN);
    }
    if ((isolatedRef.current && window.matchMedia('(max-width: 767px)').matches)
      || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onCloseRef.current();
      return;
    }
    setClosing(true);
    closeTimer.current = window.setTimeout(() => onCloseRef.current(), CLOSE_ANIMATION_MS);
  };

  useEffect(() => {
    activeRef.current = true;
    readySentRef.current = false;
    const onMessage = (event: MessageEvent) => {
      if (!activeRef.current || event.origin !== IMAGE_COMPRESSOR_ORIGIN
        || event.source !== iframe.current?.contentWindow || !isRecord(event.data)) return;
      const message = event.data;
      if (message.protocolVersion !== PROTOCOL_VERSION || message.type === undefined) return;

      if (message.type === 'PGBUDDY_COMPRESSOR_READY') {
        const requestId = message.requestId;
        if (requestId !== undefined && requestId !== requestIdRef.current) return;
        readySentRef.current = true;
        iframe.current?.contentWindow?.postMessage({
          type: 'PGBUDDY_COMPRESSOR_INIT',
          protocolVersion: PROTOCOL_VERSION,
          requestId: requestIdRef.current,
          purpose: mediaPurpose,
        }, IMAGE_COMPRESSOR_ORIGIN);
        return;
      }

      if (message.requestId !== requestIdRef.current || !readySentRef.current) return;

      if (message.type === 'PGBUDDY_COMPRESSOR_CANCEL') {
        close();
        return;
      }

      if (message.type === 'PGBUDDY_PHOTO_REJECTED') {
        if (typeof message.selectionId === 'string'
          && SELECTION_ID_PATTERN.test(message.selectionId)
          && receivedSelectionRef.current !== message.selectionId) {
          setProtocolError('The compressed photograph was rejected. Please select the photograph again.');
        }
        return;
      }

      if (message.type !== 'PGBUDDY_PHOTO_READY') return;
      const selectionId = message.selectionId;
      if (typeof selectionId !== 'string' || !SELECTION_ID_PATTERN.test(selectionId)
        || receivedSelectionRef.current === selectionId) return;

      const payload = message as unknown as PhotoReadyPayload;
      void validatePhoto(payload, mediaPurpose).then((file) => {
        if (!activeRef.current || receivedSelectionRef.current === selectionId
          || requestIdRef.current !== payload.requestId) return;
        try {
          onPhotoReceivedRef.current(file, payload.source === 'camera' ? 'CAMERA' : 'UPLOAD');
          receivedSelectionRef.current = selectionId;
          activeRef.current = false;
          iframe.current?.contentWindow?.postMessage({
            type: 'PGBUDDY_PHOTO_RECEIVED',
            protocolVersion: PROTOCOL_VERSION,
            requestId: requestIdRef.current,
            selectionId,
          }, IMAGE_COMPRESSOR_ORIGIN);
          close();
        } catch {
          iframe.current?.contentWindow?.postMessage({
            type: 'PGBUDDY_PHOTO_REJECTED',
            protocolVersion: PROTOCOL_VERSION,
            requestId: requestIdRef.current,
            selectionId,
          }, IMAGE_COMPRESSOR_ORIGIN);
        }
      }).catch(() => {
        if (!activeRef.current || requestIdRef.current !== payload.requestId) return;
        iframe.current?.contentWindow?.postMessage({
          type: 'PGBUDDY_PHOTO_REJECTED',
          protocolVersion: PROTOCOL_VERSION,
          requestId: requestIdRef.current,
          selectionId,
        }, IMAGE_COMPRESSOR_ORIGIN);
      });
    };
    window.addEventListener('message', onMessage);
    return () => {
      activeRef.current = false;
      readySentRef.current = false;
      window.removeEventListener('message', onMessage);
    };
  }, []);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const root = document.getElementById('root');
    const previousInert = root?.inert;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = 'hidden';
    if (root) root.inert = true;
    let mountFrame = 0;
    const frame = window.requestAnimationFrame(() => {
      setVisible(true);
      closeButton.current?.focus();
      // Mount only after the visible modal has had a layout opportunity.
      // Resize/orientation changes use CSS; they must not reload this frame.
      mountFrame = window.requestAnimationFrame(() => setIframeMounted(true));
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    let active = true;
    let backButton: Awaited<ReturnType<typeof App.addListener>> | undefined;
    if (Capacitor.isNativePlatform()) {
      void App.addListener('backButton', close).then((listener) => {
        if (active) backButton = listener;
        else void listener.remove();
      });
    }

    return () => {
      active = false;
      window.cancelAnimationFrame(frame);
      window.cancelAnimationFrame(mountFrame);
      window.removeEventListener('keydown', onKeyDown);
      void backButton?.remove();
      document.body.style.overflow = previousOverflow;
      if (root) root.inert = previousInert ?? false;
      if (previousFocus?.isConnected) previousFocus.focus();
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!iframeMounted || loadState !== 'loading') return;
    const timer = window.setTimeout(() => setLoadState('failed'), LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [attempt, loadState, iframeMounted]);

  return createPortal(
    <div className={`tpcm-backdrop${isolated ? ' tpcm-isolated' : ''}${visible ? ' is-visible' : ''}${closing ? ' is-closing' : ''}`}>
      <section ref={modal} className="tpcm-modal" role="dialog" aria-modal="true" aria-labelledby="tpcm-title">
        <header className="tpcm-header">
          <h2 id="tpcm-title">Add Photograph</h2>
          <button ref={closeButton} type="button" className="tpcm-close" onClick={close} aria-label="Close Image Compressor">
            <X size={22} aria-hidden="true" />
          </button>
        </header>
        <div ref={content} className="tpcm-content">
          {iframeMounted && (
            <iframe
              ref={iframe}
              key={attempt}
              className={`tpcm-frame${loadState === 'loaded' ? ' is-loaded' : ''}`}
              src={buildPGBuddyCompressorUrl(mediaPurpose, initialMode)}
              title="Image Compressor"
              allow={`camera ${IMAGE_COMPRESSOR_ORIGIN}`}
              referrerPolicy="no-referrer"
              onLoad={() => setLoadState('loaded')}
              onError={() => setLoadState('failed')}
            />
          )}
          {loadState !== 'loaded' && (
            <div className="tpcm-loading" role={loadState === 'failed' ? 'alert' : 'status'}>
              {loadState === 'loading'
                ? <>
                  <span className="tpcm-spinner" aria-hidden="true" />
                  <span>Loading Image Compressor...</span>
                </>
                : <>
                  <span>Image Compressor could not be loaded.</span>
                  <button type="button" onClick={() => {
                    setLoadState('loading');
                    setAttempt((value) => value + 1);
                  }}>Retry</button>
                </>}
            </div>
          )}
          {protocolError && <p role="alert" className="tpcm-protocol-error">{protocolError}</p>}
        </div>
        <TenantPhotoDiagnostics modal={modal} body={content} iframe={iframe}
          attempt={attempt} loadState={loadState} iframeMounted={iframeMounted}
          isolated={isolated} onIsolationChange={setIsolated} />
      </section>
    </div>,
    document.body,
  );
}
