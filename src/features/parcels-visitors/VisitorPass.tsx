import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { CheckCircle2, Download, Share2 } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { publicAppUrl } from '../../lib/appUrl';
import { downloadQr } from '../properties/propertyQrSharing';
import { displayTime, pvApi, type ServiceRecord } from './api';
import './ParcelsVisitors.css';

async function passFile(record: ServiceRecord, credential: string): Promise<File> {
  const qr = document.createElement('canvas');
  await QRCode.toCanvas(qr, credential, { width: 540, margin: 3, errorCorrectionLevel: 'M' });
  const canvas = document.createElement('canvas'); canvas.width = 680; canvas.height = 1080;
  const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Pass export unavailable.');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 680, 1080); ctx.fillStyle = '#004b35'; ctx.fillRect(0, 0, 680, 110);
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 30px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('PG Buddy · Visitor Entry Pass', 340, 68);
  ctx.drawImage(qr, 70, 120); ctx.fillStyle = '#111827'; ctx.font = 'bold 24px sans-serif'; ctx.fillText(record.reference, 340, 690);
  ctx.font = '20px sans-serif';
  [record.visitor_name, `${record.relationship} · Host: ${record.tenant_name}`, `${record.property_name} · Room ${record.room_number || '—'}`,
    `From: ${displayTime(record.arrival_at)} IST`, `Until: ${displayTime(record.departure_at)} IST`, 'Owner verification required at entry.'].forEach((text, index) => ctx.fillText(text || '', 340, 745 + index * 48, 610));
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Pass export failed.')), 'image/png'));
  return new File([blob], `PG-Buddy-${record.reference}.png`, { type: 'image/png' });
}

export function VisitorPass({ id, revision }: { id: string; revision: number }) {
  const [pass, setPass] = useState<Awaited<ReturnType<typeof pvApi.pass>> | null>(null);
  const [qr, setQr] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true; let timer: ReturnType<typeof setTimeout> | undefined;
    setPass(null); setQr(''); setError('');
    void pvApi.pass(id).then(async (result) => {
      const image = await QRCode.toDataURL(result.credential, { width: 300, margin: 3, errorCorrectionLevel: 'M' });
      if (!active) return;
      setPass(result); setQr(image);
      const remaining = Date.parse(result.record.departure_at!) - Date.parse(result.server_time);
      timer = setTimeout(() => { setPass(null); setQr(''); setError('This visitor pass has expired.'); }, Math.max(0, Math.min(remaining, 2_147_483_647)));
    }).catch((failure: unknown) => { if (active) setError(failure instanceof Error ? failure.message : 'Pass unavailable.'); });
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [id, revision]);
  async function exportPass(share: boolean) {
    setBusy(true); setError('');
    try {
      const current = await pvApi.pass(id); // Recheck revocation/expiry before sharing.
      const file = await passFile(current.record, current.credential);
      if (share && navigator.share && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: 'PG Buddy Visitor Pass' });
      else if (share && Capacitor.isNativePlatform()) await Share.share({ title: 'PG Buddy Visitor Pass', text: 'Present this QR at the PG entrance. The owner will verify its validity.', url: publicAppUrl(`/visitor-pass-present/${encodeURIComponent(current.credential)}`) });
      else if (share && navigator.share) await navigator.share({ title: 'PG Buddy Visitor Pass', url: publicAppUrl(`/visitor-pass-present/${encodeURIComponent(current.credential)}`) });
      else downloadQr(file);
    } catch (failure) {
      if (!(failure instanceof Error && failure.name === 'AbortError')) { setError(failure instanceof Error ? failure.message : 'Unable to export pass.'); setPass(null); setQr(''); }
    } finally { setBusy(false); }
  }
  return <section className="pv-detail pv-pass">
    {error ? <p className="pv-error" role="alert">{error}</p> : !pass ? <div className="pv-loading" role="status" aria-label="Loading visitor pass" /> : <>
      <div className="pv-info"><CheckCircle2 className="mx-auto" /><h2>Approved Visitor Pass</h2><p>Valid only within the approved visit window.</p></div>
      <div className="pv-card"><img src={qr} alt="Visitor entry QR credential" /><h2>{pass.record.reference}</h2><p className="pv-muted">Scan at PG entrance · Server verification required</p></div>
      <dl className="pv-card pv-details">{Object.entries({ Visitor: pass.record.visitor_name, Relationship: pass.record.relationship, 'Host tenant': pass.record.tenant_name, Property: pass.record.property_name,
        Room: pass.record.room_number, 'Valid from (IST)': displayTime(pass.record.arrival_at), 'Valid until (IST)': displayTime(pass.record.departure_at) }).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value || '—'}</dd></div>)}</dl>
      <div className="pv-actions"><button disabled={busy} className="pv-primary" onClick={() => void exportPass(true)}><Share2 size={18} />Share Pass</button><button disabled={busy} className="pv-secondary" onClick={() => void exportPass(false)}><Download size={18} />Download</button></div>
    </>}
  </section>;
}

/** No personal data or unauthenticated database access. A visitor can present a shared credential. */
export function VisitorPassPresentation() {
  const { credential = '' } = useParams(); const [qr, setQr] = useState(''); const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    if (!/^pgbuddy-visitor:v1:[0-9a-f-]{36}:[0-9a-f]{64}$/.test(credential)) { setError('Invalid visitor QR credential.'); return; }
    void QRCode.toDataURL(credential, { width: 320, margin: 3 }).then((image) => { if (active) setQr(image); }).catch(() => { if (active) setError('Unable to display this QR.'); });
    return () => { active = false; };
  }, [credential]);
  return <main className="pv-page"><header className="pv-header"><h1>PG Buddy · Visitor Entry</h1></header><div className="pv-content pv-pass">
    {error ? <p role="alert" className="pv-error">{error}</p> : qr ? <img src={qr} alt="Present this QR to the PG owner" /> : <p role="status">Loading QR...</p>}
    <p>Present this QR to the PG owner. Entry is subject to server verification, the approved visit time and identity confirmation.</p>
  </div></main>;
}
