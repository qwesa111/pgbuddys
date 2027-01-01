import React, { useEffect, useRef, useState } from 'react';
import { IMAGE_COMPRESSOR_ORIGIN } from '../../lib/imageCompressor';

const MOBILE_QUERY = '(max-width: 767px)';
const EMBEDDED_DIAGNOSTICS_REQUEST = 'pg-buddy-compressor-diagnostics-request';
const EMBEDDED_DIAGNOSTICS_RESPONSE = 'pg-buddy-compressor-diagnostics';

// Temporary opt-in: ?compressorDebug=1 before the hash route, or the build flag
// VITE_COMPRESSOR_DEBUG=true (also usable in the Capacitor app).
function debugEnabled() {
  return import.meta.env.VITE_COMPRESSOR_DEBUG === 'true'
    || new URLSearchParams(window.location.search).get('compressorDebug') === '1';
}

export function TenantPhotoDiagnostics({ modal, body, iframe, attempt, loadState, iframeMounted, isolated, onIsolationChange }: {
  modal: React.RefObject<HTMLElement | null>;
  body: React.RefObject<HTMLDivElement | null>;
  iframe: React.RefObject<HTMLIFrameElement | null>;
  attempt: number;
  loadState: string;
  iframeMounted: boolean;
  isolated: boolean;
  onIsolationChange: (isolated: boolean) => void;
}) {
  const [enabled] = useState(debugEnabled);
  const [mobile, setMobile] = useState(() => window.matchMedia(MOBILE_QUERY).matches);
  const [report, setReport] = useState('Waiting for measurements…');
  const [copyStatus, setCopyStatus] = useState('');
  const [embeddedViewport, setEmbeddedViewport] = useState<Record<string, unknown> | null>(null);
  const output = useRef<HTMLPreElement>(null);

  useEffect(() => {
    if (!enabled) return;
    const query = window.matchMedia(MOBILE_QUERY);
    const update = () => setMobile(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !mobile) return;
    let frame = 0;
    let observedBody: { width: number; height: number } | null = null;
    const dimensions = (element: Element | null) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {
        width: rect.width, height: rect.height,
        clientWidth: element.clientWidth, clientHeight: element.clientHeight,
      };
    };
    const capture = () => {
      frame = 0;
      const element = iframe.current;
      const css = element ? getComputedStyle(element) : null;
      const viewport = window.visualViewport;
      const compositing = (target: Element | null) => {
        if (!target) return null;
        const style = getComputedStyle(target);
        return Object.fromEntries([
          'opacity', 'animation-name', 'transition-property', 'transform', 'scale',
          'zoom', 'filter', 'backdrop-filter', 'border-radius', 'overflow-x',
          'overflow-y', 'will-change', 'contain', 'content-visibility', 'clip-path',
        ].map(property => [property, style.getPropertyValue(property)]));
      };
      const next = JSON.stringify({
        mode: isolated ? 'mobile compositing isolation' : 'existing modal',
        iframeMountedAfterInitialLayout: iframeMounted,
        units: 'CSS pixels (rendered rectangles include transforms)',
        screen: { width: window.screen.width, height: window.screen.height },
        layoutViewport: { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight },
        window: { innerWidth: window.innerWidth, innerHeight: window.innerHeight },
        visualViewport: viewport ? { width: viewport.width, height: viewport.height, scale: viewport.scale } : null,
        devicePixelRatio: window.devicePixelRatio,
        modal: dimensions(modal.current),
        header: dimensions(modal.current?.querySelector('.tpcm-header') ?? null),
        modalBody: dimensions(body.current),
        iframeWrapper: dimensions(element?.parentElement ?? null),
        wrapperNote: 'The existing .tpcm-content is both modal body and iframe wrapper.',
        iframe: dimensions(element),
        resizeObserverDimensions: observedBody,
        sizingMode: 'CSS fill; measurements are diagnostic only',
        embeddedViewport,
        compositing: {
          html: compositing(document.documentElement), body: compositing(document.body),
          backdrop: compositing(modal.current?.parentElement ?? null),
          modal: compositing(modal.current), modalBody: compositing(body.current),
          iframe: compositing(element),
        },
        iframeComputedCSS: css ? {
          width: css.width, height: css.height,
          transform: css.transform, zoom: css.getPropertyValue('zoom') || '(unsupported)',
        } : null,
        iframeHTMLAttributes: element ? { width: element.getAttribute('width'), height: element.getAttribute('height') } : null,
        loadState,
        userAgent: navigator.userAgent,
      }, null, 2);
      setReport(previous => previous === next ? previous : next);
    };
    // One sample per animation frame; never observe the diagnostic panel itself.
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(capture); };
    const observer = new ResizeObserver(entries => {
      const entry = entries.find(value => value.target === body.current);
      if (entry) observedBody = { width: entry.contentRect.width, height: entry.contentRect.height };
      schedule();
    });
    const elements = [modal.current, body.current, iframe.current];
    elements.forEach(element => { if (element) observer.observe(element); });
    const modalElement = modal.current;
    // Final transformed bounds can change without triggering ResizeObserver.
    modalElement?.addEventListener('transitionend', schedule);
    window.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', schedule);
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', schedule);
    viewport?.addEventListener('scroll', schedule);
    schedule();
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      modalElement?.removeEventListener('transitionend', schedule);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('orientationchange', schedule);
      viewport?.removeEventListener('resize', schedule);
      viewport?.removeEventListener('scroll', schedule);
    };
  }, [enabled, mobile, modal, body, iframe, attempt, loadState, iframeMounted, isolated, embeddedViewport]);

  useEffect(() => {
    if (!enabled || !mobile) return;
    const nonce = `${attempt}-${Date.now()}`;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== IMAGE_COMPRESSOR_ORIGIN
        || event.source !== iframe.current?.contentWindow
        || event.data?.type !== EMBEDDED_DIAGNOSTICS_RESPONSE
        || event.data?.nonce !== nonce
        || !event.data?.payload
        || typeof event.data.payload !== 'object') return;
      setEmbeddedViewport(event.data.payload);
    };
    window.addEventListener('message', onMessage);
    if (loadState === 'loaded') {
      iframe.current?.contentWindow?.postMessage({
        type: EMBEDDED_DIAGNOSTICS_REQUEST,
        nonce,
      }, IMAGE_COMPRESSOR_ORIGIN);
    }
    return () => window.removeEventListener('message', onMessage);
  }, [enabled, mobile, attempt, loadState, iframeMounted, iframe]);

  if (!enabled || !mobile) return null;
  return <details className="tpcm-diagnostics">
    <summary>Mobile diagnostics</summary>
    <div className="tpcm-diagnostics-content">
      <button type="button" aria-pressed={isolated} onClick={() => {
        setCopyStatus('');
        onIsolationChange(!isolated);
      }}>{isolated ? 'Use existing modal' : 'Use isolated iframe'}</button>
      <button type="button" onClick={async () => {
        try {
          await navigator.clipboard.writeText(report);
          setCopyStatus('Copied diagnostics.');
        } catch {
          if (output.current) {
            const range = document.createRange();
            range.selectNodeContents(output.current);
            const selection = window.getSelection();
            selection?.removeAllRanges();
            selection?.addRange(range);
          }
          setCopyStatus('Clipboard unavailable. Select and copy the measurements below.');
        }
      }}>Copy Diagnostics</button>
      <span role="status">{copyStatus}</span>
      <pre ref={output} tabIndex={0}>{report}</pre>
    </div>
  </details>;
}
