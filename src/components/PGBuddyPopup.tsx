import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  Download,
  ImagePlus,
  Loader2,
  RefreshCw,
  RotateCcw,
  SwitchCamera,
  Upload,
  X,
} from 'lucide-react';
import type { CompressionResult } from '../types';
import { compressPhotoForPGBuddy, triggerBlobDownload } from '../lib/compressionEngine';
import { formatBytes, formatDimensions, formatReductionPercent } from '../lib/formatters';
import {
  parseIncomingPGBuddyMessage,
  postToPGBuddyParent,
  resolveInitialParentOrigin,
  getPGBuddyPurposeFromUrl,
  type PGBuddyMode,
} from '../lib/pgbuddyBridge';

type PopupStage =
  | 'select'
  | 'camera-init'
  | 'camera-live'
  | 'camera-error'
  | 'compressing'
  | 'preview'
  | 'uploading'
  | 'upload-error'
  | 'compress-error'
  | 'success';

interface CompressedPhotoState {
  originalSize: number;
  compressedSize: number;
  width: number;
  height: number;
  fileName: string;
  previewUrl: string;
  blob: Blob;
}

interface PGBuddyPopupProps {
  mode: PGBuddyMode;
  embedded?: boolean;
  onClose?: () => void;
}

export function PGBuddyPopup({ mode, embedded = true, onClose }: PGBuddyPopupProps) {
  const purpose = getPGBuddyPurposeFromUrl();
  const [cameraContext, setCameraContext] = useState(false);
  const effectiveCameraMode = mode === 'camera' || cameraContext;
  const billPurpose = purpose === 'expense-bill';
  const [stage, setStage] = useState<PopupStage>(mode === 'camera' ? 'camera-init' : 'select');
  const [compressed, setCompressed] = useState<CompressedPhotoState | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cameraErrorTitle, setCameraErrorTitle] = useState<string>('Camera unavailable');
  const [needsGesture, setNeedsGesture] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [canSwitchCamera, setCanSwitchCamera] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [flashActive, setFlashActive] = useState(false);
  const [downloadedFeedback, setDownloadedFeedback] = useState(false);
  const [isEmbeddedReady, setIsEmbeddedReady] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [isVideoReady, setIsVideoReady] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const lastFileRef = useRef<File | null>(null);
  const uploadInFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const cameraRequestIdRef = useRef(0);

  // Strict postMessage handshake state (only active when embedded in PGBuddy iframe)
  const parentOriginRef = useRef<string | null>(null);
  const requestIdRef = useRef<string | null>(null);

  const stopCamera = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      streamRef.current = null;
    }
    const video = videoRef.current;
    if (video) {
      video.srcObject = null;
    }
    setIsVideoReady(false);
  }, []);

  const revokePreview = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  }, []);

  // Sync theme with system preference only when running as standalone embedded iframe
  useEffect(() => {
    if (!embedded) return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const params = new URLSearchParams(window.location.search);
    const forcedTheme = params.get('theme');
    const applyTheme = () => {
      const useDark =
        forcedTheme === 'dark' || (forcedTheme !== 'light' && media.matches);
      document.documentElement.classList.toggle('dark', useDark);
    };
    applyTheme();
    media.addEventListener('change', applyTheme);
    return () => media.removeEventListener('change', applyTheme);
  }, [embedded]);

  // Register strict postMessage listener only when embedded for PGBuddy integration
  useEffect(() => {
    if (!embedded) return;

    const handleMessage = (event: MessageEvent) => {
      const msg = parseIncomingPGBuddyMessage(
        event,
        parentOriginRef.current,
        requestIdRef.current
      );
      if (!msg) return;

      if (msg.type === 'PGBUDDY_COMPRESSOR_INIT') {
        parentOriginRef.current = event.origin;
        requestIdRef.current = msg.requestId;
        if (msg.purpose) setCameraContext(false);
        setIsEmbeddedReady(true);
        return;
      }

      if (msg.type === 'PGBUDDY_PHOTO_RECEIVED') {
        uploadInFlightRef.current = false;
        setErrorMessage(null);
        setStage('success');
        return;
      }

      if (msg.type === 'PGBUDDY_PHOTO_REJECTED') {
        uploadInFlightRef.current = false;
        setErrorMessage('PGBuddy rejected the compressed photograph. Please choose it again.');
        setStage('upload-error');
      }
    };

    window.addEventListener('message', handleMessage);

    const initialOrigin = resolveInitialParentOrigin();
    if (initialOrigin) {
      postToPGBuddyParent(
        {
          type: 'PGBUDDY_COMPRESSOR_READY',
          protocolVersion: 1,
          mode,
          source: 'pgbuddy',
        },
        initialOrigin
      );
    }

    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [embedded, mode]);

  // Always release camera tracks, object URLs, and pending compression on unmount / page hide
  useEffect(() => {
    mountedRef.current = true;
    const handlePageHide = () => stopCamera();
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      mountedRef.current = false;
      cameraRequestIdRef.current += 1;
      window.removeEventListener('pagehide', handlePageHide);
      abortRef.current?.abort();
      stopCamera();
      revokePreview();
    };
  }, [stopCamera, revokePreview]);

  const attachStreamToVideo = useCallback((video: HTMLVideoElement | null) => {
    videoRef.current = video;
    if (!video) return;
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.muted = true;
    const stream = streamRef.current;
    if (stream && video.srcObject !== stream) {
      video.srcObject = stream;
      video.play().catch(() => {
        // Ignore autoplay rejection; metadata handler retries
      });
    }
  }, []);

  // Re-sync active MediaStream whenever entering live viewfinder
  useEffect(() => {
    if (stage !== 'camera-live') return;
    attachStreamToVideo(videoRef.current);
  }, [stage, attachStreamToVideo]);

  const startCamera = useCallback(
    async (targetFacing: 'user' | 'environment' = facingMode) => {
      const reqId = ++cameraRequestIdRef.current;
      stopCamera();
      setErrorMessage(null);
      setNeedsGesture(false);
      setIsVideoReady(false);
      setStage('camera-init');

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        const isInsecure =
          typeof window !== 'undefined' &&
          !window.isSecureContext &&
          window.location.hostname !== 'localhost' &&
          window.location.hostname !== '127.0.0.1';
        setCameraErrorTitle('Camera not supported');
        setErrorMessage(
          isInsecure
            ? 'Live camera requires a secure HTTPS connection.'
            : 'This browser does not support live camera capture. Please open in Chrome, Safari, or Edge.'
        );
        setStage('camera-error');
        return;
      }

      const constraintCandidates: MediaStreamConstraints[] = [
        {
          audio: false,
          video: {
            facingMode: { ideal: targetFacing },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
        },
        {
          audio: false,
          video: { facingMode: { ideal: targetFacing } },
        },
        {
          audio: false,
          video: true,
        },
      ];

      let stream: MediaStream | null = null;
      let lastError: unknown = null;

      for (const constraints of constraintCandidates) {
        try {
          stream = await navigator.mediaDevices.getUserMedia(constraints);
          break;
        } catch (err) {
          lastError = err;
          const name = err instanceof DOMException ? err.name : '';
          // Permission/security blocks won't succeed on simpler constraints
          if (
            name === 'NotAllowedError' ||
            name === 'PermissionDeniedError' ||
            name === 'SecurityError' ||
            name === 'NotReadableError' ||
            name === 'TrackStartError'
          ) {
            break;
          }
        }
      }

      // If unmounted or a newer camera request started while waiting, release tracks immediately
      if (!mountedRef.current || reqId !== cameraRequestIdRef.current) {
        if (stream) {
          stream.getTracks().forEach((track) => {
            try {
              track.stop();
            } catch {
              // Ignore
            }
          });
        }
        return;
      }

      if (!stream) {
        const name = lastError instanceof DOMException ? lastError.name : '';
        if (name === 'SecurityError') {
          setCameraErrorTitle('Camera blocked by browser');
          setErrorMessage(
            'Camera access is restricted in this frame. Open the page directly in a browser tab or allow camera permissions.'
          );
          setNeedsGesture(true);
        } else if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraErrorTitle('Camera access needed');
          setErrorMessage(
            'Allow camera access in your browser prompt or site settings to capture a live photograph.'
          );
          setNeedsGesture(true);
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraErrorTitle('No camera found');
          setErrorMessage('No camera device was detected on this device.');
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          setCameraErrorTitle('Camera is busy');
          setErrorMessage(
            'Another app or tab is currently using the camera. Close it and try again.'
          );
        } else {
          setCameraErrorTitle('Could not start camera');
          setErrorMessage('Tap Enable Camera to try starting your camera again.');
          setNeedsGesture(true);
        }
        setStage('camera-error');
        return;
      }

      streamRef.current = stream;
      setFacingMode(targetFacing);

      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = devices.filter((d) => d.kind === 'videoinput');
        if (mountedRef.current && reqId === cameraRequestIdRef.current) {
          setCanSwitchCamera(videoInputs.length > 1);
        }
      } catch {
        if (mountedRef.current && reqId === cameraRequestIdRef.current) {
          setCanSwitchCamera(false);
        }
      }

      if (mountedRef.current && reqId === cameraRequestIdRef.current) {
        setStage('camera-live');
      }
    },
    [facingMode, stopCamera]
  );

  // Immediately request camera permission in live camera mode
  useEffect(() => {
    if (!effectiveCameraMode) return;
    startCamera(purpose === 'document' || billPurpose ? 'environment' : 'user');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveCameraMode, purpose]);

  const runCompression = useCallback(
    async (file: File) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      lastFileRef.current = file;
      setErrorMessage(null);
      setDownloadedFeedback(false);
      setStage('compressing');

      try {
        const {
          info,
          result,
        }: {
          info: { width: number; height: number; sizeBytes: number; filename: string };
          result: CompressionResult;
        } = await compressPhotoForPGBuddy(file, {
          signal: controller.signal,
          maxBytes: purpose === 'document' || billPurpose ? 5 * 1024 * 1024 : 3_145_728,
        });

        if (controller.signal.aborted) {
          URL.revokeObjectURL(result.objectUrl);
          return;
        }

        revokePreview();
        previewUrlRef.current = result.objectUrl;

        setCompressed({
          originalSize: info.sizeBytes,
          compressedSize: result.sizeBytes,
          width: result.width,
          height: result.height,
          fileName: result.filename,
          previewUrl: result.objectUrl,
          blob: result.blob,
        });
        setStage('preview');
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Could not compress this photograph. Please try another photo.'
        );
        setStage('compress-error');
      }
    },
    [revokePreview]
  );

  const handleFileSelected = useCallback(
    (file: File | undefined) => {
      if (!file) return;
      runCompression(file);
    },
    [runCompression]
  );

  const handleCapturePhoto = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setErrorMessage('Camera feed is still warming up. Please try again.');
      return;
    }

    setFlashActive(true);
    window.setTimeout(() => setFlashActive(false), 220);

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setErrorMessage('Could not capture frame from camera.');
      setStage('compress-error');
      return;
    }

    // Save natural unmirrored frame
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    // Stop camera immediately after capture
    stopCamera();
    setStage('compressing');

    const rawBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png')
    );

    if (!rawBlob) {
      setErrorMessage('Failed to capture photograph from camera. Please try again.');
      setStage('compress-error');
      return;
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const file = new File([rawBlob], `photo_${stamp}.png`, {
      type: 'image/png',
    });
    runCompression(file);
  }, [runCompression, stopCamera]);

  const handleSwitchCamera = () => {
    const next = facingMode === 'user' ? 'environment' : 'user';
    startCamera(next);
  };

  const handleChangeOrRetake = () => {
    uploadInFlightRef.current = false;
    setErrorMessage(null);
    setDownloadedFeedback(false);
    revokePreview();
    setCompressed(null);
    if (effectiveCameraMode) {
      startCamera(facingMode);
    } else {
      setStage('select');
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
        fileInputRef.current.click();
      }
    }
  };

  const handleRetryCompression = () => {
    if (effectiveCameraMode && !lastFileRef.current) {
      startCamera(facingMode);
      return;
    }
    if (lastFileRef.current) {
      runCompression(lastFileRef.current);
    } else if (mode === 'upload') {
      setStage('select');
    } else {
      startCamera(facingMode);
    }
  };

  const handleDownload = () => {
    if (!compressed) return;
    triggerBlobDownload(compressed.blob, compressed.fileName);
    setDownloadedFeedback(true);
    window.setTimeout(() => setDownloadedFeedback(false), 2000);
  };

  const handleUploadPhoto = () => {
    if (!embedded || !compressed || uploadInFlightRef.current) return;

    if (!requestIdRef.current || !parentOriginRef.current || window.parent === window) {
      setErrorMessage(
        window.parent === window
          ? 'Open this tool from PGBuddy to complete photo upload.'
          : 'Waiting for secure connection with PGBuddy. Please try again.'
      );
      setStage('upload-error');
      return;
    }

    uploadInFlightRef.current = true;
    setErrorMessage(null);
    setStage('uploading');
    const selectionId = crypto.randomUUID();

    const sent = postToPGBuddyParent(
      {
        type: 'PGBUDDY_PHOTO_READY',
        protocolVersion: 1,
        requestId: requestIdRef.current,
        selectionId,
        filename: compressed.fileName,
        mimeType: 'image/webp',
        originalBytes: compressed.originalSize,
        compressedBytes: compressed.compressedSize,
        width: compressed.width,
        height: compressed.height,
        source: effectiveCameraMode ? 'camera' : 'gallery',
        blob: compressed.blob,
      },
      parentOriginRef.current
    );

    if (!sent) {
      uploadInFlightRef.current = false;
      setErrorMessage('Could not deliver the photograph to PGBuddy. Please retry.');
      setStage('upload-error');
    }
  };

  const handleClose = () => {
    if (stage === 'uploading') return;
    abortRef.current?.abort();
    stopCamera();
    revokePreview();
    uploadInFlightRef.current = false;

    if (embedded) {
      postToPGBuddyParent(
        {
          type: 'PGBUDDY_COMPRESSOR_CANCEL',
          protocolVersion: 1,
          requestId: requestIdRef.current,
          mode,
          source: 'pgbuddy',
        },
        parentOriginRef.current ?? resolveInitialParentOrigin()
      );
      return;
    }

    if (onClose) {
      setIsClosing(true);
      window.setTimeout(() => onClose(), 140);
    }
  };

  const title = effectiveCameraMode ? 'Live Camera' : 'Upload Photo';
  const reductionLabel = compressed
    ? formatReductionPercent(compressed.originalSize, compressed.compressedSize)
    : '0%';

  const cardContent = (
    <div
      className={`relative my-auto flex w-full max-w-[440px] shrink-0 flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl transition-all duration-150 dark:border-slate-800 dark:bg-[#131922] ${
        isClosing ? 'scale-95 opacity-0' : 'animate-enter'
      }`}
    >
      {/* Compact Popup Header */}
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-slate-800/80">
        <div className="min-w-0">
          <h2 className="truncate text-[15px] font-semibold tracking-tight text-slate-900 dark:text-white">
            {embedded && effectiveCameraMode ? 'Capture Live Photo' : title}
          </h2>
          {embedded && isEmbeddedReady && stage !== 'success' && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              PGBUDDY · Automatic WebP
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={handleClose}
          disabled={stage === 'uploading'}
          aria-label="Close"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <X className="h-4.5 w-4.5" />
        </button>
      </div>

      {/* Hidden gallery input (upload mode only) */}
      {mode === 'upload' && (
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,.heic,.heif,.avif,.bmp,.webp,.png,.jpg,.jpeg"
          className="hidden"
          onChange={(e) => handleFileSelected(e.target.files?.[0])}
        />
      )}

      {/* Popup Body */}
      <div className="flex flex-col gap-4 p-5">
        {/* UPLOAD MODE: Select Photo */}
        {mode === 'upload' && stage === 'select' && (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingOver(true);
            }}
            onDragLeave={() => setIsDraggingOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingOver(false);
              handleFileSelected(e.dataTransfer.files?.[0]);
            }}
            className={`flex flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-10 text-center transition-colors ${
              isDraggingOver
                ? 'border-teal-500 bg-teal-50/70 dark:border-teal-400 dark:bg-teal-950/40'
                : 'border-slate-300 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-900/50'
            }`}
          >
            <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-700 dark:bg-teal-950/70 dark:text-teal-400">
              <ImagePlus className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Select a photograph
            </p>
            <p className="mt-1 max-w-[260px] text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Automatically compressed to WebP on your device.
            </p>
            <button
              type="button"
              onClick={() => {
                if (fileInputRef.current) {
                  fileInputRef.current.value = '';
                  fileInputRef.current.click();
                }
              }}
              className="mt-5 flex min-h-[46px] w-full max-w-[220px] items-center justify-center gap-2 rounded-2xl bg-teal-600 px-5 text-sm font-semibold text-white transition-all hover:bg-teal-700 active:scale-[0.98] dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
            >
              <ImagePlus className="h-4 w-4" />
              <span>Select Photo</span>
            </button>
            {embedded && (
              <button
                type="button"
                onClick={() => {
                  setCameraContext(true);
                  setStage('camera-init');
                  setFacingMode(purpose === 'document' || billPurpose ? 'environment' : 'user');
                  void startCamera(purpose === 'document' || billPurpose ? 'environment' : 'user');
                }}
                className="mt-2 flex min-h-[46px] w-full max-w-[220px] items-center justify-center gap-2 rounded-2xl border border-teal-600 px-5 text-sm font-semibold text-teal-700 transition-all hover:bg-teal-50 active:scale-[0.98] dark:border-teal-400 dark:text-teal-300 dark:hover:bg-teal-950/40"
              >
                <Camera className="h-4 w-4" />
                <span>Live Camera</span>
              </button>
            )}
          </div>
        )}

        {/* CAMERA MODE: Initializing */}
        {effectiveCameraMode && stage === 'camera-init' && (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl bg-slate-50 py-14 text-center dark:bg-slate-900/60">
            <Loader2 className="h-8 w-8 animate-spin text-teal-600 dark:text-teal-400 motion-reduce:animate-none" />
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              Starting camera...
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Allow camera access when prompted
            </p>
          </div>
        )}

        {/* CAMERA MODE: Permission / Error */}
        {effectiveCameraMode && stage === 'camera-error' && (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-slate-50/70 px-5 py-9 text-center dark:border-slate-800 dark:bg-slate-900/50">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400">
              {needsGesture ? (
                <Camera className="h-6 w-6" />
              ) : (
                <AlertCircle className="h-6 w-6" />
              )}
            </div>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {cameraErrorTitle}
            </p>
            <p className="mt-1.5 max-w-[290px] text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {errorMessage}
            </p>
            <button
              type="button"
              onClick={() => startCamera(facingMode)}
              className="mt-5 flex min-h-[46px] w-full max-w-[220px] items-center justify-center gap-2 rounded-2xl bg-teal-600 px-5 text-sm font-semibold text-white transition-all hover:bg-teal-700 active:scale-[0.98] dark:bg-teal-500 dark:text-slate-950"
            >
              {needsGesture ? (
                <>
                  <Camera className="h-4 w-4" />
                  <span>Enable Camera</span>
                </>
              ) : (
                <>
                  <RefreshCw className="h-4 w-4" />
                  <span>Retry Camera</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* CAMERA MODE: Live Viewfinder */}
        {effectiveCameraMode && stage === 'camera-live' && (
          <div className="flex flex-col gap-4">
            <div className="relative aspect-[3/4] max-h-[56dvh] w-full overflow-hidden rounded-2xl bg-slate-950">
              <video
                ref={attachStreamToVideo}
                autoPlay
                playsInline
                muted
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  v.play().catch(() => {});
                  if (v.videoWidth > 0) setIsVideoReady(true);
                }}
                onCanPlay={(e) => {
                  if (e.currentTarget.videoWidth > 0) setIsVideoReady(true);
                }}
                onPlaying={(e) => {
                  if (e.currentTarget.videoWidth > 0) setIsVideoReady(true);
                }}
                className={`h-full w-full object-cover transition-opacity duration-200 ${
                  isVideoReady ? 'opacity-100' : 'opacity-0'
                } ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
              />
              {!isVideoReady && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white/80">
                  <Loader2 className="h-6 w-6 animate-spin text-teal-400 motion-reduce:animate-none" />
                  <span className="text-xs">Opening viewfinder...</span>
                </div>
              )}
              {flashActive && (
                <div className="animate-shutter pointer-events-none absolute inset-0 bg-white" />
              )}
            </div>

            <div className="flex items-center justify-center gap-6">
              <div className="h-11 w-11" aria-hidden="true" />

              <button
                type="button"
                disabled={!isVideoReady}
                onClick={handleCapturePhoto}
                aria-label="Capture photo"
                className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-teal-600 bg-white p-1 shadow-md transition-transform active:scale-95 disabled:opacity-45 dark:border-teal-400 dark:bg-slate-900"
              >
                <span className="h-full w-full rounded-full bg-teal-600 dark:bg-teal-400" />
              </button>

              {canSwitchCamera ? (
                <button
                  type="button"
                  onClick={handleSwitchCamera}
                  aria-label="Switch camera"
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <SwitchCamera className="h-5 w-5" />
                </button>
              ) : (
                <div className="h-11 w-11" aria-hidden="true" />
              )}
            </div>
          </div>
        )}

        {/* COMPRESSING STATE (Indeterminate — no fabricated percentage) */}
        {stage === 'compressing' && (
          <div className="flex flex-col items-center justify-center gap-4 rounded-2xl bg-slate-50 px-6 py-14 text-center dark:bg-slate-900/60">
            <Loader2 className="h-8 w-8 animate-spin text-teal-600 dark:text-teal-400 motion-reduce:animate-none" />
            <div className="w-full max-w-[220px]">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Compressing your photograph...
              </p>
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div className="animate-indeterminate h-full rounded-full bg-teal-600 dark:bg-teal-400" />
              </div>
            </div>
          </div>
        )}

        {/* COMPRESSION ERROR */}
        {stage === 'compress-error' && (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-rose-200 bg-rose-50/70 px-5 py-9 text-center dark:border-rose-900/60 dark:bg-rose-950/30">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300">
              <AlertCircle className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              Could not compress photograph
            </p>
            <p className="mt-1.5 max-w-[280px] text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {errorMessage || 'Please try again with a different image.'}
            </p>
            <div className="mt-5 flex w-full gap-2.5">
              <button
                type="button"
                onClick={handleChangeOrRetake}
                className="flex min-h-[44px] flex-1 items-center justify-center rounded-2xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {effectiveCameraMode ? 'Retake Photo' : 'Change Photo'}
              </button>
              <button
                type="button"
                onClick={handleRetryCompression}
                className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-2xl bg-teal-600 px-4 text-xs font-semibold text-white hover:bg-teal-700 dark:bg-teal-500 dark:text-slate-950"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </button>
            </div>
          </div>
        )}

        {/* SIMPLIFIED RESULT PREVIEW / UPLOADING / UPLOAD-ERROR */}
        {compressed &&
          (stage === 'preview' || stage === 'uploading' || stage === 'upload-error') && (
            <div className="animate-enter flex flex-col gap-3.5">
              {/* Animated Success Checkmark Header */}
              <div className="flex items-center justify-center gap-2 text-teal-700 dark:text-teal-400">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-teal-50 dark:bg-teal-950/70">
                  <Check className="animate-check h-3.5 w-3.5 stroke-[2.75]" />
                </span>
                <span className="text-sm font-semibold">
                  {stage === 'uploading'
                    ? 'Uploading your photograph...'
                    : 'Ready to save'}
                </span>
              </div>

              {/* Compressed Photograph Preview */}
              <div className="relative flex aspect-[4/3] max-h-[44dvh] w-full items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-900">
                <img
                  src={compressed.previewUrl}
                  alt="Compressed WebP photograph"
                  className="h-full w-full object-contain"
                />

                {stage === 'uploading' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/60 px-6 text-center text-white backdrop-blur-[2px]">
                    <Loader2 className="h-7 w-7 animate-spin text-teal-400 motion-reduce:animate-none" />
                    <p className="text-sm font-semibold">Uploading your photograph...</p>
                    <div className="h-1.5 w-40 overflow-hidden rounded-full bg-white/25">
                      <div className="animate-indeterminate h-full rounded-full bg-teal-400" />
                    </div>
                  </div>
                )}
              </div>

              {/* Result Details: Original, Compressed, Saved %, Format & Dimensions */}
              <div className="rounded-2xl bg-slate-50 px-4 py-3 dark:bg-slate-900/60">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Original</p>
                    <p className="mt-0.5 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatBytes(compressed.originalSize)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Compressed</p>
                    <p className="mt-0.5 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatBytes(compressed.compressedSize)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Reduced</p>
                    <p className="mt-0.5 font-mono text-xs font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
                      {reductionLabel}
                    </p>
                  </div>
                </div>
                <p className="mt-2.5 border-t border-slate-200/70 pt-2 text-center text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400 tabular-nums">
                  WebP · {formatDimensions(compressed.width, compressed.height)} px
                </p>
              </div>

              {stage === 'upload-error' && errorMessage && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {/* Actions: Embedded shows Upload + Download + Change/Retake; Standalone hides Upload */}
              <div className="flex flex-col gap-2">
                {embedded ? (
                  <>
                    <button
                      type="button"
                      disabled={stage === 'uploading'}
                      onClick={handleUploadPhoto}
                      className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-teal-600 px-4 text-sm font-semibold text-white transition-all hover:bg-teal-700 active:scale-[0.98] disabled:opacity-60 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
                    >
                      {stage === 'upload-error' ? (
                        <>
                          <RefreshCw className="h-4 w-4" />
                          <span>Retry Upload</span>
                        </>
                      ) : (
                        <>
                          <Upload className="h-4 w-4" />
                          <span>Upload Photo</span>
                        </>
                      )}
                    </button>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={stage === 'uploading'}
                        onClick={handleDownload}
                        className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 active:scale-[0.98] disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      >
                        {downloadedFeedback ? (
                          <>
                            <Check className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                            <span>Downloaded</span>
                          </>
                        ) : (
                          <>
                            <Download className="h-4 w-4" />
                            <span>Download</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={stage === 'uploading'}
                        onClick={handleChangeOrRetake}
                        className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 active:scale-[0.98] disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      >
                        <RotateCcw className="h-4 w-4" />
                        <span>{effectiveCameraMode ? 'Retake Photo' : 'Change Photo'}</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={handleChangeOrRetake}
                      className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                    >
                      <RotateCcw className="h-4 w-4" />
                      <span>{effectiveCameraMode ? 'Retake Photo' : 'Change Photo'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownload}
                      className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-2xl bg-teal-600 px-4 text-xs font-semibold text-white transition-all hover:bg-teal-700 active:scale-[0.98] dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
                    >
                      {downloadedFeedback ? (
                        <>
                          <Check className="animate-check h-4 w-4" />
                          <span>Downloaded</span>
                        </>
                      ) : (
                        <>
                          <Download className="h-4 w-4" />
                          <span>Download</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

        {/* UPLOAD SUCCESS STATE (embedded PGBuddy mode only) */}
        {stage === 'success' && (
          <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-teal-50 text-teal-600 dark:bg-teal-950/70 dark:text-teal-400">
              <Check className="animate-check h-7 w-7 stroke-[2.5]" />
            </div>
            <p className="text-base font-semibold text-slate-900 dark:text-white">
              Photograph uploaded
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Closing automatically...
            </p>
          </div>
        )}
      </div>
    </div>
  );

  // Embedded PGBuddy mode: render compact popup directly with zero nested modal overlay
  if (embedded) {
    return (
      <div className="flex min-h-dvh w-full items-center justify-center bg-[#F6F8FA] p-2.5 sm:p-4 dark:bg-[#0B0F14]">
        {cardContent}
      </div>
    );
  }

  // Standalone modal overlay popup
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
      className={`fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-slate-950/50 p-3 backdrop-blur-[2px] transition-opacity duration-150 ${
        isClosing ? 'opacity-0' : 'opacity-100'
      }`}
    >
      {cardContent}
    </div>
  );
}
