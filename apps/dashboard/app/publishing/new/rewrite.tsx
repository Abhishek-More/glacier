import { LoaderCircle, Sparkles, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { Rewrite } from '../../../lib/rewrite';
import { rewriteCaption } from './actions';

const CHOICES = [['shorter', 'Shorter'], ['opening', 'Stronger opening'], ['spelling', 'Fix spelling']] as const;

/** Rewrites the caption beside it. Leaving the field while it works drops the result. */
export function RewriteMenu({ request, busy, onBusy, onText, onError, onUndo }: {
  request: Omit<Rewrite, 'how' | 'ask'>; busy: boolean; onBusy: (busy: boolean) => void;
  onText: (text: string) => void; onError: (message: string) => void;
  /** Set while the text is still what AI wrote. */
  onUndo?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState('');
  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;
    return () => { shown.current = false; };
  }, []);

  async function run(how: Rewrite['how']) {
    setOpen(false);
    onError('');
    onBusy(true);
    const result = await rewriteCaption({ ...request, how, ask: how === 'custom' ? ask : '' })
      .catch(() => ({ ok: false as const, message: 'The connection dropped. Your text is unchanged.' }));
    if (!shown.current) return;
    onBusy(false);
    if (!result.ok) return onError(result.message);
    setAsk('');
    onText(result.text);
  }

  return <span className="flex items-center gap-1">
    {onUndo && !busy && <Button variant="ghost" size="sm" onClick={onUndo}><Undo2 />Undo</Button>}
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger disabled={busy || !request.text.trim()} render={<Button variant="ghost" size="sm" aria-busy={busy} />}>
        {busy ? <><LoaderCircle className="animate-spin" />Rewriting…</> : <><Sparkles />Rewrite</>}
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Rewrite with AI" className="gap-1 p-2">
        {CHOICES.map(([how, text]) => <Button key={how} variant="ghost" className="min-h-10 justify-start sm:min-h-8" onClick={() => void run(how)}>{text}</Button>)}
        <form className="mt-1 flex gap-2 border-t pt-3" onSubmit={e => { e.preventDefault(); void run('custom'); }}>
          <Input aria-label="What to change" placeholder="Or say what to change" maxLength={300} required value={ask} onChange={e => setAsk(e.target.value)} />
          <Button type="submit" disabled={!ask.trim()}>Rewrite</Button>
        </form>
        <p className="px-1 pt-1 text-[13px] text-muted-foreground">Links, hashtags and disclosures stay as they are.</p>
      </PopoverContent>
    </Popover>
  </span>;
}
