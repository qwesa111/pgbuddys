import { useEffect, useState } from 'react';
import { TenantPhotoCompressorModal } from '../onboarding/TenantPhotoCompressorModal';
import { depositMedia, depositError } from './securityDepositApi';
import { ModalSheet } from '../../components/ui/Primitives';

export function DepositPaymentProofUploader({ file, onChange, disabled }: { file: File | null; onChange: (file: File | null) => void; disabled: boolean }) {
 const [mode, setMode] = useState<'camera' | 'upload' | null>(null);
 const [preview, setPreview] = useState('');
 useEffect(() => { if (!file) { setPreview(''); return; } const url = URL.createObjectURL(file); setPreview(url); return () => URL.revokeObjectURL(url); }, [file]);
 return <section className="sd-proof"><h3>Payment proof (optional)</h3><small>Compressed privately before upload · maximum 5 MiB</small>
  {preview && <><img src={preview} alt="Selected payment proof" /><p>{file?.name} · {((file?.size || 0) / 1024).toFixed(1)} KB</p></>}
  <div className="sd-actions"><button type="button" disabled={disabled} onClick={() => setMode('camera')}>Live Camera</button><button type="button" disabled={disabled} onClick={() => setMode('upload')}>{file ? 'Change' : 'Upload Proof'}</button>{file && <button type="button" disabled={disabled} onClick={() => onChange(null)}>Remove</button>}</div>
  {mode && <TenantPhotoCompressorModal mediaPurpose="expense-bill" initialMode={mode} onClose={() => setMode(null)} onPhotoReceived={onChange} />}
 </section>;
}
export function DepositProofView({ mediaId }: { mediaId: string }) {
 const [url, setUrl] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
 return <><button type="button" disabled={busy} onClick={async () => {
  setBusy(true); setError('');
  try { const result = await depositMedia<{ url: string }>({ action: 'read', mediaId }); setUrl(result.url); }
  catch (reason) { setError(depositError(reason)); } finally { setBusy(false); }
 }}>{busy ? 'Opening…' : 'Secure View'}</button>{error && <p role="alert" className="sd-error">{error}</p>}
 <ModalSheet open={!!url} onClose={() => setUrl('')} title="Private payment proof"><img src={url || undefined} alt="Verified payment proof" className="max-h-[70vh] w-full object-contain" /></ModalSheet></>;
}
