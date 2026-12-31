import React, {useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {QuickLinkTile} from '../../components/ui/Primitives';
import {getOwnerServiceRegistry, getTenantServiceRegistry} from '../../data/serviceRegistry';
import {useDemo} from '../DemoProvider';
import {DemoQR} from '../components';

export function ServicesPage() {
  const {state}=useDemo();
  const navigate=useNavigate();
  const [search,setSearch]=useState('');
  const [qr,setQr]=useState(false);
  const owner=state.role==='owner';
  const counts={
    requests:state.tenants.filter(t=>t.status==='Pending').length,
    complaints:state.records.complaints.filter(c=>c.status==='Open').length,
    parcels:state.records.parcels.filter(p=>p.status==='Received').length,
  };
  const registry=owner?getOwnerServiceRegistry(counts):getTenantServiceRegistry(counts);
  const services=registry.filter(r=>`${r.label} ${r.keywords.join(' ')}`.toLowerCase().includes(search.toLowerCase()));
  return <div className="space-y-5">
    <h1 className="text-2xl font-bold">All Services</h1>
    <input className="demo-filter w-full" placeholder="Search services" aria-label="Search services" value={search} onChange={e=>setSearch(e.target.value)}/>
    {Array.from(new Set(services.map(s=>s.category))).map(category=><section key={category}>
      <h2 className="mb-3">{category}</h2>
      <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        {services.filter(s=>s.category===category).map(service=><QuickLinkTile
          key={service.id} icon={service.icon} label={service.label} tone={service.tone}
          count={service.count} variant={owner?'owner':'default'}
          onClick={()=>service.action==='qr'?setQr(true):service.to&&navigate(`/demo${service.to}`)}/>) }
      </div>
    </section>)}
    {!services.length&&<p>No services match this search.</p>}
    {qr&&<DemoQR id="demo-p0" title="Demo QR onboarding · no camera needed" close={()=>setQr(false)}/>}
  </div>;
}
