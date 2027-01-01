import React, {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react';
import type {DemoRole, DemoState} from './demoTypes';
import {readDemo, saveDemo} from './demoStorage';
import {seedDemo} from './data/seed';
import {reconcileAcceptedRequests, validateState} from './services/demoService';
interface Context {state: DemoState; mutate: (change: (draft: DemoState) => void) => boolean; reset: () => void; message: string; storageWarning: boolean; tell: (text: string) => void}
const DemoContext = createContext<Context | null>(null);
export function DemoProvider({role, children}: {role: DemoRole; children: React.ReactNode}) {
  const [state, setState] = useState(() => readDemo(role)); const latest = useRef(state);
  const [message, tell] = useState(''); const [storageWarning, warn] = useState(false);
  const commit = useCallback((next: DemoState) => {latest.current = next; setState(next); warn(!saveDemo(next));}, []);
  const mutate = useCallback((change: (draft: DemoState) => void) => {
    try { const draft = structuredClone(latest.current); change(draft); const errors = validateState(draft); if (errors.length) throw new Error(errors[0]); commit(draft); tell('Saved in Demo Mode.'); return true; }
    catch (error) {tell(error instanceof Error ? error.message : 'Unable to save this change.'); return false;}
  }, [commit]);
  useEffect(() => {
    const previous = document.documentElement.classList.contains('dark');
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => document.documentElement.classList.toggle('dark', state.preferences.theme === 'dark' || (state.preferences.theme === 'system' && mq.matches));
    apply(); mq.addEventListener('change', apply);
    return () => {mq.removeEventListener('change', apply); document.documentElement.classList.toggle('dark', previous);};
  }, [state.preferences.theme]);
  useEffect(() => {
    const draft=structuredClone(latest.current);
    if(reconcileAcceptedRequests(draft)) commit(draft);
  }, [state, commit]);
  return <DemoContext.Provider value={{state, mutate, reset: () => {commit(seedDemo(role)); tell('Demo data reset.');}, message, storageWarning, tell}}>{children}</DemoContext.Provider>;
}
export function useDemo() {const value = useContext(DemoContext); if (!value) throw new Error('Demo provider required'); return value;}
