'use client';

import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Breakdowns } from './breakdowns';
import { ActiveFilters } from './filters';
import type { PageReport } from './model';
import { Overview } from './overview';
import './print.css';
import { Printing } from './table';

/** Prints in light colors, with both tables. */
function usePrinting({ from, to }: PageReport['range']) {
  const [on, setOn] = useState(false);
  // What to put back, while printing.
  const saved = useRef<{ dark: boolean; title: string } | null>(null);
  useEffect(() => {
    const prepare = () => {
      if (saved.current) return;
      const { classList } = document.documentElement;
      saved.current = { dark: classList.contains('dark'), title: document.title };
      classList.remove('dark');
      // Browsers suggest it as the file's name.
      document.title = `Social media report ${from} to ${to}`;
      // The browser takes its picture as soon as this returns.
      flushSync(() => setOn(true));
    };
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
  }, [from, to]);
  return on;
}

export function Dashboard({ report, videoCount, compose }: { report: PageReport; videoCount: number; compose: boolean }) {
  return <Printing value={usePrinting(report.range)}>
    {/* `--edge` is the padding at the sides of everything in the report. Paper has its own margins; see print.css. */}
    <div data-report className="flex min-w-0 flex-col [--edge:1rem] md:[--edge:1.25rem]">
      <div className="px-(--edge) pt-4 empty:hidden print:hidden"><ActiveFilters options={report.options} /></div>
      <Overview report={report} />
      <Breakdowns report={report} videoCount={videoCount} compose={compose} />
    </div>
  </Printing>;
}
