import React from 'react';
import {HashRouter, Navigate, Route, Routes, useLocation, useParams} from 'react-router-dom';
import {DemoProvider} from './DemoProvider';
import {DemoLayout} from './DemoLayout';
import {useDemo} from './DemoProvider';
import {FinancePage} from './pages/FinancePages';
import {ExpensesPage} from './pages/ExpensesPage';
import {ExpenseNavigation, ExpenseTools} from './pages/ExpenseTools';
import {RecordsPage, recordTitles} from './pages/RecordsPage';
import {InventoryPage, PropertiesPage} from './pages/PropertiesPage';
import {TenantsPage} from './pages/TenantsPage';
import {AnalyticsPage, CustomizePage, ProfilePage, SubscriptionPage} from './pages/HomePages';
import {ServicesPage} from './pages/ServicesPage';
import {Card} from './components';
import {OwnerDashboard, TenantDashboard} from './pages/DashboardPages';
function DemoRouteGuard() {
  const {role}=useParams();
  if(role!=='tenant'&&role!=='owner')return <Navigate to="/demo/tenant/dashboard" replace/>;
  return <DemoProvider key={role} role={role}><DemoLayout/></DemoProvider>;
}
function Page() {
  const {state:s}=useDemo(),location=useLocation();const path=location.pathname.split('/').slice(3), section=path[0]||'dashboard',id=path[1];const params=new URLSearchParams(location.search),tab=params.get('tab'),more=params.get('section');
  const owner=s.role==='owner';
  if(section==='dashboard'||section==='home')return owner?<OwnerDashboard/>:<TenantDashboard/>;
  if(section==='more'&&!more)return <ServicesPage/>;
  if(section==='more'&&more)return more==='subscription'?<SubscriptionPage/>:more==='profile'?<ProfilePage/>:recordTitles[more]?<RecordsPage key={more} kind={more}/>:<ServicesPage/>;
  if(['profile','settings','language','edit-profile','account-preferences'].includes(section))return <ProfilePage section={section}/>;
  if(section==='customize-dashboard')return <CustomizePage/>;
  if(section==='properties'&&owner){if(path[2]==='modules'){const kind=path[3]==='food'?'food':path[3]==='rules'?'rules':path[3];if(recordTitles[kind])return <RecordsPage key={kind} kind={kind}/>;}return <PropertiesPage id={id} editMode={path[2]==='edit'||path[2]==='modules'}/>;}
  if(['explore','join'].includes(section))return tab==='events'?<RecordsPage kind="events"/>:<PropertiesPage id={id}/>;
  if(section==='my-pg') {const maps:Record<string,string>={food:'food',complaints:'complaints',parcels:'parcels',visitors:'visitors',notices:'notices',checkout:'checkout',documents:'documents',rules:'rules'};if(tab==='rent'||tab==='history')return <FinancePage history={tab==='history'}/>;if(tab&&maps[tab])return <RecordsPage key={tab} kind={maps[tab]}/>;return <PropertiesPage myPg/>;}
  if(['floors-beds','rooms-beds','vacancies','floors'].includes(section)&&owner)return <InventoryPage propertyId={id} floorId={path[2]} roomId={path[3]}/>;
  if(['tenants','tenant-onboarding'].includes(section)&&owner){if(section==='tenants'&&params.get('tab')==='documents')return <RecordsPage kind="documents"/>;if(section==='tenants'&&params.get('tab')==='checkouts')return <RecordsPage kind="checkout"/>;return path[2]==='documents'?<RecordsPage kind="documents" recordId={path[3]}/>:<TenantsPage id={id} joining={section==='tenant-onboarding'}/>}
  if(['finance','rent','payment-history'].includes(section))return tab==='deposits'?<RecordsPage kind="deposits"/>:<FinancePage history={section==='payment-history'} paymentId={section==='payment-history'?id:undefined} tenantId={path[1]==='tenants'?path[2]:undefined}/>;
  if(section==='expenses')return tab==='shared'?<><ExpenseNavigation/><RecordsPage kind="splits"/></>:['budgets','categories','recurring'].includes(params.get('section')||'')?<ExpenseTools key={params.get('section')} section={params.get('section')!}/>:<><ExpenseNavigation/><div className="mt-4"><ExpensesPage/></div></>;
  if(['tracking','tracking-analytics','reports'].includes(section)&&owner)return <AnalyticsPage/>;
  if(section==='subscription'||section==='featured')return <SubscriptionPage/>;
  if(section==='stay-history')return <Card><h1 className="text-2xl font-bold">Stay History</h1><h2>{s.properties[0].name}</h2><p>Joined {s.tenants[0].joined} · {s.tenants[0].status}</p><h2>CityNest Budget PG</h2><p>Previous stay · Checked out · Security deposit settled.</p></Card>;
  if(section==='reviews'&&s.properties.some(p=>p.id===id)&&!owner)return <RecordsPage key={id} kind="reviews" composePropertyId={id}/>;
  const aliases:Record<string,string>={'food-menu':'food','pg-rules':'rules',connect:'events','visitor-pass':'visitors','visitor-management':'visitors','tenant-transfers':'transfers','stay-conversions':'stay-conversion',rewards:'referrals','claim-stay':'requests'};
  let kind=aliases[section]||section;
  if(section==='maintenance'&&tab==='scheduled')kind='scheduled';
  if(section==='maintenance'&&tab==='rules')kind='rules';
  if(section==='requests'&&id==='transfers')kind='transfers';
  if(section==='requests'&&id==='stay-conversion')kind='stay-conversion';
  if(recordTitles[kind]||kind==='requests')return <RecordsPage key={kind} kind={kind} recordId={section==='requests'&&['transfers','stay-conversion'].includes(id)?path[2]:id}/>;
  return <Card><h1 className="text-xl font-bold">Demo page not found</h1><a className="demo-primary" href={`#/demo/${s.role}/more`}>All demo services</a></Card>;
}
export default function DemoRoutes() {return <HashRouter><Routes><Route path="/demo/:role" element={<DemoRouteGuard/>}><Route index element={<Navigate to="dashboard" replace/>}/><Route path="*" element={<Page/>}/></Route><Route path="*" element={<Navigate to="/demo/tenant/dashboard" replace/>}/></Routes></HashRouter>;}
