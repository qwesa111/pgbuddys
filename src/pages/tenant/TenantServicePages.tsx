import { resolveServiceNotification } from '../../features/parcels-visitors/api';
import { TenantStatusLabel as StatusText } from '../../components/tenant/TenantStates';
import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { UserRound, ChevronRight, LogOut, Pencil, Languages, Utensils, WashingMachine, Bus, ShoppingBag, Cross, Wrench, Trophy, Bell, Headphones, Ticket, MessageCircleQuestion, Phone, MessageCircle, ClipboardList, Bookmark, CreditCard, Settings, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { usePGFinder } from '../../context/PGFinderContext';
import { TenantAvatar } from '../../features/rent/TenantAvatar';
import { onboardingError, onboardingRead, type OnboardingDetail, type OnboardingRow, type Page as OnboardingPage } from '../../features/onboarding/onboardingApi';
import { tenantDashboardApi, type Stay } from '../../features/tenant-dashboard/tenantDashboardApi';
import { LocationPrivacyControls } from '../../features/location/LocationPrivacyControls';
import { SafeImage, ThemeSwitch } from '../../components/ui/Primitives';
import { TenantServiceIcon } from '../../data/tenantServices';
import { useTenantLanguage, TenantLanguage } from '../../utils/tenantI18n';
import { formatINR } from '../../utils/formatters';
import { DEMO_TENANT_REFERRALS } from '../../data/referralData';
import { HomeEntranceContext, HomeSection, HomeText } from './tenantHomeMotion';
import { TenantHomeHeaderTop } from './TenantHomeHeaderTop';
import './tenantHome.css';
import './tenantProfile.css';
export function TenantEmptyState({title,children}:{title:string;children:React.ReactNode}){return <div className="tenant-panel tenant-empty"><h2>{title}</h2><p>{children}</p><Link to="/tenant/explore" className="tenant-primary">Explore PGs</Link></div>}
function ActionRow({id,label,to}:{id:string;label:string;to:string}){return <Link to={to} className="tenant-row tenant-account-row"><TenantServiceIcon id={id}/><div><strong>{label}</strong></div><ChevronRight size={20}/></Link>}
interface ProfileRequestState { data: OnboardingPage<OnboardingRow> | null; loading: boolean; error: string }
interface ProfileStayState { data: Stay | null; loading: boolean; error: string }
interface ProfilePhotoState { mediaId: string | null; loading: boolean; error: string }
function ProfileNavRow({ icon: Icon, label, to, detail, delay = 0 }: { icon: typeof UserRound; label: string; to: string; detail?: React.ReactNode; delay?: number }) {
  return <Link to={to} className="tenant-profile-row" style={{ '--profile-row-delay': `${delay}ms` } as React.CSSProperties}>
    <span className="tenant-profile-row-icon"><Icon size={20} aria-hidden="true" /></span>
    <span className="tenant-profile-row-copy"><strong>{label}</strong>{detail ? <span>{detail}</span> : null}</span>
    <ChevronRight size={19} aria-hidden="true" className="tenant-profile-chevron" />
  </Link>;
}
export function TenantAccountPage(){
  const {logout}=usePGFinder();
  const {user,profile,role,profileLoading,profileLoadError,refreshProfile,signOutWithResult}=useAuth();
  const [logoutError,setLogoutError]=useState('');
  const [loggingOut,setLoggingOut]=useState(false);
  const {language}=useTenantLanguage();
  const navigate=useNavigate();
  const [enteredAt]=useState(()=>performance.now());
  const [refreshRevision,setRefreshRevision]=useState(0);
  const [requests,setRequests]=useState<ProfileRequestState>({data:null,loading:false,error:''});
  const [stay,setStay]=useState<ProfileStayState>({data:null,loading:false,error:''});
  const [photo,setPhoto]=useState<ProfilePhotoState>({mediaId:null,loading:false,error:''});
  const [failedAvatar,setFailedAvatar]=useState('');
  const languageLabels:Record<TenantLanguage,string>={en:'English',te:'తెలుగు',hi:'हिन्दी'};
  const displayName=profile?.full_name?.trim()||(typeof user?.user_metadata?.full_name==='string'?user.user_metadata.full_name.trim():'')||'Tenant';
  const avatarUrl=profile?.avatar_url?.startsWith('https://')?profile.avatar_url:'';
  const profilePhotoId=profile?.avatar_media_id||photo.mediaId;
  const latestRequest=requests.data?.items.slice().sort((first,second)=>second.createdAt.localeCompare(first.createdAt))[0]||null;

  useEffect(()=>{
    void refreshProfile();
    const refreshWhenVisible=()=>{if(document.visibilityState==='visible'){setRefreshRevision(value=>value+1);void refreshProfile();}};
    window.addEventListener('focus',refreshWhenVisible);
    document.addEventListener('visibilitychange',refreshWhenVisible);
    window.addEventListener('tenant-allocation-updated',refreshWhenVisible);
    return()=>{
      window.removeEventListener('focus',refreshWhenVisible);
      document.removeEventListener('visibilitychange',refreshWhenVisible);
      window.removeEventListener('tenant-allocation-updated',refreshWhenVisible);
    };
  },[refreshProfile]);

  useEffect(()=>{
    if(!user?.id)return;
    let active=true;
    setRequests(current=>({...current,loading:true,error:''}));
    void onboardingRead<OnboardingPage<OnboardingRow>>('tenant_onboarding_list_v1',{p_mode:'REQUESTS',p_filters:{status:''},p_offset:0,p_limit:20})
      .then(data=>{if(active)setRequests({data,loading:false,error:''});})
      .catch(error=>{if(active)setRequests({data:null,loading:false,error:onboardingError(error)});});
    return()=>{active=false;};
  },[user?.id,refreshRevision]);

  useEffect(()=>{
    if(!user?.id)return;
    let active=true;
    setStay(current=>({...current,loading:true,error:''}));
    void tenantDashboardApi.current()
      .then(data=>{if(active)setStay({data,loading:false,error:''});})
      .catch(error=>{if(active)setStay({data:null,loading:false,error:error instanceof Error?error.message:'Current stay could not be loaded.'});});
    return()=>{active=false;};
  },[user?.id,refreshRevision]);

  const onboardingId=stay.data?.onboarding_id||latestRequest?.id||null;
  useEffect(()=>{
    if(!user?.id||!onboardingId){
      setPhoto({mediaId:null,loading:false,error:''});
      return;
    }
    let active=true;
    setPhoto({mediaId:null,loading:true,error:''});
    void onboardingRead<OnboardingDetail>('tenant_onboarding_detail_v1',{p_id:onboardingId})
      .then(detail=>{
        if(active)setPhoto({mediaId:detail.status==='APPROVED'?detail.media.find(item=>item.category==='PHOTO'&&item.status==='VERIFIED')?.id||null:null,loading:false,error:''});
      })
      .catch(error=>{
        if(active)setPhoto({mediaId:null,loading:false,error:error instanceof Error?error.message:'Profile photo could not be loaded.'});
      });
    return()=>{active=false;};
  },[user?.id,onboardingId,refreshRevision]);

  const counts=requests.data?.counts;
  const requestSummary=requests.loading
    ? 'Loading request status…'
    : requests.error
      ? 'Request status unavailable'
      : counts
        ? `Pending ${counts.pending} · Approved ${counts.approved} · Rejected ${counts.rejected}`
        : requests.data?.total
          ? `${requests.data.total} request${requests.data.total===1?'':'s'}`
          : 'No requests yet';
  const location=[profile?.city,profile?.mobile_number].filter(Boolean).join(' · ');
  const readableRole=role?`${role.charAt(0)}${role.slice(1).toLowerCase()}`:'Tenant';

  return <HomeEntranceContext.Provider value={enteredAt}>
    <div className="tenant-home-page tenant-profile-page">
      <header className="tenant-home-header tenant-profile-header"><TenantHomeHeaderTop/></header>
      <div className="tenant-home-content tenant-profile-content">
        <HomeSection delay={0} className="tenant-home-section tenant-profile-overview" aria-label="Profile overview">
          <div className="tenant-profile-overview-heading"><h1><HomeText>My Profile</HomeText></h1><Link to="/tenant/edit-profile" aria-label="Edit profile"><Pencil size={19}/></Link></div>
          <div className="tenant-profile-person">
            {profileLoading
              ? <span className="tenant-profile-avatar-skeleton" aria-label="Loading profile photo"/>
              : profilePhotoId
                ? <TenantAvatar mediaId={profilePhotoId} name={displayName} size={76}/>
                : avatarUrl&&failedAvatar!==avatarUrl
                  ? <span className="tenant-profile-avatar"><img src={avatarUrl} alt="" onError={()=>setFailedAvatar(avatarUrl)}/></span>
                  : <TenantAvatar mediaId={null} name={displayName} size={76}/>}
            <div className="tenant-profile-person-copy">
              {profileLoading?<span className="tenant-profile-skeleton tenant-profile-name-skeleton"/>:<strong>{displayName}</strong>}
              {profileLoading?<span className="tenant-profile-skeleton tenant-profile-meta-skeleton"/>:<span>{[readableRole,location].filter(Boolean).join(' · ')}</span>}
            </div>
          </div>
          {profileLoadError?<p className="tenant-profile-error" role="alert">{profileLoadError}<button type="button" onClick={()=>void refreshProfile()}>Retry</button></p>:null}
          {!profileLoading&&photo.error&&!profilePhotoId&&!avatarUrl?<p className="tenant-profile-muted" role="status">Profile photo unavailable; showing your initials.</p>:null}
          {photo.loading?<span className="tenant-profile-photo-status" role="status">Loading your photo…</span>:null}
          {stay.error&&!profileLoadError?<span className="tenant-profile-muted" role="status">Stay details are temporarily unavailable.</span>:null}
        </HomeSection>

        <HomeSection delay={70} className="tenant-home-section tenant-profile-group" aria-label="Your PG Buddy">
          <h2>Your PG Buddy</h2>
          <div className="tenant-profile-rows">
            <ProfileNavRow icon={UserRound} label="Edit Profile" to="/tenant/edit-profile" delay={0}/>
            <ProfileNavRow icon={ClipboardList} label="My Requests" to="/tenant/requests" detail={requestSummary} delay={45}/>
            <ProfileNavRow icon={Bookmark} label="Saved PGs" to="/tenant/explore?saved=1" delay={90}/>
            <ProfileNavRow icon={Trophy} label="My Rewards" to="/tenant/rewards" delay={135}/>
          </div>
          {requests.error?<p className="tenant-profile-inline-error" role="alert">{requests.error}<button type="button" onClick={()=>{setRequests(current=>({...current,loading:true,error:''}));setRefreshRevision(value=>value+1);}}>Retry</button></p>:null}
        </HomeSection>

        <HomeSection delay={120} className="tenant-home-section tenant-profile-group" aria-label="Preferences and stay">
          <h2>Preferences &amp; Stay</h2>
          <div className="tenant-profile-rows">
            <ProfileNavRow icon={Languages} label="App Language" to="/tenant/language" detail={languageLabels[language]} delay={0}/>
            <ProfileNavRow icon={CreditCard} label="Payment History" to="/tenant/my-pg?tab=history" delay={45}/>
            <ProfileNavRow icon={Settings} label="Settings" to="/tenant/settings" delay={90}/>
            <ProfileNavRow icon={ShieldCheck} label="Stay History & Privacy" to="/tenant/account-preferences" delay={135}/>
          </div>
        </HomeSection>

        <HomeSection delay={170} className="tenant-home-section tenant-profile-group" aria-label="Support">
          <h2>Support</h2>
          <div className="tenant-profile-rows">
            <ProfileNavRow icon={Headphones} label="Help & Support" to="/tenant/support" delay={0}/>
          </div>
        </HomeSection>

        {user && role==='TENANT' && <button type="button" className="tenant-profile-logout" disabled={loggingOut} onClick={()=>navigate('/select-profile')}><UserRound size={19}/><span>Switch Account</span></button>}
        {logoutError && <p role="alert">{logoutError}</p>}
        <button type="button" className="tenant-profile-logout" disabled={loggingOut} onClick={async()=>{
          setLoggingOut(true);setLogoutError('');
          try {
            if(user){const result=await signOutWithResult();if(!result.localSessionRemoved){setLogoutError(result.message||'Could not confirm sign out. Please retry.');return;}navigate('/auth',{replace:true,state:{normalLogin:true,logoutNotice:result.message}});}
            else {await logout();navigate('/auth');}
          }catch{setLogoutError('Could not sign out. Please retry.');}finally{setLoggingOut(false);}
        }}><LogOut size={19}/><span>{loggingOut?'Signing out…':'Logout'}</span></button>
      </div>
    </div>
  </HomeEntranceContext.Provider>;
}
export function TenantSettingsPage(){return <div className="tenant-stack"><h2 className="text-lg font-semibold">App Preferences</h2><div className="tenant-panel"><ActionRow id="language" label="App Language" to="/tenant/language"/><ActionRow id="notices" label="Notifications" to="/tenant/notifications"/><div className="tenant-row tenant-account-row"><TenantServiceIcon id="settings"/><div><strong>Appearance</strong></div><ThemeSwitch/></div><ActionRow id="more" label="Customize Quick Links" to="/tenant/home?customize=1"/><ActionRow id="privacy" label="Privacy & Security" to="/tenant/account-preferences"/><ActionRow id="help-support" label="Help & Support" to="/tenant/support"/><details className="py-4"><summary>Terms & Policies</summary><p className="tenant-muted mt-3">Review your PG’s rules and stay agreement before confirming a joining request. Platform policy documents have not been configured in this demo.</p></details><details className="py-4"><summary>About PG Finder</summary><p className="tenant-muted mt-3">Find accommodation and manage your stay. Checkout requests and decisions are managed from your live account.</p></details></div><LocationPrivacyControls/></div>}
export function TenantLanguagePage(){const {language,setLanguage}=useTenantLanguage();const [selected,setSelected]=useState<TenantLanguage>(language);const navigate=useNavigate();return <div className="tenant-stack"><Languages size={72} color="#7C3AED" className="mx-auto my-5"/><div className="tenant-panel">{[['en','English'],['te','తెలుగు (Telugu)'],['hi','हिन्दी (Hindi)']].map(([value,label])=><label key={value} className="tenant-row tenant-account-row"><input type="radio" name="language" checked={selected===value} onChange={()=>setSelected(value as TenantLanguage)}/><strong>{label}</strong></label>)}</div><button className="tenant-primary" onClick={()=>{setLanguage(selected);navigate('/tenant/home');}}>Continue</button></div>}
export function TenantEditProfilePage(){const {currentUser,updateCurrentUserProfile}=usePGFinder();const [name,setName]=useState(currentUser?.name||'');const [city,setCity]=useState(currentUser?.city||'');const [saved,setSaved]=useState(false);const [error,setError]=useState('');return <form className="tenant-stack" onSubmit={async e=>{e.preventDefault();if(name.trim().length<2||name.trim().length>100){setError('Full name must contain between 2 and 100 characters.');return;}if(city.trim()&&city.trim().length>100){setError('City must be 100 characters or fewer.');return;}try{await updateCurrentUserProfile({name:name.trim(),city:city.trim()});setError('');setSaved(true);}catch(updateError){setError(updateError instanceof Error?updateError.message:'Profile could not be updated.');}}}><span className="tenant-avatar mx-auto" style={{width:88,height:88}}><UserRound size={44}/></span><div className="tenant-panel tenant-stack"><label className="tenant-field">Full Name<input required maxLength={100} value={name} onChange={e=>{setName(e.target.value);setSaved(false);setError('');}}/></label><label className="tenant-field">Mobile Number<input readOnly value={currentUser?.mobile||''}/></label><label className="tenant-field">Email<input type="email" readOnly value={currentUser?.email||''}/></label><p className="tenant-muted">Contact support to change verified contact details.</p><label className="tenant-field">City (optional)<input value={city} maxLength={100} onChange={e=>{setCity(e.target.value);setSaved(false);setError('');}}/></label>{error&&<p className="text-xs text-[#DC2626]">{error}</p>}</div><button className="tenant-primary">Save Changes</button>{saved&&<p role="status">Profile updated.</p>}</form>}
export function TenantNotificationsPage() {
  const navigate = useNavigate();
  const [serviceLinkError, setServiceLinkError] = useState('');
  const context = usePGFinder();
  const records = context.notifications.filter((item) => item.targetRole === 'TENANT' || item.targetRole === 'ALL');
  return (
    <div className="tenant-stack">
      {serviceLinkError && <p role="alert" className="tenant-panel">{serviceLinkError}</p>}
      {context.notificationsLoading && <p role="status" className="tenant-panel">Loading notifications...</p>}
      {context.notificationsError && (
        <p role="alert" className="tenant-panel text-red-700">
          {context.notificationsError}
          <button className="ml-2 underline" onClick={context.refreshNotifications}>Retry</button>
        </p>
      )}
      {records.some((item) => !item.read) && (
        <button type="button" className="tenant-primary" onClick={() => void context.markAllNotificationsRead().catch(() => undefined)}>
          Mark all as read
        </button>
      )}
      {records.length
        ? records.map((item) => {
          const ownerNotice = item.category?.toUpperCase() === 'NOTICE';
          return (
            <Link
              key={item.id}
              to={item.route || '/tenant/notifications'}
              onClick={(event) => {
                if (item.category === 'PARCEL' || item.category === 'VISITOR') {
                  event.preventDefault(); setServiceLinkError('');
                  void resolveServiceNotification(item.id).then(async (route) => { navigate(route); await context.markNotificationRead(item.id); }).catch(() => setServiceLinkError('This record is unavailable or your access has changed.'));
                } else void context.markNotificationRead(item.id).catch(() => undefined);
              }}
              className="tenant-panel tenant-row"
              style={!item.read ? { borderColor: '#047857' } : {}}
            >
              <TenantServiceIcon id={item.category === 'CHECKOUT' ? 'checkouts' : item.title.toLowerCase().includes('rent') ? 'pay-rent' : 'notices'} />
              <div>
                <strong>{ownerNotice ? 'Got a notice from your PG' : item.title}</strong>
                {!item.read && <span className="ml-2 text-xs text-emerald-700">Unread</span>}
                <p>{ownerNotice ? 'Tap to view the notice.' : item.body}</p>
                <time className="text-xs text-[#64748B] dark:text-[#9CA3AF]">{item.createdAt}</time>
              </div>
            </Link>
          );
        })
        : !context.notificationsLoading && !context.notificationsError
          ? <TenantEmptyState title="You’re all caught up">Your notifications will appear here.</TenantEmptyState>
          : null}
    </div>
  );
}
export function TenantRequestsPage(){const c=usePGFinder();const [tab,setTab]=useState('Pending');const all=c.joiningRequests.filter(r=>r.tenantId===c.currentUser?.id);const records=all.filter(r=>tab==='Rejected'?r.status.includes('Reject'):tab==='Approved'?r.status.includes('Approv')||r.status==='Active Stay':!r.status.includes('Reject')&&!r.status.includes('Approv')&&r.status!=='Active Stay');return <div className="tenant-stack"><div className="flex gap-2">{['Pending','Approved','Rejected'].map(t=><button key={t} onClick={()=>setTab(t)} className={t===tab?'tenant-primary':'tenant-panel'}>{t}</button>)}</div>{records.length?records.map(r=>{const p=c.properties.find(p=>p.id===r.propertyId);return <div className="tenant-panel" key={r.id}><Link to={`/tenant/explore/${r.propertyId}`} className="tenant-row"><SafeImage src={p?.images.find(i=>i.isCover)?.url||p?.images[0]?.url} alt={p?.name||'PG'} className="tenant-property-thumb"/><div><strong>{p?.name}</strong><p>{r.preferredSharing} sharing · {formatINR(r.agreedRent??p?.defaultRent??0)}</p><p>Requested {r.createdAt}</p><StatusText status={r.status}/></div></Link>{r.rejectionReason&&<p className="mt-3">{r.rejectionReason} {r.rejectionExplanation}</p>}</div>}):<TenantEmptyState title={`No ${tab.toLowerCase()} requests`}>Your joining requests will appear here.</TenantEmptyState>}<div className="tenant-panel" style={{background:'#DBEAFE',color:'#1E3A8A'}}>We’ll notify you once the owner reviews your request.</div></div>}
export function TenantConnectPage(){const {events}=usePGFinder();const event=events.find(e=>e.status==='Published');return <div className="tenant-stack"><h2 className="text-lg font-semibold">Services Around You</h2><div className="tenant-grid three">{[['Food',Utensils,'#EA580C','#FFEDD5','Restaurants'],['Laundry',WashingMachine,'#2563EB','#DBEAFE','Laundry'],['Transport',Bus,'#7C3AED','#EDE9FE','Transportation'],['Shopping',ShoppingBag,'#DB2777','#FCE7F3','Grocery Stores'],['Pharmacy',Cross,'#047857','#D1FAE5','Essential Services'],['Repairs',Wrench,'#D97706','#FEF3C7','Mobile Repair']].map(([label,Icon,color,bg,category])=>{const Component=Icon as typeof Utensils;return <Link key={String(label)} to={`/tenant/local?category=${encodeURIComponent(String(category))}`} className="tenant-tile"><span className="tenant-service-icon" style={{color:String(color),background:String(bg)}}><Component size={30}/></span>{String(label)}</Link>})}</div><section><div className="tenant-section-heading"><h2>Upcoming Events</h2><Link to="/tenant/events" className="tenant-text-action">View all</Link></div>{event?<Link to="/tenant/events" className="block tenant-panel"><SafeImage src={event.imageUrl} alt={event.title} className="w-full aspect-video object-cover rounded-xl mb-3"/><strong className="text-lg">{event.title}</strong><p className="tenant-muted">{event.dateTime} · {event.city}</p><span className="tenant-text-action block mt-2">View Details →</span></Link>:<p className="tenant-panel tenant-muted">No published events yet.</p>}</section></div>}
export function TenantRewardsPage(){const qualified=DEMO_TENANT_REFERRALS.filter(r=>r.status==='Qualified').length;return <div className="tenant-stack"><div className="tenant-panel text-center"><Trophy size={76} color="#D97706" className="mx-auto mb-4"/><h2 className="text-xl font-semibold">Available Rewards</h2><div className="tenant-amount" style={{color:'#DB2777'}}>{formatINR(Math.floor(qualified/3)*500)}</div><p>Use towards your next rent.</p><p className="tenant-muted mt-3">Demo balance · Rent-only credits</p></div><ActionRow id="rewards" label="Reward History & How It Works" to="/tenant/referrals"/><Link className="tenant-primary" to="/tenant/referrals">View reward redemption</Link></div>}
export function TenantSupportPage(){const c=usePGFinder();const [search,setSearch]=useState('');const [subject,setSubject]=useState('');const [sent,setSent]=useState(false);const faqs=[['How do I pay rent?','Open Pay Rent to view invoices. Online payments are unavailable in this demo; ask your PG owner to record a confirmed payment.'],['How do I join a PG?','Choose a PG in Explore, select sharing and submit a joining request. Owner approval and room assignment are required.'],['How do rewards work?','Every three qualified PG referrals unlock rent-only credits. Registration alone does not qualify.']];return <div className="tenant-stack"><label className="tenant-field">Search help topics<input placeholder="Search help topics..." value={search} onChange={e=>setSearch(e.target.value)}/></label><div className="tenant-panel"><div className="tenant-row"><MessageCircleQuestion color="#7C3AED"/><h2 className="text-lg font-semibold">FAQs</h2></div>{faqs.filter(f=>f.join(' ').toLowerCase().includes(search.toLowerCase())).map(([q,a])=><details key={q} className="py-3"><summary>{q}</summary><p className="tenant-muted mt-2">{a}</p></details>)}</div><form className="tenant-panel tenant-stack" onSubmit={e=>{e.preventDefault();if(!c.currentUser)return;c.createSupportTicket({userId:c.currentUser.id,userName:c.currentUser.name,userRole:'TENANT',category:'Account',subject:subject.trim(),priority:'Medium'});setSubject('');setSent(true);}}><div className="tenant-row"><Ticket color="#047857"/><h2 className="text-lg font-semibold">Raise a Support Ticket</h2></div><label className="tenant-field">Describe your issue<textarea required value={subject} onChange={e=>setSubject(e.target.value)}/></label><button className="tenant-primary">Submit Ticket</button>{sent&&<p role="status">Ticket submitted for review.</p>}</form><div className="tenant-panel"><div className="tenant-row py-3"><Phone color="#7C3AED"/><div><strong>Call Support</strong><p>No support phone number is configured.</p></div></div><div className="tenant-row py-3"><MessageCircle color="#047857"/><div><strong>Chat with Us</strong><p>Live chat is unavailable. Please raise a support ticket.</p></div></div></div>{c.supportTickets.filter(t=>t.userId===c.currentUser?.id).map(t=><div className="tenant-panel" key={t.id}><strong>{t.subject}</strong><StatusText status={t.status}/><p>{t.lastReply}</p></div>)}</div>}
export function TenantMaintenancePage(){const c=usePGFinder();const [open,setOpen]=useState(false);const [title,setTitle]=useState('');const [description,setDescription]=useState('');const stay=c.tenantPreviewSearching?undefined:c.stays.find(s=>s.tenantId===c.currentUser?.id&&s.status!=='Completed');if(!stay)return <TenantEmptyState title="No active stay">Maintenance requests are available after your room is assigned.</TenantEmptyState>;const records=c.maintenanceRequests.filter(r=>r.propertyId===stay.propertyId&&(r.roomId===stay.roomId||r.reportedBy===c.currentUser?.name));return <div className="tenant-stack"><button className="tenant-primary" style={{background:'#EA580C'}} onClick={()=>setOpen(!open)}>+ Request Maintenance</button>{open&&<form className="tenant-panel tenant-stack" onSubmit={e=>{e.preventDefault();c.addMaintenanceRequest({propertyId:stay.propertyId,roomId:stay.roomId,title:title.trim(),description:description.trim(),category:'Other',reportedDate:new Date().toISOString().slice(0,10),reportedBy:c.currentUser?.name||'',priority:'Medium',assignedTo:'',expectedResolutionDate:'',estimatedCost:0,status:'Reported'});setOpen(false);setTitle('');setDescription('');}}><label className="tenant-field">Issue<input required value={title} onChange={e=>setTitle(e.target.value)}/></label><label className="tenant-field">Description<textarea required value={description} onChange={e=>setDescription(e.target.value)}/></label><button className="tenant-primary">Submit Request</button></form>}<h2 className="text-lg font-semibold">Maintenance Requests</h2>{records.length?records.map(r=><div className="tenant-panel tenant-row" key={r.id}><Wrench color="#EA580C"/><div><strong>{r.title}</strong><p>{r.reportedDate}</p><p>{r.description}</p>{r.assignedTo&&<p>Assigned to {r.assignedTo}</p>}</div><StatusText status={r.status}/></div>):<p className="tenant-panel tenant-muted">No maintenance requests for your room.</p>}</div>}
