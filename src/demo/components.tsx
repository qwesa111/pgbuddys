import React, {useEffect, useRef, useState} from 'react';
import QRCode from 'qrcode';
import {ModalSheet} from '../components/ui/Primitives';
import {useDemo} from './DemoProvider';
export type Field = {name: string; label: string; type?: string; value?: string | number; options?: (string | {value: string; label: string})[]; required?: boolean; min?: number; max?: number};
export function DemoForm({title, fields, onSave, onClose, upload = false}: {title: string; fields: Field[]; onSave: (values: Record<string, string>) => boolean; onClose: () => void; upload?: boolean}) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map(f => [f.name, String(f.value ?? (f.options?.[0] ? typeof f.options[0] === 'string' ? f.options[0] : f.options[0].value : ''))])));
  const [file, setFile] = useState<File | null>(null), [preview, setPreview] = useState('');
  const {message, tell} = useDemo(); const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { ref.current?.querySelector<HTMLInputElement>('input,select,textarea')?.focus(); const key = (e: KeyboardEvent) => { if(e.key === 'Escape') onClose(); if(e.key === 'Tab') {const nodes = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"] button, [role="dialog"] input, [role="dialog"] select, [role="dialog"] textarea')).filter(n => !n.hasAttribute('disabled')); const first = nodes[0], last = nodes[nodes.length-1]; if(e.shiftKey && document.activeElement === first) {e.preventDefault();last?.focus();} else if(!e.shiftKey && document.activeElement === last){e.preventDefault();first?.focus();}} }; document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key); }, [onClose]);
  useEffect(() => { if (!file) {setPreview(''); return;} const url = URL.createObjectURL(file); setPreview(url); return () => URL.revokeObjectURL(url); }, [file]);
  return <ModalSheet open title={title} subtitle="Demo Mode · saved only on this device" onClose={onClose}><form ref={ref} className="demo-form" onSubmit={e => {e.preventDefault(); if(onSave(values)) onClose();}}>
    {fields.map(f => <label key={f.name}>{f.label}{f.required !== false && ' *'}{f.options ? <select required={f.required !== false} value={values[f.name]} onChange={e => setValues({...values, [f.name]: e.target.value})}>{f.options.map(o => <option key={typeof o === 'string' ? o : o.value} value={typeof o === 'string' ? o : o.value}>{typeof o === 'string' ? o : o.label}</option>)}</select> : f.type === 'textarea' ? <textarea maxLength={4000} required={f.required !== false} value={values[f.name]} onChange={e => setValues({...values, [f.name]: e.target.value})} /> : <input type={f.type || 'text'} min={f.min} max={f.max} maxLength={240} step={f.type === 'number' ? '0.01' : undefined} required={f.required !== false} value={values[f.name]} onChange={e => setValues({...values, [f.name]: e.target.value})} />}</label>)}
    {upload && <label>Local image preview<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { const next = e.target.files?.[0]; if(next && next.size > 5 * 1024 * 1024) {tell('Choose an image smaller than 5 MB.'); return;} setFile(next || null);}} />{preview && <img src={preview} alt="Local attachment preview" className="h-32 rounded-xl object-contain" />}<small>Preview only; never uploaded or persisted.</small></label>}
    <p role="status" className="text-sm">{message}</p><div className="flex gap-3"><button type="button" className="demo-secondary" onClick={onClose}>Cancel</button><button className="demo-primary" type="submit">Confirm simulation</button></div>
  </form></ModalSheet>;
}
export function downloadText(name: string, text: string, type = 'text/plain') { const url = URL.createObjectURL(new Blob([`DEMO — NOT A REAL TRANSACTION\n${text}`], {type})); const a = document.createElement('a'); a.href = url; a.download = `DEMO-${name}`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
export function DemoQR({id, title, close}: {id: string; title: string; close: () => void}) {
  const credential = `PGBUDDY-DEMO-ONLY:${id}`; const [qr, setQr] = useState('');const {tell}=useDemo();
  async function exportPass(share: boolean) {
    try {
      const qrCanvas=document.createElement('canvas');await QRCode.toCanvas(qrCanvas,credential,{width:320,margin:3});
      const canvas=document.createElement('canvas');canvas.width=640;canvas.height=560;const ctx=canvas.getContext('2d');if(!ctx)throw Error('Pass export unavailable.');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,640,560);ctx.fillStyle='#004b35';ctx.fillRect(0,0,640,80);ctx.textAlign='center';ctx.fillStyle='#fff';ctx.font='bold 22px sans-serif';ctx.fillText('PG BUDDY · DEMO PASS',320,48);ctx.drawImage(qrCanvas,160,90);ctx.fillStyle='#111827';ctx.font='18px sans-serif';ctx.fillText(title,320,440,590);ctx.fillStyle='#b91c1c';ctx.font='bold 17px sans-serif';ctx.fillText('DEMO ONLY — NOT VALID FOR ENTRY',320,480,590);ctx.font='13px sans-serif';ctx.fillText(credential,320,515,590);
      const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(v=>v?resolve(v):reject(Error('Export failed.')),'image/png'));
      const file=new File([blob],'PGBuddy-DEMO-pass.png',{type:'image/png'});
      if(share&&navigator.canShare?.({files:[file]})&&navigator.share)await navigator.share({files:[file],title:'PGBuddy DEMO ONLY pass'});
      else {const url=URL.createObjectURL(file);const a=document.createElement('a');a.href=url;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
    } catch(error) {if(!(error instanceof Error&&error.name==='AbortError'))tell('Unable to export this demo pass on this device.');}
  }
  useEffect(() => {let alive = true; void QRCode.toDataURL(credential, {width: 280}).then(v => {if(alive) setQr(v);}); return () => {alive = false;};}, [credential]);
  return <ModalSheet open title={title} onClose={close}><div className="text-center space-y-4"><strong>DEMO ONLY — NOT VALID FOR ENTRY OR ONBOARDING</strong>{qr && <img className="mx-auto" src={qr} alt="Demo-only QR pass" />}<p className="break-all text-xs">{credential}</p><div className="flex justify-center gap-3"><button className="demo-primary" onClick={()=>void exportPass(false)}>Download demo pass</button><button className="demo-secondary" onClick={()=>void exportPass(true)}>Share demo pass</button></div></div></ModalSheet>;
}
export function Pager({page, total, setPage}: {page: number; total: number; setPage: (n: number) => void}) {return <div className="flex justify-center items-center gap-4 py-4"><button className="demo-secondary" disabled={!page} onClick={() => setPage(page-1)}>Previous</button><span>{page + 1} / {Math.max(1, Math.ceil(total / 12))}</span><button className="demo-secondary" disabled={(page+1)*12 >= total} onClick={() => setPage(page+1)}>Next</button></div>;}
export function Card({children}: {children: React.ReactNode}) {return <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900 space-y-3">{children}</section>;}
