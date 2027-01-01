import { OnboardingDepositPrompt } from '../security-deposits/OnboardingDepositPrompt';
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AnimatedProgressBar, Skeleton } from '../../components/ui/AnimationAndSkeleton';
import { useAuth } from '../../auth/AuthContext';
import { HomeEntranceContext, HomeSection, HomeText } from '../../pages/tenant/tenantHomeMotion';
import { ContactCheckResult, Draft, indianDate, normalizeEmail, normalizeMobile, OnboardingDetail, onboardingError, onboardingRpc, refreshOnboarding, Terms, TermsInput } from './onboardingApi';
import { RoomRentFields, TermsSummary } from './RoomRentFields';
import { LocalMedia, SecureMediaButton, TenantMediaFields } from './TenantMediaFields';
import './onboarding.css';

export function OnboardingForm({ draft, owner }: { draft: Draft; owner: boolean }) {
 const { user,profile }=useAuth();const location=useLocation();const [enteredAt]=useState(()=>performance.now());const [step,setStep]=useState(0);const [detail,setDetail]=useState<OnboardingDetail|null>(null);const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [saveNotice,setSaveNotice]=useState('');const [completed,setCompleted]=useState('');
 const [depositPrompt,setDepositPrompt]=useState(false);
 const [name,setName]=useState(owner?'':profile?.full_name||'');const [email,setEmail]=useState(owner?'':user?.email||'');const [mobile,setMobile]=useState(owner?'':profile?.mobile_number||'');const [alternate,setAlternate]=useState('');const [consent,setConsent]=useState(false);
 const [emailCheck,setEmailCheck]=useState<ContactCheckResult|null>(null);const [mobileCheck,setMobileCheck]=useState<ContactCheckResult|null>(null);const [contactChecking,setContactChecking]=useState(false);const [contactCheckFailed,setContactCheckFailed]=useState(false);const [contactCheckAttempt,setContactCheckAttempt]=useState(0);
 const [input,setInput]=useState<TermsInput>({joiningDate:indianDate(),stayType:'MONTHLY',days:1});const [quote,setQuote]=useState<Terms|null>(null);const [selection,setSelection]=useState<Terms|null>(null);const [files,setFiles]=useState<LocalMedia[]>([]);const [retry,setRetry]=useState(0);
 useEffect(()=>{setFiles([]);},[draft.id]);
 const refresh=useCallback(async()=>{const value=await onboardingRpc<OnboardingDetail>('tenant_onboarding_detail_v1',{p_id:draft.id});setDetail(value);},[draft.id]);
 useEffect(()=>{let active=true;setLoading(true);void onboardingRpc<OnboardingDetail>('tenant_onboarding_detail_v1',{p_id:draft.id}).then(value=>{if(!active)return;setDetail(value);if(value.full_name){setName(value.full_name);setEmail(value.email);setMobile(value.mobile);setAlternate(value.alternate_mobile||'');setConsent(!!value.consent_at);}if(value.requested_terms){setInput({joiningDate:value.requested_terms.joiningDate,stayType:value.requested_terms.stayType,days:value.requested_terms.days||1,agreedRent:owner?value.requested_terms.agreedRent:undefined});setSelection(value.requested_terms);setQuote(value.requested_terms);}if(value.status==='DRAFT'&&owner){const hasDetails=!!value.full_name&&!!value.email&&!!value.mobile&&!!value.consent_at;const hasDocument=value.media.some(media=>media.category==='DOCUMENT'&&media.status==='VERIFIED');const hasPhoto=value.media.some(media=>media.category==='PHOTO'&&media.status==='VERIFIED');setStep(!hasDetails?0:!value.requested_terms?1:!hasDocument?2:!hasPhoto?3:4);}else if(value.status!=='DRAFT')setCompleted(value.status);}).catch(reason=>{if(active)setError(onboardingError(reason));}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[draft.id,owner,retry]);
 useEffect(()=>{const unfinished=files.some(file=>!file.verified)||busy;const handler=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};if(unfinished)window.addEventListener('beforeunload',handler);return()=>window.removeEventListener('beforeunload',handler);},[files,busy]);
 useEffect(()=>{
  let active=true;
  const validEmail=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email));
  const validMobile=/^[6-9]\d{9}$/.test(normalizeMobile(mobile));
  setContactChecking(false);
  setContactCheckFailed(false);
  setEmailCheck(validEmail?null:email.trim()?{valid:false,message:'Enter a valid email address.'}:null);
  setMobileCheck(validMobile?null:mobile.trim()?{valid:false,message:'Enter a valid Indian mobile number.'}:null);
  if(!validEmail||!validMobile)return()=>{active=false;};
  setContactChecking(true);
  const timer=window.setTimeout(()=>{
   void onboardingRpc<ContactCheckResult>('tenant_onboarding_contact_check_v1',{p_id:draft.id,p_email:normalizeEmail(email),p_mobile:normalizeMobile(mobile)})
    .then(result=>{
     if(!active)return;
     const emailValid=owner?result.emailValid===true:result.valid===true;
     const mobileValid=owner?result.mobileValid===true:result.valid===true;
     setEmailCheck({valid:emailValid,message:emailValid?'Email is available for this PG.':result.message||'These contact details cannot be used for a new joining request at this PG.'});
     setMobileCheck({valid:mobileValid,message:mobileValid?'Mobile number is available for this PG.':result.message||'These contact details cannot be used for a new joining request at this PG.'});
    })
    .catch(()=>{if(active){setContactCheckFailed(true);setEmailCheck({valid:false,message:'Contact validation could not be completed. Please retry.'});setMobileCheck({valid:false,message:'Contact validation could not be completed. Please retry.'});}})
    .finally(()=>{if(active)setContactChecking(false);});
  },500);
  return()=>{active=false;window.clearTimeout(timer);};
 },[draft.id,email,mobile,owner,contactCheckAttempt]);
 const details={fullName:name,email,mobile:normalizeMobile(mobile),alternateMobile:normalizeMobile(alternate),consent};
 const termsInput=()=>({...input,agreedRent:owner?input.agreedRent:undefined});
 const save=async()=>{if(!quote)throw new Error('Choose available inventory and review the current rent.');const saved=await onboardingRpc<Terms>('tenant_onboarding_save_v1',{p_id:draft.id,p_details:details,p_bed:quote.bedId,p_terms:termsInput()});if(JSON.stringify(saved)!==JSON.stringify(quote)){setQuote(saved);setSelection(saved);throw new Error('Pricing changed. Return to Room & Rent, review the updated price, then continue.');}setSelection(saved);await refresh();};
 const saveDraft=async()=>{setError('');setSaveNotice('');setBusy(true);try{await save();setSaveNotice('Draft saved. Nothing has been submitted.');}catch(reason){setError(onboardingError(reason));}finally{setBusy(false);}};
 const next=async()=>{setError('');setSaveNotice('');setBusy(true);try{
  if(step===0){if(!/^[6-9]\d{9}$/.test(normalizeMobile(mobile))||(alternate&&!/^[6-9]\d{9}$/.test(normalizeMobile(alternate))))throw new Error('Enter a valid 10-digit Indian mobile number.');if(!name.trim()||!email.trim()||!consent)throw new Error('Complete the details and privacy acknowledgment.');if(contactChecking||!emailCheck?.valid||!mobileCheck?.valid)throw new Error('Complete contact validation before continuing.');}
  if(step===1)await save();
  if(step===2&&!detail?.media.some(m=>m.category==='DOCUMENT'&&m.status==='VERIFIED'))throw new Error('Upload at least one government ID before continuing.');
  if(step===3&&!detail?.media.some(m=>m.category==='PHOTO'&&m.status==='VERIFIED'))throw new Error('Confirm and upload a tenant photograph before continuing.');
  if((step===2||step===3)&&files.some(file=>file.category===(step===2?'DOCUMENT':'PHOTO')&&!file.verified))throw new Error('Finish or remove incomplete uploads.');
  if(step===4){await save();const result=await onboardingRpc<{status:string}>(owner?'tenant_onboarding_allocate_v1':'tenant_onboarding_submit_v1',owner?{p_id:draft.id,p_bed:quote!.bedId,p_terms:termsInput(),p_expected_terms:quote}:{p_id:draft.id,p_expected_terms:quote});await refreshOnboarding();setCompleted(result.status);if(owner&&result.status==='APPROVED')setDepositPrompt(true);
  }else setStep(step+1);
 }catch(reason){const message=reason instanceof Error?reason.message:String(reason);const duplicateCode=message.match(/DUPLICATE_CONTACT:([A-Z_]+)/)?.[1];if(duplicateCode==='ACTIVE_STAY')setError(owner?'The tenant must complete checkout before joining another PG.':'You already have an active PG stay. Please complete checkout before joining another PG.');else if(duplicateCode==='UNRESOLVED_REQUEST')setError(owner?'A joining request with these contact details already exists.':'These contact details cannot be used for a new joining request at this PG. Please contact the PG owner.');else if(duplicateCode==='EMAIL_CONFLICT')setError(owner?'This email is already registered to an active tenant in this PG.':'These contact details cannot be used for a new joining request at this PG. Please contact the PG owner.');else if(duplicateCode==='MOBILE_CONFLICT')setError(owner?'This mobile number is already registered to an active tenant in this PG.':'These contact details cannot be used for a new joining request at this PG. Please contact the PG owner.');else if(duplicateCode==='EMAIL_AND_MOBILE_CONFLICT')setError(owner?'These email and mobile details are already registered to active tenants in this PG.':'These contact details cannot be used for a new joining request at this PG. Please contact the PG owner.');else setError(onboardingError(reason));}finally{setBusy(false);}};
 if(loading)return owner ? <div role="status" aria-label="Loading onboarding"><Skeleton className="owner-detail-skeleton"/></div> : <div className="on-skeleton" role="status">Loading onboarding...</div>;
 if(!detail)return <div className="on-panel" role="alert">{error}<button onClick={()=>setRetry(n=>n+1)}>Retry</button></div>;
 if(completed)return <section className="on-panel">{depositPrompt&&<OnboardingDepositPrompt onboardingId={draft.id} onClose={()=>setDepositPrompt(false)}/>}<h1>{completed==='APPROVED'?'Tenant Added Successfully':completed==='PENDING'?'Joining Request Submitted':'Your Joining Request'}</h1><p>{completed==='APPROVED'?'The tenant stay and bed assignment have been saved.':completed==='PENDING'?'Your request has been sent to the PG owner. Check My Requests for updates. No bed has been allocated yet.':`Current status: ${completed.replaceAll('_',' ')}`}</p><p>{draft.propertyName} · {selection?.sharingName} · {input.joiningDate} · {input.stayType}</p>{!owner&&<small>Reference: {draft.id}</small>}<div className="on-actions"><Link className="on-primary" to={owner?`/owner/tenants?propertyId=${encodeURIComponent(draft.propertyId)}`:'/tenant/requests'} state={owner?location.state:undefined}>{owner?'View All Tenants':'View My Requests'}</Link><Link to={owner?'/owner/dashboard':'/tenant/home'}>Back to Home</Link></div></section>;

 const stepName=['Basic Details','Room & Rent','Government ID','Tenant Photograph','Review & Submit'][step];
 const stepContent=<section className="on-panel" data-onboarding-step={step}>
  {step===0&&<div className="on-fields"><label>Full Name<input required maxLength={160} value={name} onChange={e=>setName(e.target.value)}/></label><label>Email Address<input required type="email" maxLength={254} value={email} onChange={e=>setEmail(e.target.value)}/>{contactChecking&&<small className="on-notice">Checking email...</small>}{emailCheck&&<small className={emailCheck.valid?'on-notice':'on-error'}>{emailCheck.message}</small>}</label><label>Mobile Number<input required type="tel" inputMode="tel" autoComplete="tel" value={mobile} onChange={e=>setMobile(e.target.value)}/>{contactChecking&&<small className="on-notice">Checking mobile...</small>}{mobileCheck&&<small className={mobileCheck.valid?'on-notice':'on-error'}>{mobileCheck.message}</small>}{contactCheckFailed&&<button type="button" className="mt-1 text-xs font-semibold underline" onClick={()=>setContactCheckAttempt(attempt=>attempt+1)}>Retry contact check</button>}</label><label>Alternate Mobile Number (Optional)<input type="tel" value={alternate} onChange={e=>setAlternate(e.target.value)}/></label><label>Joining Date<input type="date" required value={input.joiningDate} onChange={e=>setInput({...input,joiningDate:e.target.value})}/></label><p className="on-notice">{owner?'Contact details entered here are unverified. The tenant can claim their account later; never ask for their password.':'These contact details belong to this joining request. Changing them does not change or verify your account profile.'}</p><PrivacyNotice/><label className="on-check"><input type="checkbox" required checked={consent} onChange={e=>setConsent(e.target.checked)}/>{owner?'The tenant authorized me to provide their details, identity documents and photograph for onboarding.':'I acknowledge how my details, identity documents and photograph are used for this joining request.'}</label></div>}
  {step===1&&<RoomRentFields id={draft.id} owner={owner} initial={selection} input={input} setInput={setInput} onQuote={setQuote}/>}
  {(step===2||step===3)&&<TenantMediaFields key={step} id={draft.id} category={step===2?'DOCUMENT':'PHOTO'} policy={draft.policy} existing={detail.media} local={files} setLocal={setFiles} onRefresh={refresh} busy={busy} setBusy={setBusy}/>}
  {step===4&&<>
   <section className="owner-review-block owner-review-property"><h2>Property</h2><p>{draft.propertyName}</p></section>
   <section className="owner-review-block owner-review-personal"><div className="on-section-heading"><h2>Basic Details</h2><button type="button" onClick={()=>setStep(0)}>Edit</button></div><p>{name}</p><p>{email}</p><p>{mobile}</p></section>
   <section className="owner-review-block owner-review-room"><div className="on-section-heading"><h2>Room & Rent</h2><button type="button" onClick={()=>setStep(1)}>Edit</button></div>{quote&&<TermsSummary terms={quote} detailed={owner}/>}</section>
   <section className="owner-review-block owner-review-documents"><div className="on-section-heading"><h2>Government ID</h2><button type="button" onClick={()=>setStep(2)}>Edit</button></div><p>{detail.media.filter(m=>m.category==='DOCUMENT'&&m.status==='VERIFIED').length} document file(s) uploaded.</p></section>
   <section className="owner-review-block owner-review-personal"><div className="on-section-heading"><h2>Tenant Photograph</h2><button type="button" onClick={()=>setStep(3)}>Edit</button></div>{detail.media.filter(m=>m.category==='PHOTO'&&m.status==='VERIFIED').map(media=><SecureMediaButton key={media.id} media={media} portrait/>)}</section><PrivacyNotice/>
  </>}

 </section>;
 const formContent=<form className="on-page" onSubmit={event=>{event.preventDefault();void next();}}>
  <header><h1>{owner?<HomeText>Add Tenant</HomeText>:'Join '+draft.propertyName}</h1><p>{owner?<HomeText>{draft.propertyName}</HomeText>:draft.propertyName}</p></header>
  <div className="on-step" key={`progress-${step}`}>
   <strong>{owner?<HomeText>{`Step ${step+1} of 5 · ${stepName}`}</HomeText>:`Step ${step+1} of 5 · ${stepName}`}</strong>
   {owner?<><small>{(step+1)*20}% - Current step</small><AnimatedProgressBar max={5} value={step+1} label="Onboarding progress"/></>:<progress max={5} value={step+1}/>}
  </div>
  {error&&<p className="on-error" role="alert">{error}</p>}
  {owner&&saveNotice&&<p className="on-notice" role="status">{saveNotice}</p>}
  {owner?<HomeSection key={step} delay={step*45} className="owner-onboarding-step-motion">{stepContent}</HomeSection>:stepContent}
  <div className={`on-footer ${owner?'owner-onboarding-footer-with-save':''}`}>
   <button type="button" disabled={busy||step===0} onClick={()=>{setError('');setSaveNotice('');setStep(step-1);}}>Back</button>
   {owner&&<button type="button" className="owner-onboarding-save-draft" disabled={busy||step===0||!quote} title={step===0?'Save is available after you select a bed and review the current rent.':''} onClick={()=>void saveDraft()}>{busy?'Saving...':'Save Draft'}</button>}
   <button className="on-primary" type="submit" disabled={busy||contactChecking||(!emailCheck?.valid||!mobileCheck?.valid)||(step===1&&!quote)}>{busy?'Please wait...':step===4?(owner?'Add Tenant':'Submit Joining Request'):'Continue'}</button>
  </div>
 </form>;
 return owner?<HomeEntranceContext.Provider value={enteredAt}>{formContent}</HomeEntranceContext.Provider>:formContent;
}
export function PrivacyNotice(){return <p className="on-notice">Documents and photographs support the owner's onboarding review and management of your stay. They are stored in private storage and available only to you, this property's authorized owner, and specifically authorized administrators for a recorded operational purpose. Unfinished and rejected records follow the operator's configured retention policy. Active-stay records are retained; contact support for a deletion request. Uploading a document does not mean it has been government-verified.</p>;}
