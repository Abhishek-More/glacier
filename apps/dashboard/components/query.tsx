'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

/** For what the browser loads by itself. Pages get theirs from the server, and <Refresh> keeps them up to date. */
export function QueryProvider({ children }: { children: ReactNode }) {
  // Coming back to the tab must not reload what someone is editing, or wake the database.
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, refetchOnReconnect: false } } }));
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

export async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}
