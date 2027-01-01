import { TenantDetailOverview, TenantDetailHistory, TenantDetailSkeleton } from './TenantDetailPresentation';
import { TransferRequests } from '../transfers/TransferRequests';
import { AllTenantsPresentation } from './AllTenantsPresentation';
import { OnboardingDepositPrompt } from '../security-deposits/OnboardingDepositPrompt';
import { TenantSecurityDepositCard } from '../security-deposits/DepositSummary';
import React, { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, Pencil, BedDouble, Building2, LogOut, MapPin, QrCode, Search, Star } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { listOwnerPropertySummaries } from '../properties/propertyApi';
import { getPublicProperty } from '../properties/propertyApi';
import type { PropertyRecord, PublicPropertyRecord } from '../properties/propertyApi';
import { OwnerCheckoutManagementPage } from '../checkout/OwnerCheckoutManagementPage';
import {
  cancelCheckoutRequest,
  createCheckoutRequest,
  getCurrentStay,
  listTenantCheckoutRequests,
  refreshCheckoutData,
  submitCheckoutDispute,
} from '../checkout/checkoutApi';
import type { CheckoutStatus } from '../checkout/checkoutApi';
import { inventoryPage, InventoryRow } from '../properties/inventoryApi';
import { OwnerQrOnboarding } from '../properties/OwnerQrOnboarding';
import { BedReservations } from '../properties/BedReservations';
import { currentStayTerms, Draft, inr, indianDate, OnboardingDetail, OnboardingRow, Page, Policy, Terms, TermsInput, documentTypes, onboardingError, onboardingRead, onboardingRpc, refreshOnboarding } from './onboardingApi';
import { OnboardingForm } from './OnboardingForm';
import { RoomRentFields, TermsSummary } from './RoomRentFields';
import { SecureMediaButton } from './TenantMediaFields';
import { OwnerTenantActionSheet, TenantActionPreview } from './OwnerTenantActionSheet';
import { TenantStayConversionRequests } from '../rent/StayTypeConversion';
import { TenantReviewEntryCard, useTenantReviewData } from '../reviews/TenantReviewEntryCard';
import { publicAppUrl } from '../../lib/appUrl';
import { HomeEntranceContext, HomeSection, HomeText } from '../../pages/tenant/tenantHomeMotion';
import { TenantHomeHeaderTop } from '../../pages/tenant/TenantHomeHeaderTop';
import { CurrentRentDisplay } from '../../components/ui/CurrentRentDisplay';
import '../../pages/tenant/tenantHome.css';
import './onboarding.css';
import './tenantMyPg.css';

function PropertyFilter({value,onChange}:{value:string;onChange:(id:string)=>void}){
 const [rows,setRows]=useState<PropertyRecord[]>([]);const [page,setPage]=useState(0);const [total,setTotal]=useState(0);const [error,setError]=useState('');const [loading,setLoading]=useState(false);const [retry,setRetry]=useState(0);
 useEffect(()=>{let active=true;setLoading(true);setError('');void listOwnerPropertySummaries({limit:20,offset:page*20}).then(result=>{if(active){setRows(result.items);setTotal(result.totalCount);}}).catch(reason=>{if(active)setError(onboardingError(reason));}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[page,retry]);
 return <label>Property<select value={value} disabled={loading} onChange={event=>onChange(event.target.value)}><option value="">All Properties</option>{value&&!rows.some(row=>row.id===value)&&<option value={value}>Selected property</option>}{rows.map(row=><option key={row.id} value={row.id}>{row.propertyName}</option>)}</select>{total>20&&<span className="on-pager"><button type="button" disabled={!page} onClick={()=>setPage(page-1)}>Previous</button><button type="button" disabled={(page+1)*20>=total} onClick={()=>setPage(page+1)}>Next</button></span>}{error&&<span role="alert">{error}<button type="button" onClick={()=>setRetry(n=>n+1)}>Retry</button></span>}</label>;
}
function InventoryFilter({propertyId,kind,value,onChange,floorId}:{propertyId:string;kind:'floors'|'rooms'|'sharing';value:string;onChange:(id:string)=>void;floorId?:string}){
 const [rows,setRows]=useState<InventoryRow[]>([]);const [page,setPage]=useState(0);const [total,setTotal]=useState(0);const [error,setError]=useState('');
 useEffect(()=>setPage(0),[propertyId,floorId]);
 useEffect(()=>{let active=true;setRows([]);setError('');if(!propertyId)return;void inventoryPage(propertyId,kind,page*30,floorId?{floorId}:{},30).then(result=>{if(active){setRows(result.items);setTotal(result.totalCount);}}).catch(reason=>{if(active)setError(onboardingError(reason));});return()=>{active=false;};},[propertyId,kind,page,floorId]);
 return <label>{kind==='sharing'?'Sharing Type':kind==='floors'?'Floor':'Room'}<select value={value} disabled={!propertyId||!!error} onChange={event=>onChange(event.target.value)}><option value="">{propertyId?'All':'Select a property first'}</option>{value&&!rows.some(row=>row.id===value)&&<option value={value}>Selected</option>}{rows.map(row=><option key={row.id} value={row.id}>{row.name||row.room_number}</option>)}</select>{total>30&&propertyId&&<span className="on-pager"><button type="button" disabled={!page} onClick={()=>setPage(page-1)}>Previous</button><button type="button" disabled={(page+1)*30>=total} onClick={()=>setPage(page+1)}>Next</button></span>}{error&&<small role="alert">{error}</small>}</label>;
}
export function OwnerOnboardingPage(){const location=useLocation();const [params]=useSearchParams();const propertyId=params.get('propertyId');if(location.pathname.endsWith('/add')||params.get('manual')==='1')return <Navigate to={`/owner/tenant-onboarding?tab=qr${propertyId?`&propertyId=${encodeURIComponent(propertyId)}`:''}`} replace/>;return params.get('tab')==='qr'?<div className="on-page"><Link to="/owner/tenant-onboarding">Back to Joining Requests</Link><OwnerQrOnboarding initialPropertyId={propertyId||undefined}/></div>:<OnboardingList owner mode="REQUESTS"/>;}
export function OwnerOperationalTenantsPage(){const [params]=useSearchParams();return params.get('tab')==='checkouts'?<OwnerCheckoutManagementPage/>:<OnboardingList owner mode={params.get('tab')==='documents'?'DOCUMENTS':'STAYS'}/>;}
export function TenantRequestsLivePage(){return <><TransferRequests/><TenantStayConversionRequests/><OnboardingList owner={false} mode="REQUESTS"/></>;}
export function OnboardingList({owner,mode}:{owner:boolean;mode:'REQUESTS'|'STAYS'|'DOCUMENTS'}){
 const listLocation=useLocation();const restoredList=owner&&mode==='STAYS'?(listLocation.state as {tenantList?:{filters:Record<string,string>;page:number;scrollTop:number}}|null)?.tenantList:undefined;const firstFilterEffect=useRef(true);const restoredScroll=useRef(false);
 const [params]=useSearchParams();
 const [filters,setFilters]=useState<Record<string,string>>(()=>{
  const initial={...(restoredList?.filters||{propertyId:owner?params.get('propertyId')||'':'',status:''})};
  if(owner&&mode==='STAYS')delete initial.status;
  if(owner&&mode==='REQUESTS')initial.status='PENDING';
  return initial;
 });
 const [page,setPage]=useState(restoredList?.page||0);const [result,setResult]=useState<Page<OnboardingRow>>({items:[],total:0});const [loading,setLoading]=useState(true);const [error,setError]=useState('');const [refresh,setRefresh]=useState(0);
 const [deletingId,setDeletingId]=useState<string|null>(null);
 const key=JSON.stringify(filters);useEffect(()=>{if(firstFilterEffect.current){firstFilterEffect.current=false;return;}setPage(0);},[key,mode]);
 useEffect(()=>{if(loading||restoredScroll.current||!restoredList)return;restoredScroll.current=true;const frame=requestAnimationFrame(()=>document.querySelector('.owner-main-scroll')?.scrollTo(0,restoredList.scrollTop));return()=>cancelAnimationFrame(frame);},[loading,restoredList]);
 useEffect(()=>{
  let active=true;
  setLoading(true);
  setError('');
  const timer=window.setTimeout(()=>{
    const requestFilters:Record<string,string>={...JSON.parse(key)};
   if(owner&&mode==='STAYS')requestFilters.status='ACTIVE';
    if(owner&&mode==='REQUESTS')requestFilters.status='PENDING';
   void onboardingRead<Page<OnboardingRow>>('tenant_onboarding_list_v1',{p_mode:mode,p_filters:requestFilters,p_offset:page*20,p_limit:20})
    .then(value=>{
     if(!active)return;
     setResult(value);
     if(owner&&mode==='STAYS'){
      const lastPage=Math.max(0,Math.ceil(value.total/20)-1);
      if(page>lastPage)setPage(lastPage);
     }
    })
    .catch(reason=>{if(active)setError(onboardingError(reason));})
    .finally(()=>{if(active)setLoading(false);});
  },200);
  return()=>{active=false;window.clearTimeout(timer);};
 },[key,page,mode,refresh,owner]);
 useEffect(()=>{const reload=()=>setRefresh(value=>value+1);window.addEventListener('tenant-allocation-updated',reload);return()=>window.removeEventListener('tenant-allocation-updated',reload);},[]);
 const filter=(name:string,value:string)=>setFilters(current=>({...current,[name]:value}));const title=mode==='STAYS'?'All Tenants':mode==='DOCUMENTS'?'Tenant Documents':owner?'Joining Requests':'My Requests';
 if(owner&&mode==='STAYS')return <AllTenantsPresentation result={result} loading={loading} error={error} retry={()=>setRefresh(n=>n+1)} filters={filters} setFilters={setFilters} page={page} setPage={setPage} renderFilters={(draft,setDraft)=><>
  <PropertyFilter value={draft.propertyId||''} onChange={id=>setDraft(current=>({...current,propertyId:id,floorId:'',roomId:'',sharingId:''}))}/>
  <label>Stay Type<select value={draft.stayType||''} onChange={e=>setDraft(current=>({...current,stayType:e.target.value}))}><option value="">All</option><option value="MONTHLY">Monthly</option><option value="DAILY">Daily</option></select></label>
  <InventoryFilter propertyId={draft.propertyId||''} kind="floors" value={draft.floorId||''} onChange={id=>setDraft(current=>({...current,floorId:id,roomId:''}))}/>
  <InventoryFilter propertyId={draft.propertyId||''} kind="rooms" floorId={draft.floorId} value={draft.roomId||''} onChange={id=>setDraft(current=>({...current,roomId:id}))}/>
  <InventoryFilter propertyId={draft.propertyId||''} kind="sharing" value={draft.sharingId||''} onChange={id=>setDraft(current=>({...current,sharingId:id}))}/>
 </>}/>;
 return <div className="on-page"><header className="on-section-heading"><h1>{title}</h1></header>{owner&&mode==='REQUESTS'&&<Link to="/owner/tenant-onboarding?tab=qr"><QrCode size={18} className="inline"/> Display existing property QR</Link>}
 {mode==='REQUESTS'&&!owner&&<div className="on-tabs">{[['','All',result.counts?.all],['PENDING','Pending',result.counts?.pending],['APPROVED','Approved',result.counts?.approved],['REJECTED','Rejected',result.counts?.rejected]].map(([value,label,count])=><button key={String(value)} type="button" aria-pressed={filters.status===value} onClick={()=>filter('status',String(value))}>{label} {!loading&&!error&&count!=null?`(${count})`:''}</button>)}</div>}
 <div className="on-filter-grid"><label><span><Search size={14} className="inline"/> Tenant name or mobile</span><input type="search" maxLength={100} value={filters.search||''} onChange={e=>filter('search',e.target.value)}/></label>{owner&&<PropertyFilter value={filters.propertyId||''} onChange={id=>setFilters(current=>({...current,propertyId:id,floorId:'',roomId:'',sharingId:''}))}/>}<label>Stay Type<select value={filters.stayType||''} onChange={e=>filter('stayType',e.target.value)}><option value="">All</option><option value="MONTHLY">Monthly</option><option value="DAILY">Daily</option></select></label>
 {mode==='REQUESTS'?<><label>Source<select value={filters.source||''} onChange={e=>filter('source',e.target.value)}><option value="">All</option><option value="QR">QR</option><option value="MANUAL">Manual</option></select></label><label>Joining Date<input type="date" value={filters.date||''} onChange={e=>filter('date',e.target.value)}/></label></>:<><label>Stay Status<select value={filters.status||''} onChange={e=>filter('status',e.target.value)}><option value="">All</option><option value="ACTIVE">Active</option><option value="ENDED">Ended</option></select></label>{owner&&<><InventoryFilter propertyId={filters.propertyId||''} kind="floors" value={filters.floorId||''} onChange={id=>setFilters(current=>({...current,floorId:id,roomId:''}))}/><InventoryFilter propertyId={filters.propertyId||''} kind="rooms" floorId={filters.floorId} value={filters.roomId||''} onChange={id=>filter('roomId',id)}/><InventoryFilter propertyId={filters.propertyId||''} kind="sharing" value={filters.sharingId||''} onChange={id=>filter('sharingId',id)}/></>}</>}
 {mode==='DOCUMENTS'&&<label>Document Type<select value={filters.documentType||''} onChange={e=>filter('documentType',e.target.value)}><option value="">All</option>{Object.entries(documentTypes).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>}</div>
 {loading?<div className="on-skeleton" role="status">Loading {title.toLowerCase()}...</div>:error?<div className="on-error" role="alert">{error}<button onClick={()=>setRefresh(n=>n+1)}>Retry</button></div>:<>{!result.items.length&&<div className="on-panel"><p>No matching records.</p>{!owner&&<Link to="/tenant/explore">Explore PGs</Link>}</div>}<div className="on-list">{result.items.map(row=><article className="on-panel" key={row.id}><div className="on-person-heading"><span className="on-avatar">{row.fullName.trim().split(/\s+/).map(part=>part[0]).join('').slice(0,2)||'PG'}</span><div><h2>{row.fullName||'Unfinished draft'}</h2><p>{row.mobile}</p></div><span className={`on-status on-status-${row.status.toLowerCase()}`}>{row.status.replaceAll('_',' ')}</span></div><p>{row.propertyName}</p><p>{row.terms?.sharingName||'Not selected'} · {row.terms?.stayType||row.stayType||'Not configured'} · {row.joiningDate||'No joining date'}</p><small>{row.source} · Submitted {row.submittedAt?new Date(row.submittedAt).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'}):'Not submitted'}</small>{row.stayStatus&&<><p>{row.terms?.floorName} · Room {row.terms?.roomNumber} · Bed {row.terms?.bedLabel}</p><p>Agreed rent: ₹{row.terms?.agreedRent} · {row.stayStatus}</p><small>Account: {row.accountStatus}</small></>} <div className="on-actions"><Link className="on-primary" to={owner?`/owner/${mode==='REQUESTS'?'tenant-onboarding':'tenants'}/${row.id}`:`/tenant/requests/${row.id}`}>{row.status==='DRAFT'?'Continue Draft':mode==='DOCUMENTS'?'View Documents':'View Details'}</Link>{!owner&&row.status==='DRAFT'&&<button type="button" disabled={deletingId!==null} onClick={async()=>{if(deletingId!==null||!window.confirm('Delete this incomplete draft? Its incomplete application and uploaded files will be removed.'))return;setDeletingId(row.id);setError('');try{await onboardingRpc('tenant_onboarding_review_v1',{p_id:row.id,p_action:'CANCEL'});setResult(current=>({...current,items:current.items.filter(item=>item.id!==row.id),total:Math.max(0,current.total-1)}));await refreshOnboarding();setRefresh(value=>value+1);}catch(reason){setError(onboardingError(reason));}finally{setDeletingId(null);}}}>{deletingId===row.id?'Deleting...':'Delete Draft'}</button>}{owner&&['PENDING','AWAITING_CONFIRMATION'].includes(row.status)&&<Link to={`/owner/tenant-onboarding/${row.id}?review=1`}>Approve / Reject</Link>}</div></article>)}</div><div className="on-pager"><button disabled={!page} onClick={()=>setPage(page-1)}>Previous</button><span>{result.total} records · Page {page+1}</span><button disabled={(page+1)*20>=result.total} onClick={()=>setPage(page+1)}>Next</button></div></>}
 {!owner&&<Link to="/tenant/claim-stay">Have an invitation? Claim your existing stay</Link>}
 </div>;
}
export function OnboardingDetailPage({owner}:{owner:boolean}){
 const [depositPrompt,setDepositPrompt]=useState(false);
 const detailLocation=useLocation();const redesigned=owner&&detailLocation.pathname.startsWith('/owner/tenants/');
 const {onboardingId=''}=useParams();const navigate=useNavigate();const [detail,setDetail]=useState<OnboardingDetail|null>(null);const [policy,setPolicy]=useState<Policy|null>(null);const [loading,setLoading]=useState(true);const [error,setError]=useState('');const [notice,setNotice]=useState('');const [refresh,setRefresh]=useState(0);const [busy,setBusy]=useState(false);const [reject,setReject]=useState(false);const [reason,setReason]=useState('');const [claim,setClaim]=useState('');
 const [actionPreview,setActionPreview]=useState<TenantActionPreview|null>(null);
 useEffect(()=>{let active=true;setLoading(true);setError('');void Promise.all([onboardingRpc<OnboardingDetail>('tenant_onboarding_detail_v1',{p_id:onboardingId}),onboardingRpc<Policy>('tenant_onboarding_policy_v1')]).then(([record,limits])=>{if(active){setDetail(record);setPolicy(limits);}}).catch(value=>{if(active)setError(onboardingError(value));}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[onboardingId,refresh]);
 const run=async(action:()=>Promise<unknown>,message:string)=>{setBusy(true);setError('');try{await action();await refreshOnboarding();setNotice(message);setRefresh(n=>n+1);}catch(value){setError(onboardingError(value));}finally{setBusy(false);}};
 if(loading)return redesigned?<TenantDetailSkeleton/>:<div className="on-page"><div className="on-skeleton" role="status">Loading record...</div></div>;
 if(!detail)return <div className="on-page"><p role="alert">{error}</p><button onClick={()=>setRefresh(n=>n+1)}>Retry</button></div>;
 if(detail.status==='DRAFT'&&owner)return <Navigate to="/owner/tenant-onboarding?tab=qr" replace/>;
 if(detail.status==='DRAFT'&&policy)return <OnboardingForm draft={{id:detail.id,propertyId:detail.property_id,propertyName:detail.propertyName,policy}} owner={owner}/>;
 const terms=detail.stay
  ?currentStayTerms(detail.stay.terms,{baseRent:detail.stay.base_rent,agreedRent:detail.stay.agreed_rent,stayType:detail.stay.stay_type})
  :detail.requested_terms;
 return <div className={`on-page ${redesigned?"td-page":""}`}>{redesigned?<><TenantDetailOverview detail={detail} terms={terms}/>{error&&<p className="on-error" role="alert">{error}</p>}{notice&&<p className="on-notice" role="status">{notice}</p>}</>:<><Link to={owner?'/owner/tenant-onboarding':'/tenant/requests'}>Back to Requests</Link><header><h1>{detail.full_name}</h1><p>{detail.propertyName} · {detail.status.replaceAll('_',' ')}</p></header>{error&&<p className="on-error" role="alert">{error}</p>}{notice&&<p className="on-notice" role="status">{notice}</p>}<div className="on-detail-grid"><section className="on-panel"><h2>Overview</h2><p>{detail.email}</p><p>{detail.mobile}{detail.alternate_mobile?` · Alternate: ${detail.alternate_mobile}`:''}</p><p>Joining: {detail.joining_date} · {detail.stay?.status||'No active stay'}</p><small>Account {detail.user_id?'associated':'not yet claimed'}</small>{detail.media.filter(m=>m.category==='PHOTO').map(media=><SecureMediaButton key={media.id} media={media} portrait/>)}</section><section className="on-panel"><h2>Room & Rent Details</h2>{terms&&<TermsSummary terms={terms}/>}<p className="on-notice">No rent or security deposit payment is recorded by onboarding.</p></section></div><section className="on-panel"><h2>Government ID Documents</h2>{detail.media.filter(m=>m.category==='DOCUMENT').map(media=><SecureMediaButton key={media.id} media={media}/>)}{!detail.media.some(m=>m.category==='DOCUMENT')&&<p>No retained document is available.</p>}</section></>}
 {detail.status==='REJECTED'&&<p className="on-error">{detail.rejection_reason||'The owner did not approve this request.'}</p>}
 {detail.proposed_terms&&detail.status==='AWAITING_CONFIRMATION'&&<section className="on-panel"><h2>Changed Terms</h2><p>Compare these terms with the original request above. Approval does not reserve this bed.</p><TermsSummary terms={detail.proposed_terms}/>{detail.accepted_version===detail.proposal_version?<p className="on-notice">Tenant accepted these terms. The owner can now recheck availability and allocate.</p>:!owner?<button className="on-primary" disabled={busy} onClick={()=>void run(()=>onboardingRpc('tenant_onboarding_review_v1',{p_id:detail.id,p_action:'ACCEPT',p_version:detail.proposal_version}),'Terms accepted. Awaiting owner allocation.')}>I Accept These Terms</button>:<p className="on-notice">Waiting for the tenant to accept these terms.</p>}</section>}
 {owner&&['PENDING','AWAITING_CONFIRMATION'].includes(detail.status)&&<><ApprovalPanel key={`${detail.id}:${detail.proposal_version}`} detail={detail} onDone={(status)=>{if(status==='APPROVED')setDepositPrompt(true);setNotice(status==='APPROVED'?'Tenant approved and bed allocated. Billing and the first eligible invoice were initialized automatically.':status==='RESERVED'?'Future joining date reserved. No active stay or billing was started.':'Changed terms sent to the tenant. No bed has been allocated.');setRefresh(n=>n+1);}}/><section className="on-panel">{reject?<><h2>Reject Joining Request?</h2><label>Reason (Optional)<textarea maxLength={2000} value={reason} onChange={e=>setReason(e.target.value)}/></label><div className="on-actions"><button disabled={busy} onClick={()=>void run(()=>onboardingRpc('tenant_onboarding_review_v1',{p_id:detail.id,p_action:'REJECT',p_reason:reason}),'Request rejected.')}>Confirm Rejection</button><button disabled={busy} onClick={()=>setReject(false)}>Keep Request</button></div></>:<button onClick={()=>setReject(true)}>Reject Request</button>}</section></>}
 {!owner&&['PENDING','AWAITING_CONFIRMATION'].includes(detail.status)&&<button disabled={busy} onClick={()=>{if(window.confirm('Cancel this pending joining request?'))void run(()=>onboardingRpc('tenant_onboarding_review_v1',{p_id:detail.id,p_action:'CANCEL'}),'Request cancelled.');}}>Cancel Pending Request</button>}
 {owner&&detail.source==='MANUAL'&&!detail.user_id&&detail.status==='APPROVED'&&<section className="on-panel"><h2>Tenant Account Association</h2><p>Issue a short-lived invitation and share it privately with the tenant. They must sign in using the verified email on this record. No account lookup is exposed.</p><button disabled={busy} onClick={()=>void run(async()=>{setClaim(await onboardingRpc<string>('tenant_issue_claim_v1',{p_id:detail.id}));},'Invitation created. It expires in 48 hours.')}>Create / Replace Invitation</button>{claim&&<div className="on-notice"><p>Invitation code: <code>{claim}</code></p><button onClick={()=>void navigator.clipboard.writeText(publicAppUrl(`/tenant/claim-stay?code=${encodeURIComponent(claim)}`)).then(()=>setNotice('Invitation link copied.')).catch(()=>setError('Clipboard unavailable. Copy the invitation code manually.'))}>Copy Private Invitation Link</button></div>}</section>}
 {detail.stay&&owner&&detail.stay.status==='ACTIVE'&&<div className="on-actions"><button onClick={()=>setActionPreview({action:'rent',stayId:detail.stay?.id||null,propertyId:detail.property_id,name:detail.full_name,property:detail.propertyName,terms})}>{redesigned&&<Pencil size={15}/>}Edit Rent & Stay Type</button><button onClick={()=>setActionPreview({action:'transfer',stayId:detail.stay?.id||null,propertyId:detail.property_id,name:detail.full_name,property:detail.propertyName,terms})}>{redesigned&&<ArrowLeftRight size={15}/>}Transfer Tenant</button></div>}
 {depositPrompt&&<OnboardingDepositPrompt onboardingId={onboardingId} onClose={()=>setDepositPrompt(false)}/>}
 {detail.stay&&<TenantSecurityDepositCard stayId={detail.stay.id} owner={owner}/>}
 <OwnerTenantActionSheet preview={actionPreview} onClose={()=>setActionPreview(null)} onSuccess={(message)=>setNotice(message)} />
 {redesigned?<TenantDetailHistory detail={detail}/>:<> <section className="on-panel"><h2>History</h2><p>Source: {detail.source}</p><ol className="on-history">{detail.history.map((event,index)=><li key={index}>{event.event.replaceAll('_',' ')} · {new Date(event.created_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}</li>)}</ol></section></>}</div>;
}
export function ApprovalPanel({detail,onDone}:{detail:OnboardingDetail;onDone:(status:string)=>void}){
 const initial=detail.proposed_terms||detail.requested_terms!;const [input,setInput]=useState<TermsInput>({joiningDate:initial.joiningDate,stayType:initial.stayType,days:initial.days||1,agreedRent:initial.agreedRent});const [quote,setQuote]=useState<Terms|null>(null);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [confirm,setConfirm]=useState(false);const [reservationCreated,setReservationCreated]=useState(false);const reservationKey=useRef(crypto.randomUUID());const ownerQr=detail.source==='QR';const futureJoining=ownerQr&&input.joiningDate>indianDate();
 useEffect(()=>setConfirm(false),[quote]);
 return <section className="on-panel"><h2>{futureJoining?'Reserve a Future Bed':'Approve & Allocate Bed'}</h2><p>Recheck current availability and agreed terms. Material changes require tenant acceptance before activation.</p><RoomRentFields id={detail.id} owner initial={initial} input={input} setInput={setInput} onQuote={setQuote} ownerQr={ownerQr}/>{quote&&detail.requested_terms&&quote.baseRent!==detail.requested_terms.baseRent&&<p className="on-notice">Original requested rent: ₹{detail.requested_terms.baseRent}. Current base rent: ₹{quote.baseRent}. Review this change.</p>}{futureJoining&&<p className="on-notice">This creates a future reservation only. It does not start an active stay or rent billing. Behind an occupied daily stay, planned checkout sets the earliest joining date; the incoming tenant still cannot be activated until actual checkout.</p>}<label className="on-check"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>I confirm this bed is eligible for the selected joining period and agree to the final terms.</label>{error&&<p role="alert" className="on-error">{error}</p>}{reservationCreated&&<p role="status" className="on-notice">Bed reserved. It remains unoccupied until actual joining is confirmed.</p>}<button className="on-primary" disabled={busy||!quote||!confirm||reservationCreated} onClick={async()=>{setBusy(true);setError('');try{const result=futureJoining?await onboardingRpc<{status:string}>('owner_reserve_onboarding_bed_v1',{p_id:detail.id,p_bed:quote!.bedId,p_terms:input,p_expected_terms:quote,p_idempotency_key:reservationKey.current}):await onboardingRpc<{status:string}>('tenant_onboarding_allocate_v1',{p_id:detail.id,p_bed:quote!.bedId,p_terms:input,p_expected_terms:quote});if(result.status==='RESERVED')setReservationCreated(true);await refreshOnboarding();onDone(result.status);}catch(reason){setError(onboardingError(reason));}finally{setBusy(false);}}}>{busy?'Saving...':reservationCreated?'Bed Reserved':futureJoining?'Reserve Bed':'Approve & Allocate Bed'}</button>{reservationCreated&&<BedReservations propertyId={detail.property_id} onboardingId={detail.id} onChange={action=>{if(action==='cancel'){setReservationCreated(false);reservationKey.current=crypto.randomUUID();}else onDone('APPROVED');}}/>}</section>;
}
export function TenantClaimStayPage(){
 const [params]=useSearchParams();const navigate=useNavigate();const {refreshProfile}=useAuth();const [code,setCode]=useState(params.get('code')||'');const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 useEffect(()=>{if(params.has('code'))navigate('/tenant/claim-stay',{replace:true});},[params,navigate]);
 return <form className="on-page" onSubmit={event=>{event.preventDefault();setBusy(true);setError('');void onboardingRpc('tenant_claim_stay_v1',{p_token:code.trim()}).then(async()=>{await refreshProfile();await refreshOnboarding();navigate('/tenant/my-pg');}).catch(reason=>setError(onboardingError(reason))).finally(()=>setBusy(false));}}><h1>Claim Your Existing Stay</h1><p>Enter the private invitation from your PG owner. Your signed-in account must have verified ownership of the email supplied during onboarding.</p><label>Invitation Code<input required value={code} onChange={e=>setCode(e.target.value)} autoComplete="off"/></label>{error&&<p className="on-error" role="alert">{error}</p>}<button className="on-primary" disabled={busy}>{busy?'Checking invitation...':'Claim Stay'}</button></form>;
}
type MyPgTab = 'stay' | 'checkout' | 'review';

function isTerms(value: unknown): value is Terms {
 if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
 const terms = value as Record<string, unknown>;
 return typeof terms.bedLabel === 'string'
  && typeof terms.roomNumber === 'string'
  && typeof terms.floorName === 'string'
  && typeof terms.sharingName === 'string'
  && typeof terms.joiningDate === 'string'
  && (terms.stayType === 'MONTHLY' || terms.stayType === 'DAILY')
  && typeof terms.baseRent === 'string'
  && typeof terms.agreedRent === 'string'
  && typeof terms.totalRent === 'string';
}

function stayText(value: unknown): string | null {
 if (typeof value === 'string' && value.trim()) return value.trim();
 if (typeof value === 'number' && Number.isFinite(value)) return String(value);
 return null;
}
function stayAmount(value: unknown): number | null {
 const amount=typeof value==='number'?value:typeof value==='string'&&value.trim()?Number(value):NaN;
 return Number.isFinite(amount)?amount:null;
}

function stayDate(value: unknown): string {
 const raw = stayText(value);
 if (!raw) return 'Not available';
 const normalized = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00+05:30` : raw;
 const date = new Date(normalized);
 return Number.isNaN(date.getTime())
  ? 'Not available'
  : date.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
}

function stayLabel(value: unknown): string | null {
 const raw = stayText(value);
 if (!raw) return null;
 return raw.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function isInternalIdentifier(value: string): boolean {
 return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function TenantMyPgLivePage(){
 const location=useLocation();
 const today=indianDate();
 const [record,setRecord]=useState<OnboardingRow|null>(null);
 const [stay,setStay]=useState<Record<string,unknown>|null>(null);
 const [property,setProperty]=useState<PublicPropertyRecord|null>(null);
 const [propertyLoading,setPropertyLoading]=useState(false);
 const [propertyError,setPropertyError]=useState('');
 const [failedPropertyPhotoId,setFailedPropertyPhotoId]=useState('');
 const [propertyRetry,setPropertyRetry]=useState(0);
 const [requests,setRequests]=useState<Record<string,unknown>[]>([]);
 const [submitted,setSubmitted]=useState<Record<string,unknown>|null>(null);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [recordError,setRecordError]=useState('');
 const [retry,setRetry]=useState(0);
 const [activeTab,setActiveTab]=useState<MyPgTab>('stay');
 const [enteredAt]=useState(()=>performance.now());
 const [requestedDate,setRequestedDate]=useState(today);
 const [reason,setReason]=useState('');
 const [notes,setNotes]=useState('');
 const [disputeReason,setDisputeReason]=useState('');
 const [busy,setBusy]=useState(false);
 const [actionError,setActionError]=useState('');
 const createKeyRef=useRef<{payload:string;key:string}|null>(null);
 const disputeKeyRef=useRef<{requestId:string;reason:string;key:string}|null>(null);
 const activeStayId=typeof stay?.id==='string'?stay.id:'';
 const propertyId=typeof stay?.property_id==='string'?stay.property_id:'';
 const matchingRequests=requests.filter((item)=>item.stay_id===activeStayId);
 const latestRequest=activeStayId
  ?matchingRequests[0]||(submitted?.stay_id===activeStayId?submitted:null)
  :requests[0]||submitted;
 const latestStatus=typeof latestRequest?.status==='string'?latestRequest.status as CheckoutStatus:null;
 const stayProperty=stayText(stay?.property_name)||'Current PG';
 const stayTerms=(isTerms(stay?.terms)?stay.terms:null)||record?.terms;
 const stayType=stay?.stay_type==='DAILY'||stay?.stay_type==='MONTHLY'?stay.stay_type:stayTerms?.stayType||null;
 const stayDays=stayText(stayTerms?.days)||stayText(stay?.days);
 const approvedCheckoutDate=stayDate(latestRequest?.actual_checkout_date);
 const propertyPhoto=property?.photos.slice().sort((first,second)=>Number(second.isCover)-Number(first.isCover)||first.sortOrder-second.sortOrder)[0];
 const locationText=[stayText(stay?.locality),stayText(stay?.city)].filter(Boolean).join(', ')
  ||stayText(stay?.complete_address);
 const bedCode=stayText(stay?.bed_code);
 const bedLabel=stayTerms?.bedLabel|| (bedCode&&!isInternalIdentifier(bedCode)?bedCode:null);
 const refresh=()=>{setRetry(value=>value+1);setPropertyRetry(value=>value+1);};

 useEffect(()=>{
  let active=true;
  const load=()=>{setLoading(true);setError('');void Promise.all([
   getCurrentStay(),
   listTenantCheckoutRequests(0,50),
  ]).then(([activeStay,checkoutList])=>{
   if(!active)return;
   setStay(activeStay);
   setRecord(null);
   setRecordError('');
   setRequests(checkoutList.items);
   setSubmitted(null);
   void onboardingRpc<Page<OnboardingRow>>('tenant_onboarding_list_v1',{p_mode:'STAYS',p_filters:{status:'ACTIVE'},p_limit:1,p_offset:0})
    .then(onboarding=>{if(active)setRecord(onboarding.items[0]||null);})
    .catch(reason=>{if(active)setRecordError(onboardingError(reason));});
  }).catch(reason=>{if(active)setError(onboardingError(reason));}).finally(()=>{if(active)setLoading(false);});};
  const onFocus=()=>{if(document.visibilityState==='visible'){load();setPropertyRetry(value=>value+1);}};
  load();
  window.addEventListener('focus',onFocus);
  window.addEventListener('tenant-allocation-updated',onFocus);
  document.addEventListener('visibilitychange',onFocus);
  return()=>{active=false;window.removeEventListener('focus',onFocus);window.removeEventListener('tenant-allocation-updated',onFocus);document.removeEventListener('visibilitychange',onFocus);};
 },[retry,location.key]);

 useEffect(()=>{
  let active=true;
  if(!propertyId){setProperty(null);setFailedPropertyPhotoId('');setPropertyLoading(false);setPropertyError('');return;}
  setProperty(null);
  setFailedPropertyPhotoId('');
  setPropertyLoading(true);setPropertyError('');
  void getPublicProperty(propertyId)
   .then((result)=>{if(active){setProperty(result);setFailedPropertyPhotoId('');}})
   .catch((reason:unknown)=>{if(active)setPropertyError(reason instanceof Error?reason.message:'Property details could not be loaded.');})
   .finally(()=>{if(active)setPropertyLoading(false);});
  return()=>{active=false;};
 },[propertyId,propertyRetry]);

 const submit=async()=>{
  if(!activeStayId)return;
  setBusy(true);setActionError('');
  try{
   const payload=JSON.stringify([activeStayId,requestedDate,reason.trim(),notes.trim()]);
   if(createKeyRef.current?.payload!==payload)createKeyRef.current={payload,key:crypto.randomUUID()};
   const result=await createCheckoutRequest({stayId:activeStayId,requestedCheckoutDate:requestedDate,checkoutReason:reason.trim(),additionalNotes:notes.trim()||undefined,idempotencyKey:createKeyRef.current.key});
   createKeyRef.current=null;
   const created={id:result.requestId,stay_id:activeStayId,status:result.status,requested_checkout_date:requestedDate,checkout_reason:reason.trim(),additional_notes:notes.trim()||null,rejection_reason:null,tenant_dispute_reason:result.tenantDisputeReason};
   setSubmitted(created);
   setRequests(current=>[created,...current.filter(item=>item.id!==created.id)]);
   setReason('');setNotes('');
   setRetry(value=>value+1);
   try{await refreshCheckoutData();}catch(refreshFailure){setActionError(`Checkout request submitted, but related data could not be refreshed: ${onboardingError(refreshFailure)}`);}
  }catch(failure){setActionError(onboardingError(failure));}
  finally{setBusy(false);}
 };
 const dispute=async(requestId:string)=>{
  const cleanReason=disputeReason.trim();
  if(cleanReason.length<3)return;
  setBusy(true);setActionError('');
  try{
   if(disputeKeyRef.current?.requestId!==requestId||disputeKeyRef.current.reason!==cleanReason){
    disputeKeyRef.current={requestId,reason:cleanReason,key:crypto.randomUUID()};
   }
   await submitCheckoutDispute(requestId,cleanReason,disputeKeyRef.current.key);
   const updated={id:requestId,status:'DISPUTED',tenant_dispute_reason:cleanReason};
   setRequests(current=>current.map(item=>item.id===requestId?{...item,...updated}:item));
   setSubmitted(current=>current?.id===requestId?{...current,...updated}:current);
   setDisputeReason('');
   disputeKeyRef.current=null;
   setRetry(value=>value+1);
   try{await refreshCheckoutData();}catch(refreshFailure){setActionError(`Dispute submitted, but related data could not be refreshed: ${onboardingError(refreshFailure)}`);}
  }catch(failure){setActionError(onboardingError(failure));}
  finally{setBusy(false);}
 };
 const cancel=async(requestId:string)=>{
  setBusy(true);setActionError('');
  try{
   await cancelCheckoutRequest(requestId);
   setRequests(current=>current.map(item=>item.id===requestId?{...item,status:'CANCELLED'}:item));
   setSubmitted(current=>current?.id===requestId?{...current,status:'CANCELLED'}:current);
   setRetry(value=>value+1);
   try{await refreshCheckoutData();}catch(refreshFailure){setActionError(`Checkout request cancelled, but related data could not be refreshed: ${onboardingError(refreshFailure)}`);}
  }
  catch(failure){setActionError(onboardingError(failure));}
  finally{setBusy(false);}
 };

 const tabs:[MyPgTab,string,typeof BedDouble][]=[
  ['stay','My Stay',BedDouble],
  ['checkout','Checkout',LogOut],
  ['review','My Review',Star],
 ];

 return <HomeEntranceContext.Provider value={enteredAt}>
  <div className="tenant-home-page tenant-my-pg-page">
   <header className="tenant-home-header tenant-my-pg-header"><TenantHomeHeaderTop/></header>
   <div className="tenant-home-content tenant-my-pg-content on-page">
    {loading
     ?<div className="on-skeleton" role="status">Loading your live stay and checkout status...</div>
     :error
      ?<div className="on-error" role="alert">{error}<button type="button" onClick={refresh}>Retry</button></div>
      :<>
       <HomeSection className="tenant-home-section tenant-my-pg-overview-section" delay={250} aria-label="Your PG">
        {stay
         ?<article className="tenant-home-property-card tenant-my-pg-overview">
           <div className="tenant-home-property-image tenant-my-pg-overview-image">
            {propertyLoading
             ?<span className="tenant-home-image-placeholder" role="status" aria-label="Loading PG photo"/>
             :propertyPhoto&&failedPropertyPhotoId!==propertyPhoto.id
              ?<img src={propertyPhoto.mediaUrl} alt={`${stayProperty} photo`} onError={()=>setFailedPropertyPhotoId(propertyPhoto.id)} />
              :<span className="tenant-home-image-placeholder"><Building2 size={26} aria-hidden="true"/><span>PG photo unavailable</span></span>}
           </div>
           <div className="tenant-home-property-details tenant-my-pg-overview-copy">
            <p className="tenant-my-pg-eyebrow">YOUR CURRENT PG</p>
            <h1><HomeText>{stayProperty}</HomeText></h1>
            <p className="tenant-my-pg-overview-meta">
             {stayLabel(property?.propertyCategory||stay.property_category)||'PG'}
             {locationText?<><span aria-hidden="true"> · </span><MapPin size={14} aria-hidden="true"/>{locationText}</>:null}
            </p>
            <span className="tenant-my-pg-active-status">Active stay</span>
           </div>
          </article>
         :<section className="tenant-panel tenant-my-pg-no-stay">
           <Building2 size={25} aria-hidden="true"/>
           <div><h1>No active PG stay</h1><p>Explore PGs or link an existing stay to see its details here.</p></div>
          </section>}
        {propertyError&&stay
         ?<p className="on-error" role="alert">PG details could not be refreshed. {propertyError}<button type="button" onClick={()=>setPropertyRetry(value=>value+1)}>Retry</button></p>
         :null}
       </HomeSection>

       <HomeSection className="tenant-home-section tenant-my-pg-tabs-section" delay={400}>
        <div className="tenant-my-pg-tabs" role="tablist" aria-label="My PG sections">
         {tabs.map(([tab,label,Icon],index)=><button
          key={tab}
          id={`tenant-my-pg-tab-${tab}`}
          type="button"
          role="tab"
          aria-selected={activeTab===tab}
          aria-controls={`tenant-my-pg-panel-${tab}`}
          tabIndex={activeTab===tab?0:-1}
          className={activeTab===tab?'is-active':''}
          style={{'--my-pg-tab-delay':`${index*70}ms`} as React.CSSProperties}
          onClick={()=>setActiveTab(tab)}
          onKeyDown={(event)=>{
           const currentIndex=tabs.findIndex(([value])=>value===tab);
           const nextIndex=event.key==='ArrowRight'?(currentIndex+1)%tabs.length:event.key==='ArrowLeft'?(currentIndex-1+tabs.length)%tabs.length:event.key==='Home'?0:event.key==='End'?tabs.length-1:-1;
           if(nextIndex<0)return;
           event.preventDefault();
           const nextTab=tabs[nextIndex][0];
           setActiveTab(nextTab);
           document.getElementById(`tenant-my-pg-tab-${nextTab}`)?.focus();
          }}
         ><Icon size={18} aria-hidden="true"/><span>{label}</span></button>)}
        </div>
       </HomeSection>

       <section
        id="tenant-my-pg-panel-stay"
        className="tenant-my-pg-tab-panel"
        role="tabpanel"
        aria-labelledby="tenant-my-pg-tab-stay"
        hidden={activeTab!=='stay'}
        tabIndex={0}
       >
        {stay
         ?<HomeSection className="tenant-my-pg-panel-content tenant-home-section" delay={550}>
           <div className="sd-my-pg-strip"><section className="tenant-panel tenant-my-pg-stay-card">
            <div className="tenant-home-section-heading"><h2>Stay & rent agreement</h2><span className="tenant-my-pg-active-status">Active</span></div>
            <div className="tenant-my-pg-stay-location">
             <BedDouble size={18} aria-hidden="true"/>
             <span>{stayText(stay.floor_name)||stayTerms?.floorName||'Floor not available'} · Room {stayText(stay.room_number)||stayTerms?.roomNumber||'Not available'} · Bed {bedLabel||'Not available'}</span>
            </div>
            <dl className="tenant-my-pg-agreement-grid">
             <div><dt>Sharing</dt><dd>{stayTerms?.sharingName||'Not available'}</dd></div>
             <div><dt>Stay type</dt><dd>{stayType==='DAILY'?'Daily':stayType==='MONTHLY'?'Monthly':'Not available'}</dd></div>
             <div><dt>Joining date</dt><dd>{stayDate(stayTerms?.joiningDate||stay.joining_date)}</dd></div>
             {stayDays?<div><dt>Agreed duration</dt><dd>{stayDays} days</dd></div>:null}
             <div className="tenant-my-pg-current-rent"><dt>Current rent</dt><dd><CurrentRentDisplay baseRent={stayAmount(stay.base_rent)} agreedRent={stayAmount(stay.agreed_rent)} stayType={stayType}/></dd></div>
             {stayType==='DAILY'&&stayTerms?.totalRent
              ?<div><dt>Total agreed stay rent</dt><dd>{inr(stayTerms.totalRent)}</dd></div>
              :null}
             <div><dt>Security deposit amount</dt><dd>{inr(stayText(stayTerms?.deposit)||stayText(stay.security_deposit))}</dd><small>Payment status is not recorded here.</small></div>
             {(stayTerms?.plannedCheckout||stay.planned_checkout)
              ?<div><dt>Planned checkout</dt><dd>{stayDate(stayTerms?.plannedCheckout||stay.planned_checkout)}</dd></div>
              :null}
            </dl>
            <p className="tenant-my-pg-data-note">This card shows agreement amounts. Swipe to Security Deposit for recorded collections and refunds.</p>
            {recordError
             ?<p className="on-error" role="alert">Stay documents and agreement details could not be refreshed. {recordError}<button type="button" onClick={refresh}>Retry</button></p>
             :null}
            {record
             ?<div className="on-actions"><Link to={`/tenant/requests/${record.id}`} className="on-primary">Stay Details & Documents</Link></div>
             :null}
           </section><TenantSecurityDepositCard stayId={String(stay.id)}/></div>
          </HomeSection>
         :<HomeSection className="tenant-my-pg-panel-content tenant-home-section" delay={550}>
           <section className="tenant-panel"><h2>Stay details</h2><p>There is no active PG stay linked to your account. Your previous stay, rent invoices, payments and receipts remain in your records.</p>
            {latestStatus==='APPROVED'
             ?<p className="on-notice">Your checkout was approved on {approvedCheckoutDate!=='Not available'?approvedCheckoutDate:'the date confirmed by the owner'}.</p>
             :null}
            <div className="on-actions"><Link to="/tenant/explore" className="on-primary">Explore PGs</Link><Link to="/tenant/claim-stay">Claim an Existing Stay</Link><Link to="/tenant/stay-history">View Stay History</Link></div>
           </section>
           <OnboardingList owner={false} mode="REQUESTS"/>
          </HomeSection>}
       </section>

       <section
        id="tenant-my-pg-panel-checkout"
        className="tenant-my-pg-tab-panel"
        role="tabpanel"
        aria-labelledby="tenant-my-pg-tab-checkout"
        hidden={activeTab!=='checkout'}
        tabIndex={0}
       >
        <HomeSection className="tenant-my-pg-panel-content tenant-home-section" delay={650}>
         {stay&&<TenantSecurityDepositCard stayId={String(stay.id)} settlement/>}
         <Link to="/tenant/stay-history">Previous Security Deposits &amp; Stay History</Link>
         {stay
          ?<section className="tenant-panel tenant-my-pg-checkout-card">
            <div className="tenant-home-section-heading"><div><h2>Checkout</h2><p>Submit and track your request to leave {stayProperty}.</p></div><LogOut size={20} aria-hidden="true"/></div>
            {actionError&&<p className="on-error" role="alert">{actionError}</p>}
            {latestRequest&&<div className="tenant-my-pg-checkout-status">
             <p className={`on-status on-status-${String(latestStatus||'').toLowerCase()}`}>{stayLabel(latestStatus)||'Status unavailable'}</p>
             <p>Requested checkout date: {stayDate(latestRequest.requested_checkout_date)}</p>
             <p>Reason: {stayText(latestRequest.checkout_reason)||'Not provided'}</p>
             {typeof latestRequest.rejection_reason==='string'&&<p className="on-error">Owner rejection reason: {latestRequest.rejection_reason}</p>}
             {typeof latestRequest.admin_resolution_reason==='string'&&<p className="on-notice">Administrator decision: {latestRequest.admin_resolution_reason}</p>}
             {latestStatus==='DISPUTED'&&<p className="on-notice">Your checkout request is awaiting Super Admin review. {stayText(latestRequest.tenant_dispute_reason)||''}</p>}
             {latestStatus==='PENDING'&&<button type="button" disabled={busy} onClick={()=>void cancel(String(latestRequest.id))}>Cancel pending request</button>}
            </div>}
            {latestRequest&&['PENDING','REJECTED'].includes(String(latestStatus))&&typeof latestRequest.id==='string'
             ?<div className="on-fields tenant-my-pg-checkout-form">
               <label>Reason for escalating this checkout request<textarea maxLength={2000} value={disputeReason} onChange={event=>setDisputeReason(event.target.value)}/></label>
               <button type="button" disabled={busy||disputeReason.trim().length<3} onClick={()=>void dispute(String(latestRequest.id))}>{busy?'Submitting...':'Escalate to Super Admin'}</button>
              </div>
             :null}
            {(!latestRequest||latestStatus==='REJECTED'||latestStatus==='CANCELLED')
             ?<div className="on-fields tenant-my-pg-checkout-form">
               <label>Requested checkout date<input type="date" min={today} value={requestedDate} onChange={event=>setRequestedDate(event.target.value)}/></label>
               <label>Reason for leaving<input required maxLength={120} value={reason} onChange={event=>setReason(event.target.value)}/></label>
               <label>Additional notes (optional)<textarea maxLength={2000} value={notes} onChange={event=>setNotes(event.target.value)}/></label>
               <button className="on-primary" type="button" disabled={busy||reason.trim().length<2||!requestedDate} onClick={()=>void submit()}>{busy?'Submitting...':'Submit checkout request'}</button>
              </div>
             :null}
           </section>
          :<section className="tenant-panel"><h2>Checkout request</h2><p>A checkout request is available when you have an active stay.</p></section>}
        </HomeSection>
       </section>

       <section
        id="tenant-my-pg-panel-review"
        className="tenant-my-pg-tab-panel"
        role="tabpanel"
        aria-labelledby="tenant-my-pg-tab-review"
        hidden={activeTab!=='review'}
        tabIndex={0}
       >
        <HomeSection className="tenant-my-pg-panel-content tenant-home-section" delay={750}>
         {stay&&propertyId
          ?<TenantMyPgReviewSection propertyId={propertyId} propertyName={stayProperty} sharingType={stayTerms?.sharingName} detailed/>
          :<section className="tenant-panel"><h2>My Review</h2><p>Your review and eligibility will appear here after an active PG stay is linked to your account.</p></section>}
        </HomeSection>
       </section>

       <div className="tenant-my-pg-refresh">
        <button type="button" onClick={refresh}>Refresh stay and checkout status</button>
       </div>
      </>}
   </div>
  </div>
 </HomeEntranceContext.Provider>;
}

function TenantMyPgReviewSection({propertyId,propertyName,sharingType,detailed,verifiedStay}:{propertyId:string;propertyName:string;sharingType?:string;detailed?:boolean;verifiedStay?:boolean}){
 const reviewData=useTenantReviewData();
 const eligibility=reviewData.eligibility.find(item=>item.propertyId===propertyId)||null;
 return <TenantReviewEntryCard
  propertyId={propertyId}
  propertyName={propertyName}
  sharingType={sharingType}
  eligibility={eligibility}
  review={reviewData.reviews.find(item=>item.propertyId===propertyId)||null}
  loading={reviewData.loading}
  error={reviewData.error}
  detailed={detailed}
  verifiedStay={verifiedStay??eligibility?.verifiedStay??false}
  onRetry={reviewData.refresh}
  onDeleted={reviewData.refresh}
 />;
}
