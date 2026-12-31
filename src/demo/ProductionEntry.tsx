/** The original production entry, deferred until a non-demo URL is selected. */
import React from 'react';
import {QueryClientProvider} from '@tanstack/react-query';
import App from '../App';
import {queryClient} from '../lib/queryClient';
export default function ProductionEntry() {
  return <QueryClientProvider client={queryClient}><App /></QueryClientProvider>;
}
