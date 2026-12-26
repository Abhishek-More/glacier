'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Breakdowns } from './breakdowns';
import { Cards } from './cards';
import type { Audience, Insights } from './insights';
import type { Report } from './model';
import { Overview, YouTube } from './overview';
import './print.css';
import { Printing } from './table';

/** Prints in light colors with every tab open, and what See more leads to. */
function usePrinting({ from, to }: Report['range']) {
  const [on, setOn] = useState(false);
  // What to put back, while printing.
  const saved = useRef<{ dark: boolean; title: string } | null>(null);
  const prepare = useCallback(() => {
    if (saved.current) return;
    const { classList } = document.documentElement;
    saved.current = { dark: classList.contains('dark'), title: document.title };
    classList.remove('dark');
    // Browsers suggest it as the file's name.
    document.title = `Social media report ${from} to ${to}`;
    // The browser's own Print command takes its picture as soon as this returns.
    flushSync(() => setOn(true));
  }, [from, to]);
  useEffect(() => {
    const restore = () => {
      if (!saved.current) return;
      document.documentElement.classList.toggle('dark', saved.current.dark);
      document.title = saved.current.title;
      saved.current = null;
      setOn(false);
    };
    addEventListener('beforeprint', prepare);
    addEventListener('afterprint', restore);
    return () => {
      removeEventListener('beforeprint', prepare);
      removeEventListener('afterprint', restore);
    };
  }, [prepare]);
  const print = useCallback(() => {
    prepare();
    // Charts in tabs that weren't open need a moment to draw.
    setTimeout(() => window.print(), 400);
  }, [prepare]);
  return useMemo(() => ({ on, print }), [on, print]);
}

export function Dashboard({ report, today, insights, audience, postCount, compose }: {
  report: Report; today: string; insights: Insights | null; audience: Audience | null; postCount: number; compose: boolean;
}) {
  const printing = usePrinting(report.range);
  return <Printing value={printing}>
    <div data-report className="flex min-w-0 flex-col gap-4 md:gap-6">
      <Overview report={report} today={today} />
      {printing.on && <YouTube report={report} />}
      {printing.on && insights && report.accounts.length > 0 && <Cards insights={insights} />}
      <Breakdowns report={report} audience={audience} postCount={postCount} compose={compose} />
    </div>
  </Printing>;
}
