import { CalendarDays, Check, Repeat as RepeatIcon, Send } from 'lucide-react';
import { useState } from 'react';
import { Message } from '../../../components/bits';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { zoneLabel } from '../../../lib/format';
import { wall } from '../../../lib/slots';
import { cn } from '../../../lib/utils';
import { parseTime } from './files';
import { occurrences, REPEATS, type Repeat } from './types';

const DAY_MS = 86_400_000;
const part = (at: number, zone: string, options: Intl.DateTimeFormatOptions) => new Date(at).toLocaleString('en-US', { timeZone: zone, ...options });
/** 'Mon, Jan 4', with the year when it isn't this one's. */
export const dateLabel = (at: number, zone: string) => part(at, zone, { weekday: 'short', month: 'short', day: 'numeric' });
/** 'Today at 6:00 PM', or 'Mon, Jan 4 at 6:00 PM'. */
export function timeLabel(at: number, zone: string, now: number) {
  const day = wall(at, zone).slice(0, 10);
  // Browsers and the server can space a time differently.
  const time = part(at, zone, { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' ');
  return `${day === wall(now, zone).slice(0, 10) ? 'Today' : day === wall(now + DAY_MS, zone).slice(0, 10) ? 'Tomorrow' : dateLabel(at, zone)} at ${time}`;
}

/** A date and time in `zone`. `children` go above the button. */
export function TimeForm({ at, zone, submit, onPick, children }: {
  at: number; zone: string; submit: string; onPick: (at: number, form: FormData) => void; children?: React.ReactNode;
}) {
  const [error, setError] = useState('');
  const [day, time] = wall(at, zone).slice(0, 16).split(' ');
  return <form className="flex flex-col gap-3" onChange={() => setError('')} onSubmit={e => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const picked = parseTime(`${form.get('day')} ${form.get('time')}`, zone);
    if (picked === null) return setError('The clocks skip that time. Choose another one.');
    if (picked < Date.now() + 5 * 60_000) return setError('Pick a time at least 5 minutes from now.');
    if (picked > Date.now() + 365 * DAY_MS) return setError('Pick a time within a year.');
    onPick(picked, form);
  }}>
    <div className="grid grid-cols-2 gap-2">
      <Input type="date" name="day" aria-label="Date" required defaultValue={day} />
      <Input type="time" name="time" aria-label="Time" required defaultValue={time} />
    </div>
    <p className="text-muted-foreground">{zoneLabel(zone)}</p>
    {children}
    <Message>{error}</Message>
    <Button type="submit">{submit}</Button>
  </form>;
}

type Props = {
  /** When it goes out now. */
  at?: number;
  /** Picked by hand, not the next free time. */
  picked: boolean;
  /** Finds the brand's next free times, once they are asked for. */
  free: () => number[];
  zone: string; home: string; now: number;
  /** Null goes back to the next free time. */
  onPick: (at: number | null) => void;
  /** Only where posting right away is a choice. */
  instantly?: { on: boolean; pick: () => void };
  /** Missing for a library video, which goes to each channel once. */
  repeat?: { value: Repeat | null; onChange: (repeat: Repeat | null) => void };
};

function Choice({ icon, on, detail, onClick, children }: { icon?: React.ReactNode; on?: boolean; detail?: string; onClick: () => void; children: React.ReactNode }) {
  return <Button variant="ghost" aria-pressed={on} onClick={onClick} className={cn('h-(--row) w-full justify-start gap-2.5 px-2 font-normal text-foreground', on && 'bg-muted font-medium')}>
    <span className="w-4 shrink-0 text-muted-foreground">{icon}</span>{children}
    <span className="ml-auto pl-3 font-normal text-muted-foreground">{detail}</span>{on && <Check />}
  </Button>;
}

/** Opens from `trigger` to say when a video goes out: a free time, a time of your own, or with `instantly` now. */
export function WhenMenu({ at, picked, free, zone, home, now, onPick, instantly, repeat, trigger, children, className }: Props & {
  trigger: React.ReactElement; className?: string; children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  function pick(at: number | null) {
    setOpen(false);
    onPick(at);
  }
  const on = instantly?.on ? undefined : at;
  const times = open ? free() : [];
  const last = repeat?.value && at !== undefined ? occurrences(at, repeat.value, home).at(-1)! : null;
  return <Popover open={open} onOpenChange={next => { setOpen(next); setCustom(false); }}>
    <PopoverTrigger render={trigger}>{children}</PopoverTrigger>
    <PopoverContent align="start" aria-label="When to post" className={cn('max-h-(--available-height) w-80 max-w-[calc(100vw-2rem)] gap-1 overflow-y-auto p-1.5', className)}>
      {instantly && <><Choice icon={<Send />} on={instantly.on} detail="Within a minute or two" onClick={() => { setOpen(false); instantly.pick(); }}>Now</Choice><hr className="my-0.5" /></>}
      {picked && on !== undefined && !times.includes(on) && <Choice on onClick={() => pick(on)}>{timeLabel(on, zone, now)}</Choice>}
      {times.map((time, i) => <Choice key={time} on={time === on} detail={i ? undefined : 'Next free time'} onClick={() => pick(i ? time : null)}>{timeLabel(time, zone, now)}</Choice>)}
      {times.length > 0 && <hr className="my-0.5" />}
      {custom ? <div className="p-2"><TimeForm at={at ?? now + DAY_MS} zone={zone} submit="Set time" onPick={pick} /></div>
        : <Choice icon={<CalendarDays />} onClick={() => setCustom(true)}>Pick a date and time</Choice>}
      {repeat && !instantly?.on && <div className="flex flex-wrap items-center gap-2.5 px-2 py-1">
        <RepeatIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />Repeat
        <span className="ml-auto flex gap-2">
          <NativeSelect aria-label="Repeat" value={repeat.value?.every ?? ''}
            onChange={e => repeat.onChange(e.target.value ? { every: Number(e.target.value) as Repeat['every'], times: repeat.value?.times ?? 4 } : null)}>
            <NativeSelectOption value="">Doesn’t repeat</NativeSelectOption>
            {Object.entries(REPEATS).map(([days, name]) => <NativeSelectOption key={days} value={days}>{name}</NativeSelectOption>)}
          </NativeSelect>
          {repeat.value && <NativeSelect aria-label="How many times" value={repeat.value.times} onChange={e => repeat.onChange({ ...repeat.value!, times: Number(e.target.value) })}>
            {Array.from({ length: 11 }, (_, i) => <NativeSelectOption key={i} value={i + 2}>{i + 2} times</NativeSelectOption>)}
          </NativeSelect>}
        </span>
        {last && <p className="w-full pl-6.5 text-muted-foreground">The last one goes out {part(last, zone, { month: 'short', day: 'numeric', year: 'numeric' })}.</p>}
      </div>}
    </PopoverContent>
  </Popover>;
}
