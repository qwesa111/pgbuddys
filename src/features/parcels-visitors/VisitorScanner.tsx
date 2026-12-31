import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { BrowserCodeReader, BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { BarcodeFormat } from '@zxing/library';
import { useCallback, useEffect, useRef, useState } from 'react';

type Props = {
  busy?: boolean;
  onScan: (credential: string) => void;
};

function stopVideoStream(video: HTMLVideoElement | null) {
  const stream = video?.srcObject;
  if (stream instanceof MediaStream) {
    stream.getTracks().forEach((track) => track.stop());
  }
  if (video) video.srcObject = null;
}

function errorText(error: unknown) {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotFoundException' || name === 'ChecksumException' || name === 'FormatException') {
    return 'No readable QR code was found in that image.';
  }
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'Camera access is denied or unavailable. Enable camera permission in your browser or Android app settings, or upload a QR image instead.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera was found. Upload a QR image to continue.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'The camera is unavailable or already in use. Upload a QR image or try again.';
  }
  return error instanceof Error ? error.message : 'Unable to scan this QR code. Upload an image or try again.';
}

export function VisitorScanner({ busy = false, onScan }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const callbackRef = useRef(onScan);
  const pendingRef = useRef(false);
  const [running, setRunning] = useState(true);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [credential, setCredential] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [error, setError] = useState('');
  const [imageBusy, setImageBusy] = useState(false);

  callbackRef.current = onScan;

  useEffect(() => {
    pendingRef.current = busy;
  }, [busy]);

  const stopCamera = useCallback(() => {
    controlsRef.current?.stop();
    controlsRef.current = null;
    stopVideoStream(videoRef.current);
    setRunning(false);
    setTorchOn(false);
  }, []);

  const acceptCredential = useCallback((value: string) => {
    const normalized = value.trim();
    if (!normalized || pendingRef.current) return;
    pendingRef.current = true;
    stopCamera();
    setError('');
    setCredential('');
    callbackRef.current(normalized);
  }, [stopCamera]);

  useEffect(() => {
    if (!running || busy) return;
    let active = true;
    const video = videoRef.current;
    if (!video) return;

    setCameraError('');
    setError('');
    const reader = new BrowserMultiFormatReader();
    reader.possibleFormats = [BarcodeFormat.QR_CODE];
    void reader.decodeFromConstraints(
      { audio: false, video: { facingMode: { ideal: 'environment' } } },
      video,
      (result, _decodeError, controls) => {
        if (!active || !result || pendingRef.current) return;
        pendingRef.current = true;
        controls.stop();
        controlsRef.current = null;
        stopVideoStream(video);
        setRunning(false);
        callbackRef.current(result.getText().trim());
      },
    ).then((controls) => {
      if (!active) {
        controls.stop();
        stopVideoStream(video);
        return;
      }
      controlsRef.current = controls;
      const track = (video.srcObject as MediaStream | null)?.getVideoTracks()[0];
      setTorchAvailable(Boolean(track && BrowserCodeReader.mediaStreamIsTorchCompatibleTrack(track)));
    }).catch((failure: unknown) => {
      if (!active) return;
      stopVideoStream(video);
      setRunning(false);
      setTorchAvailable(false);
      setCameraError(errorText(failure));
    });

    return () => {
      active = false;
      controlsRef.current?.stop();
      controlsRef.current = null;
      stopVideoStream(video);
    };
  }, [busy, running]);

  useEffect(() => {
    let active = true;
    let appListener: { remove: () => Promise<void> } | undefined;
    const pause = () => {
      stopCamera();
      setCameraError('Camera stopped while the app was in the background. Start scanning again when ready.');
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') pause();
    };
    const onPageHide = () => pause();

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    if (Capacitor.isNativePlatform()) {
      void App.addListener('appStateChange', ({ isActive }) => {
        if (!isActive) pause();
      }).then((listener) => {
        if (active) appListener = listener;
        else void listener.remove();
      });
    }

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      if (appListener) void appListener.remove();
    };
  }, [stopCamera]);

  useEffect(() => () => {
    controlsRef.current?.stop();
    controlsRef.current = null;
    stopVideoStream(videoRef.current);
  }, []);

  const scanImage = async (file?: File) => {
    if (!file || busy || imageBusy || pendingRef.current) return;
    setImageBusy(true);
    setError('');
    try {
      const reader = new BrowserMultiFormatReader();
      reader.possibleFormats = [BarcodeFormat.QR_CODE];
      const imageUrl = URL.createObjectURL(file);
      try {
        const result = await reader.decodeFromImageUrl(imageUrl);
        acceptCredential(result.getText());
      } finally {
        URL.revokeObjectURL(imageUrl);
      }
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setImageBusy(false);
    }
  };

  const toggleTorch = async () => {
    const switchTorch = controlsRef.current?.switchTorch;
    if (!switchTorch) return;
    try {
      await switchTorch(!torchOn);
      setTorchOn((value) => !value);
      setError('');
    } catch (failure) {
      setError(errorText(failure));
    }
  };

  const startAgain = () => {
    pendingRef.current = false;
    setCredential('');
    setError('');
    setCameraError('');
    setRunning(true);
  };

  return (
    <section className="pv-scanner" aria-label="Visitor QR scanner">
      <div className="pv-scanner-stage">
        <video ref={videoRef} muted autoPlay playsInline aria-label="Live QR camera preview" />
        <div className="pv-scanner-frame" aria-hidden="true"><span /></div>
        <p className="pv-scanner-instructions">Center the visitor QR code in the frame.</p>
        {!running && !cameraError && !busy && (
          <div className="pv-scanner-paused">Camera paused</div>
        )}
      </div>

      <div className="pv-scanner-actions">
        <button type="button" className="pv-primary" disabled={busy || imageBusy} onClick={() => {
          if (running) stopCamera();
          else startAgain();
        }}>
          {running ? 'Stop camera' : 'Start rear camera'}
        </button>
        {running && torchAvailable && (
          <button type="button" className="pv-secondary" disabled={busy} onClick={() => void toggleTorch()}>
            {torchOn ? 'Turn flashlight off' : 'Turn flashlight on'}
          </button>
        )}
      </div>

      {cameraError && <p className="pv-error" role="alert">{cameraError}</p>}
      {error && <p className="pv-error" role="alert">{error}</p>}

      <label className="pv-upload-qr">
        {imageBusy ? 'Reading QR image…' : 'Upload QR image'}
        <input
          type="file"
          accept="image/*"
          aria-label="Upload visitor QR image"
          disabled={busy || imageBusy}
          onChange={(event) => {
            void scanImage(event.currentTarget.files?.[0]);
            event.currentTarget.value = '';
          }}
        />
      </label>

      <div className="pv-manual-credential">
        <label htmlFor="visitor-credential">Or paste the complete visitor QR credential</label>
        <input
          id="visitor-credential"
          value={credential}
          onChange={(event) => setCredential(event.target.value)}
          placeholder="pgbuddy-visitor:v1:…"
          disabled={busy || imageBusy}
        />
        <button
          type="button"
          className="pv-secondary"
          disabled={busy || imageBusy || !credential.trim()}
          onClick={() => acceptCredential(credential)}
        >
          Verify credential
        </button>
      </div>

      {busy && <p className="pv-scanner-verifying" role="status">Verifying visitor pass…</p>}
      {!busy && !running && (
        <button type="button" className="pv-text-button" onClick={startAgain}>Scan Again</button>
      )}
    </section>
  );
}
