import React, { Suspense, lazy } from 'react';
import { DEMO_ENABLED, isDemoHash } from './demoConfig';

const ProductionApp = lazy(() => import('./ProductionEntry'));
const DemoApp = lazy(() => import('./DemoRoutes'));
// Select before importing App: importing the production graph initializes Supabase.
const demoDocument = isDemoHash(window.location.hash);
window.addEventListener('hashchange', () => {
  if (isDemoHash(window.location.hash) !== demoDocument) window.location.reload();
});
export default function DemoEntry() {
  if (demoDocument && !DEMO_ENABLED) return <main className="p-8 text-center"><h1>Demo Mode is unavailable</h1><a href="#/auth">Return to login</a></main>;
  return <Suspense fallback={<div role="status" className="p-8 text-center">Loading PGBuddy…</div>}>{demoDocument ? <DemoApp /> : <ProductionApp />}</Suspense>;
}
