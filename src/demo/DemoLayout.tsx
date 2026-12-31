import React, {useEffect, useState} from 'react';
import {Link, NavLink, Outlet, useLocation, useNavigate} from 'react-router-dom';
import {Bell, Building2, ChevronLeft, House, LayoutGrid, Search, UserRound, Users, Wallet} from 'lucide-react';
import {Capacitor} from '@capacitor/core';
import {App} from '@capacitor/app';
import {ConfirmDialog} from '../components/ui/Primitives';
import {useDemo} from './DemoProvider';
import './demo.css';
export function DemoLayout() {
  const {state, reset, message, storageWarning, tell} = useDemo(); const [confirm, setConfirm] = useState(false);
  const navigate = useNavigate(), location = useLocation(); const role = state.role, base = `/demo/${role}`;
  const tabs = role === 'tenant' ? [['dashboard', 'Home', House], ['explore', 'Explore', Search], ['connect', 'Connect', Users], ['my-pg', 'My PG', Building2], ['profile', 'Profile', UserRound]] as const : [['dashboard', 'Home', House], ['properties', 'Properties', Building2], ['tenant-onboarding', 'Tenants', Users], ['finance', 'Finance', Wallet], ['profile', 'Profile', UserRound]] as const;
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listener = App.addListener('backButton', ({canGoBack}) => {
      if (document.querySelector('[role="dialog"]')) {document.querySelector<HTMLButtonElement>('[aria-label="Close dialog"]')?.click();return;}
      const pathname = window.location.hash.split('?')[0];
      if (pathname.endsWith('/dashboard') || pathname.endsWith('/home')) window.location.hash = '/auth';
      else if (canGoBack) window.history.back();
      else window.location.hash = `/demo/${role}/dashboard`;
    });
    return () => { void listener.then(l => l.remove()); };
  }, [role]);
  useEffect(() => {window.scrollTo(0, 0); tell('');}, [location.pathname, location.search, tell]);
  const links = [...tabs, ['more', 'All Services', LayoutGrid] as const];
  return <div className="demo-app"><div className="demo-banner"><strong>Demo Mode · Sample data only</strong><button onClick={() => setConfirm(true)}>Reset Demo Data</button><a className="underline px-2" href="#/auth">Exit Demo</a></div>
    <header className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 px-4 py-3"><div className="flex items-center gap-3"><button aria-label="Back" onClick={() => location.pathname.endsWith('/dashboard') ? navigate(`${base}/more`) : navigate(-1)}><ChevronLeft /></button><Link className="text-xl font-bold text-[#087F23] dark:text-emerald-400" to={`${base}/dashboard`}>PG BUDDY</Link></div><div className="flex items-center gap-4"><span className="hidden sm:inline text-sm">{state.profile.name}</span><Link aria-label="Notifications" className="relative" to={`${base}/notifications`}><Bell size={22}/><span className="absolute -top-2 -right-2 rounded-full bg-green-700 text-white text-[10px] px-1">{state.records.notifications.filter(n => n.status === 'Unread').length}</span></Link><Link to={`${base}/profile`} aria-label="Profile"><UserRound /></Link></div></header>
    <aside className="demo-sidebar">{links.map(([path, label, Icon]) => <NavLink key={path} to={`${base}/${path}`}><Icon size={19}/>{label}</NavLink>)}</aside>
    <main className="demo-main">{storageWarning && <p role="alert" className="mb-3 rounded-xl bg-amber-100 p-3 text-amber-900">Storage is unavailable or full. Changes remain in memory until you leave this page.</p>}{message && <div role="status" className="mb-3 flex justify-between rounded-xl bg-emerald-100 text-emerald-900 p-3 text-sm">{message}<button onClick={() => tell('')} aria-label="Dismiss message">×</button></div>}<Outlet /></main>
    <nav className="demo-bottom" aria-label="Main navigation">{tabs.map(([path, label, Icon]) => <NavLink key={path} to={`${base}/${path}`}><Icon size={21}/>{label}</NavLink>)}</nav>
    <ConfirmDialog open={confirm} title="Reset Demo Data?" description="Restore the original sample data for this demo role. Your real account is unaffected." confirmLabel="Reset demo" onClose={() => setConfirm(false)} onConfirm={() => {reset();setConfirm(false);navigate(`${base}/dashboard`);}} />
  </div>;
}
