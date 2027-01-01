import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ModalSheet } from '../../components/ui/Primitives';
import { onboardingRpc, type OnboardingDetail } from '../onboarding/onboardingApi';
import { depositMoney } from './securityDepositApi';
import { useDeposit } from './DepositSummary';

// Mounted only by a confirmed allocation response, never by a page refresh.
export function OnboardingDepositPrompt({ onboardingId, onClose }: { onboardingId: string; onClose: () => void }) {
 const navigate = useNavigate(); const [record, setRecord] = useState<OnboardingDetail | null>(null);
 const [error, setError] = useState(''), [retry, setRetry] = useState(0);
 const deposit = useDeposit(record?.stay?.id || '');
 useEffect(() => { let active = true; void onboardingRpc<OnboardingDetail>('tenant_onboarding_detail_v1', { p_id: onboardingId })
  .then(value => { if (active) { setRecord(value); setError(''); } }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Allocation details unavailable.'); }); return () => { active = false; }; }, [onboardingId, retry]);
 const terms = record?.stay?.terms;
 if (!error && (!record || (record.stay && deposit.isPending))) return null;
 if (record && (!record.stay || record.status !== 'APPROVED' || deposit.data?.agreed != null && Number(deposit.data.agreed) === 0)) return null;
 return <ModalSheet open title="Tenant Onboarded Successfully" onClose={onClose}><div className="sd-form">
  {error ? <p role="alert">Onboarding succeeded. Collection details could not be loaded: {error} <button onClick={() => setRetry(n => n + 1)}>Retry</button></p> : !record ? <p role="status">Loading allocation details…</p> : <>
   <h3>{record.full_name}</h3><p>{record.propertyName}</p><p>{terms?.floorName} · Room {terms?.roomNumber} · Bed {terms?.bedLabel}</p><p>Agreed security deposit: {deposit.isPending ? 'Loading…' : depositMoney(deposit.data?.agreed)}</p>{deposit.error && <p role="alert">{deposit.error.message} <button onClick={() => void deposit.refetch()}>Retry</button></p>}<h3>Collect Security Deposit</h3><p>Would you like to record the tenant's security deposit payment now?</p>
  </>}
  <div className="sd-actions"><button onClick={onClose}>Not Now</button><button className="sd-primary" disabled={!record?.stay || !deposit.data} onClick={() => { if (record?.stay) navigate(`/owner/security-deposits?propertyId=${record.property_id}&stayId=${record.stay.id}&collect=1`); onClose(); }}>Collect</button></div>
 </div></ModalSheet>;
}
