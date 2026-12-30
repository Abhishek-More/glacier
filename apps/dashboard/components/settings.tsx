import { cn } from '../lib/utils';

/** The centered column of a page that isn't a list. `wide` leaves room for a table. */
export const Column = ({ wide, children }: { wide?: boolean; children: React.ReactNode }) => <div className="px-4 pt-6 pb-10 md:px-5 md:pt-10">
  <div className={cn('mx-auto flex flex-col', wide ? 'max-w-220 gap-6' : 'max-w-170 gap-9')}>{children}</div>
</div>;

/** A titled card with a `Row` for each setting. `action` is a button beside the title. */
export const Group = ({ id, title, detail, action, children }: { id?: string; title: string; detail?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) => <section id={id} className="scroll-mt-4">
  <div className="flex items-end justify-between gap-3">
    <div className="min-w-0">
      <h2 className="text-base font-semibold">{title}</h2>
      {detail && <p className="mt-0.5 text-muted-foreground">{detail}</p>}
    </div>
    {action}
  </div>
  <div className="mt-3 divide-y rounded-lg border bg-card">{children}</div>
</section>;

/** A setting with its control at the right, or below when a phone has no room for it. */
export const Row = ({ icon, title, detail, children }: { icon?: React.ReactNode; title: React.ReactNode; detail?: React.ReactNode; children?: React.ReactNode }) =>
  <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 px-3.5 py-3 @xl/main:flex-nowrap">
    {icon}
    <div className={cn('min-w-0 flex-1', icon ? 'basis-32' : 'basis-60')}>
      <h3 className="font-medium wrap-anywhere">{title}</h3>
      {detail && <p className="mt-0.5 text-muted-foreground">{detail}</p>}
    </div>
    {children}
  </div>;
