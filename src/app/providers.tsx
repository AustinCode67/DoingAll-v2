import { useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SlowNotice } from '../components/SlowNotice';
import { ToastProvider } from '../components/ui/Toast';
import { shouldRetry } from '../lib/api';

/** Queries retry at most once (network/5xx only); mutations never retry, so nothing is sent twice. */
export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: shouldRetry, refetchOnWindowFocus: false },
      mutations: { retry: 0 },
    },
  });
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient);
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        {children}
        <SlowNotice />
      </ToastProvider>
    </QueryClientProvider>
  );
}
