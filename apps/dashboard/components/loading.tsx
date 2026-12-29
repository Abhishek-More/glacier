import { cn } from '../lib/utils';
import { Mark } from './nav';

/** The Glacier mark afloat inside a turning ring, centered in the space it is given. Waits a moment to appear, so fast pages don't flash it. */
export function Loading({ className }: { className?: string }) {
  return <div role="status" className={cn('loading grid min-h-60 flex-1 place-items-center', className)}>
    <svg width="44" height="44" viewBox="0 0 48 48" className="overflow-visible fill-primary" aria-hidden>
      <circle cx="24" cy="24" r="22" fill="none" strokeWidth="2.5" className="stroke-border" />
      <circle cx="24" cy="24" r="22" fill="none" strokeWidth="2.5" strokeLinecap="round" pathLength="100" strokeDasharray="26 74"
        className="origin-center stroke-primary motion-safe:animate-spin" />
      <g transform="translate(11.2 11.2) scale(0.8)"><Mark /></g>
    </svg>
    <span className="sr-only">Loading</span>
  </div>;
}
