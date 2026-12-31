import assert from 'node:assert/strict';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import {chromium} from '../node_modules/.m43-test-tools/node_modules/playwright-core/index.mjs';

// Local browser test only. External requests are blocked, never sent.
const disabled=process.argv.includes('--disabled'), absent=process.argv.includes('--absent');
const server=await createServer({configFile:false,plugins:[react(),tailwind()],define:{'import.meta.env.VITE_ENABLE_DEMO_MODE':JSON.stringify(disabled?'false':absent?'':'true')},server:{host:'127.0.0.1',port:4196,strictPort:true}});
let browser;
try {
  await server.listen();
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const context=await browser.newContext();const errors=[],external=[],productionImports=[],sockets=[];
  await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.hostname!=='127.0.0.1'){if(!url.hostname.includes('fonts.'))external.push(url.href);return route.abort();}if(/\/src\/(auth\/|lib\/supabase|context\/PGFinder|features\/notifications)/.test(url.pathname))productionImports.push(url.pathname);return route.continue();});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('websocket',ws=>{if(new URL(ws.url()).hostname!=='127.0.0.1')sockets.push(ws.url());});
  await context.addInitScript(()=>{
    window.demoPermissionCalls=[];
    if('Notification' in window)Notification.requestPermission=()=>{window.demoPermissionCalls.push('notifications');return Promise.resolve('denied');};
    if(navigator.geolocation)navigator.geolocation.getCurrentPosition=()=>window.demoPermissionCalls.push('geolocation');
  });
  if(disabled||absent){
    const loaded=[];page.on('request',r=>loaded.push(r.url()));
    await page.goto('http://127.0.0.1:4196/#/demo/tenant/dashboard');
    await page.getByRole('heading',{name:'Demo Mode is unavailable'}).waitFor();
    assert(!loaded.some(url=>url.includes('/demo/DemoRoutes')));
    assert.deepEqual(productionImports,[]);
    await page.goto('http://127.0.0.1:4196/#/auth');
    await page.waitForTimeout(1000);
    assert.equal(await page.getByRole('button',{name:'Tenant Demo',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'PG Owner Demo',exact:true}).count(),0);
    assert(!loaded.some(url=>url.includes('/demo/DemoRoutes')));
    console.log(`Demo ${disabled?'disabled':'absent'} flag: direct access blocked, login entries hidden, demo feature not loaded.`);
  } else {
  const normalLoads=[];page.on('request',r=>normalLoads.push(r.url()));
  await page.goto('http://127.0.0.1:4196/#/auth');await page.getByRole('button',{name:'Tenant Demo',exact:true}).waitFor();
  assert(!normalLoads.some(url=>url.includes('/demo/DemoRoutes')),'Normal login must not load demo feature');
  await page.getByRole('button',{name:'Tenant Demo',exact:true}).click();await page.getByRole('heading',{name:'Welcome, Arjun'}).waitFor();
  external.length=0;productionImports.length=0;errors.length=0;sockets.length=0;
  const go=async(path)=>{await page.goto(`http://127.0.0.1:4196/#/demo/${path}`);await page.locator('.demo-main').waitFor();};
  await go('tenant/dashboard');await page.getByRole('heading',{name:'Welcome, Arjun'}).waitFor();
  await page.evaluate(()=>localStorage.setItem('demo-test-production-sentinel','preserved'));
  await go('tenant/rent');await page.getByRole('button',{name:'Pay Rent · Demo'}).first().click();await page.getByLabel('Payment amount (INR)').fill('500');await page.getByRole('button',{name:'Confirm simulation'}).click();
  assert.equal(await page.locator('[role="dialog"]').count(),0);
  const persisted=await page.evaluate(()=>JSON.parse(localStorage.getItem('pgbuddy.demo.v1.tenant')));assert.equal(persisted.payments[0].amount,500);
  await page.reload();assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('pgbuddy.demo.v1.tenant')).payments[0].amount),500);
  await go('tenant/parcels/demo-parcels-0');assert.equal(await page.getByRole('button',{name:'Mark received'}).count(),0);await page.getByRole('button',{name:'Cancel request'}).click();await page.getByRole('button',{name:'Confirm simulation'}).click();await page.getByText('Cancelled',{exact:true}).first().waitFor();
  await go('tenant/explore/demo-p1');await page.getByRole('button',{name:'Request to join · Demo'}).click();await page.getByLabel('Note to owner').fill('Near the metro');await page.getByRole('button',{name:'Confirm simulation'}).click();
  const pendingApplication=await page.evaluate(()=>{const state=JSON.parse(localStorage.getItem('pgbuddy.demo.v1.tenant'));const tenant=state.tenants.find(t=>t.status==='Pending'&&t.propertyId==='demo-p1');return {tenantId:tenant.id,request:state.records.requests.find(r=>r.tenantId===tenant.id)};});
  assert.equal(pendingApplication.request.status,'Pending');
  await go('tenant/local');await page.getByRole('button',{name:'View details'}).first().click();await page.getByRole('button',{name:'Save enquiry · Demo'}).click();await go('tenant/local');await page.getByRole('button',{name:'My enquiries'}).click();await page.getByRole('heading',{name:'Local Service Enquiries'}).waitFor();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('pgbuddy.demo.v1.tenant')).records.enquiries.length),1);
  await go('owner/dashboard');await page.getByRole('heading',{name:'Welcome, Ravi'}).waitFor();assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('pgbuddy.demo.v1.tenant')).profile.name),'Arjun Kumar');
  await go('owner/tenants/demo-t96');await page.getByRole('button',{name:'Approve & allocate'}).click();await page.getByLabel('Available room and bed').selectOption('demo-room-2-16|1');await page.getByRole('button',{name:'Confirm simulation'}).click();assert.equal(await page.locator('[role="dialog"]').count(),0);assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('pgbuddy.demo.v1.owner')).tenants.filter(t=>t.status==='Active').length),97);
  const tenantPages=['dashboard','explore','explore/demo-p0','explore?property=demo-p1','my-pg','my-pg?tab=visitors','rent','expenses','expenses?tab=shared','expenses?section=budgets','expenses?section=categories','expenses?section=recurring','local','events','complaints','parcels','visitors','documents','pg-rules','food-menu','profile','settings','language','notifications','requests','stay-history','reviews','referrals','support','more'];
  const ownerPages=['dashboard','properties','properties/demo-p0','floors-beds','tenants','tenants?tab=checkouts','tenants?tab=documents','tenant-onboarding','finance','finance?tab=deposits','payment-history','expenses','maintenance','maintenance?tab=scheduled','maintenance?tab=rules','stay-conversions','more?section=complaints','more?section=food','more?section=notices','more?section=staff','more?section=subscription','parcels','visitors','tracking-analytics','reviews','referrals','events','local','profile','more'];
  for(const [role,paths] of [['tenant',tenantPages],['owner',ownerPages]])for(const path of paths){await go(`${role}/${path}`);assert.equal(await page.getByText('Demo page not found').count(),0,`${role}/${path}`);assert(await page.locator('.demo-main').innerText(),`${role}/${path}`);}
  for(const width of [360,1280]){await page.setViewportSize({width,height:844});await go('tenant/dashboard');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`Dashboard overflow at ${width}`);}
  await page.screenshot({path:'dist/demo-tenant-desktop.png',fullPage:true});
  await go('tenant/profile');await page.getByRole('button',{name:'dark',exact:true}).click();assert(await page.locator('html').evaluate(e=>e.classList.contains('dark')));
  await page.getByRole('button',{name:'Reset Demo Data',exact:true}).click();await page.getByRole('button',{name:'Reset demo',exact:true}).click();assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('pgbuddy.demo.v1.tenant')).payments[0].id),'demo-payment-0');assert.equal(await page.evaluate(()=>localStorage.getItem('demo-test-production-sentinel')),'preserved');
  await page.evaluate(()=>{window.location.hash='/demo/tenant/explore';});await page.getByRole('heading',{name:'Explore PGs'}).waitFor();
  await context.setOffline(true);await page.evaluate(()=>{window.location.hash='/demo/tenant/more';});await page.getByRole('heading',{name:'All Services'}).waitFor();await context.setOffline(false);
  assert.deepEqual(await page.evaluate(()=>window.demoPermissionCalls),[],'No device permission requests');assert.deepEqual(sockets,[],'No external sockets');
  assert.deepEqual(external,[],'No backend/external application requests');assert.deepEqual(productionImports,[],'No production service imports');assert.deepEqual(errors,[],'No browser errors');
  console.log(`Demo browser checks passed: ${tenantPages.length+ownerPages.length} routes, payments, allocation, parcel permissions, refresh, reset, themes, responsive dashboard and isolated import/request graph.`);
  }
}finally{await browser?.close();await server.close();}
