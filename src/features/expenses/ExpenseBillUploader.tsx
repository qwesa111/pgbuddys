import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Camera, FileImage, LoaderCircle, RefreshCw, Trash2 } from 'lucide-react';
import { TenantPhotoCompressorModal } from '../onboarding/TenantPhotoCompressorModal';
import {
  ExpenseScope,
  newExpenseIdempotencyKey,
  readExpenseBill,
  uploadExpenseBill,
} from './expenseApi';

export type ExpenseBillUploaderHandle = {
  uploadPendingBill: () => Promise<string | null>;
};

export const ExpenseBillUploader = forwardRef<ExpenseBillUploaderHandle, {
  scope: ExpenseScope;
  propertyId: string | null;
  mediaId: string | null;
  onChange: (id: string | null) => void;
  onBusyChange?: (busy: boolean) => void;
}>(({ scope, propertyId, mediaId, onChange, onBusyChange }, ref) => {
  const requestKeyRef = useRef<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [pendingMediaId, setPendingMediaId] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(false);
  const [compressorOpen, setCompressorOpen] = useState(false);
  const [compressorMode, setCompressorMode] = useState<'camera' | 'upload'>('upload');
  const [error, setError] = useState('');
  const [remoteUrl, setRemoteUrl] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');

  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  useEffect(() => {
    if (!file) {
      setPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    let active = true;
    if (!mediaId || file) {
      setRemoteUrl('');
      return () => { active = false; };
    }
    void readExpenseBill(mediaId).then((result) => {
      if (active) setRemoteUrl(result.url);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : 'Bill preview is unavailable.');
    });
    return () => { active = false; };
  }, [file, mediaId]);

  const uploadPending = async () => {
    if (!file) return mediaId;
    if (pendingMediaId && verified) return pendingMediaId;
    if (busy) throw new Error('Wait for the bill upload to finish.');
    setBusy(true);
    setError('');
    try {
      const key = requestKeyRef.current ?? newExpenseIdempotencyKey();
      requestKeyRef.current = key;
      const uploaded = await uploadExpenseBill({
        file,
        scope,
        propertyId,
        requestKey: key,
        onReserved: setPendingMediaId,
        onProgress: setProgress,
      });
      setPendingMediaId(uploaded.id);
      setVerified(true);
      setProgress(100);
      onChange(uploaded.id);
      return uploaded.id;
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Bill upload failed. Retry or use another image.';
      setError(message);
      throw reason;
    } finally {
      setBusy(false);
    }
  };

  useImperativeHandle(ref, () => ({
    uploadPendingBill: uploadPending,
  }), [busy, file, mediaId, pendingMediaId, progress, propertyId, scope, verified]);

  const receivePhoto = (selected: File) => {
    requestKeyRef.current = null;
    setFile(selected);
    setPendingMediaId(null);
    setProgress(0);
    setVerified(false);
    setError('');
    setRemoteUrl('');
    onChange(null);
  };

  const removeBill = () => {
    setFile(null);
    setPendingMediaId(null);
    requestKeyRef.current = null;
    setProgress(0);
    setVerified(false);
    setRemoteUrl('');
    setError('');
    onChange(null);
  };

  const openCompressor = (mode: 'camera' | 'upload') => {
    setCompressorMode(mode);
    setCompressorOpen(true);
  };

  const currentPreview = previewUrl || remoteUrl;

  return (
    <div className="space-y-3 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 dark:border-[#374151] dark:bg-[#1F2937]">
      <div>
        <h3 className="text-sm font-semibold">Add Bill (Optional)</h3>
        <p className="mt-1 text-xs text-[#64748B] dark:text-[#9CA3AF]">
          JPEG, PNG or WebP. Images are automatically compressed to WebP before private upload.
        </p>
      </div>
      {currentPreview ? (
        <div className="space-y-2">
          <img src={currentPreview} alt="Expense bill preview" className="h-28 w-36 rounded-xl border border-slate-200 object-cover dark:border-slate-700" />
          {file && <p className="text-xs text-slate-500 dark:text-slate-400">{file.name} - {(file.size / 1024).toFixed(1)} KB</p>}
        </div>
      ) : (
        <div className="grid h-24 w-full place-items-center rounded-xl border border-dashed border-slate-300 text-xs text-slate-500 dark:border-slate-600 dark:text-slate-400">
          No bill attached
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => openCompressor('camera')} disabled={busy}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#047857] px-3 text-xs font-semibold text-[#047857] disabled:opacity-50 dark:border-[#34D399] dark:text-[#34D399]">
          <Camera size={16} /> Take Photo
        </button>
        <button type="button" onClick={() => openCompressor('upload')} disabled={busy}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-300 px-3 text-xs font-semibold dark:border-slate-600">
          <FileImage size={16} /> {mediaId || file ? 'Change Bill' : 'Upload from Gallery'}
        </button>
        {(mediaId || file) && (
          <button type="button" onClick={removeBill} disabled={busy}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-red-200 px-3 text-xs font-semibold text-red-600 disabled:opacity-50 dark:border-red-900">
            <Trash2 size={15} /> Remove Bill
          </button>
        )}
      </div>
      {busy && (
        <div className="space-y-1.5" role="status" aria-live="polite">
          <div className="flex items-center gap-2 text-xs text-[#047857] dark:text-[#34D399]">
            <LoaderCircle size={15} className="animate-spin" />
            {progress >= 100 ? 'Verifying bill…' : `Uploading bill… ${progress}%`}
          </div>
          <progress max={100} value={progress} className="h-2 w-full accent-[#047857]" />
        </div>
      )}
      {verified && !busy && <p className="text-xs font-medium text-[#047857] dark:text-[#34D399]">Bill uploaded and verified privately.</p>}
      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-xs text-red-700 dark:text-red-300">
          <span>{error}</span>
          {file && (
            <button type="button" disabled={busy} onClick={() => void uploadPending().catch(() => undefined)}
              className="inline-flex items-center gap-1 rounded-lg border border-red-300 px-2.5 py-1.5 font-semibold disabled:opacity-50">
              <RefreshCw size={13} /> Retry
            </button>
          )}
        </div>
      )}
      {compressorOpen && (
        <TenantPhotoCompressorModal
          mediaPurpose="expense-bill"
          initialMode={compressorMode}
          onClose={() => setCompressorOpen(false)}
          onPhotoReceived={(selected) => receivePhoto(selected)}
        />
      )}
    </div>
  );
});
