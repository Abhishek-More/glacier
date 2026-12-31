'use client';

import { useState, useTransition, type ReactNode } from 'react';
import { Message } from '../../components/bits';
import { Button } from '../../components/ui/button';
import type { Payment } from './actions';

/** Opens the page of Stripe's that `action` answers with. */
export function ToStripe({ action, main, children }: { action: () => Promise<Payment>; main?: boolean; children: ReactNode }) {
  const [problem, setProblem] = useState('');
  const [pending, start] = useTransition();
  return <div className="flex flex-col gap-2 @xl/main:items-end">
    <Button variant={main ? 'default' : 'outline'} disabled={pending} aria-busy={pending} onClick={() => start(async () => {
      const result = await action().catch((): Payment => ({ problem: 'Stripe could not be opened. Try again.' }));
      if ('url' in result) location.assign(result.url);
      else setProblem(result.problem);
    })}>{children}</Button>
    <Message>{problem}</Message>
  </div>;
}
