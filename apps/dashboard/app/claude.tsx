'use client';

import { ArrowUpRight, Check, Terminal } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { ClaudeMark } from '../components/claude-mark';
import { Button, buttonVariants } from '../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '../components/ui/dialog';
import type { App } from '../lib/claude';
import { cn } from '../lib/utils';
import { CopyButton } from './chat';
import { disconnect } from './claude-actions';

/** Dates are already written out for the page. */
export type Connection = { since: string; used: string | null };
const STEPS = [
  ['Open Claude', 'Glacier’s name and address are already filled in.'],
  ['Click Add, then Connect', 'Claude sends you back here.'],
  ['Click Allow', 'That’s it. There’s no password or key to copy.'],
];
const QUESTIONS = ['What’s going out tomorrow?', 'Which account grew the most this month?', 'Go through my comments with me'];
const GUIDE = 'https://github.com/Abhishek-More/glacier#use-it-from-claude';

const Open = ({ href, children }: { href: string; children: string }) => <a href={href} target="_blank" rel="noreferrer"
  className={cn(buttonVariants(), 'h-10.5 flex-1 gap-2 text-[15px]')}>{children}<ArrowUpRight aria-hidden /></a>;

/** Connects Claude, or shows that it is. `mcp` is this Glacier's own address for Claude. */
export function UseInClaude({ mcp, demo, web, code }: { mcp: string; demo: boolean; web: Connection | null; code: Connection | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, start] = useTransition();
  // Claude's servers have to reach it. Claude Code runs on this computer.
  const reachable = mcp.startsWith('https:');

  // Allowing happens in another tab, so look again on the way back.
  useEffect(() => {
    if (!open) return;
    const refresh = () => router.refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [open, router]);

  const cut = (app: App) => start(async () => {
    setProblem(await disconnect(app));
    router.refresh();
  });

  return <Dialog open={open} onOpenChange={next => { setOpen(next); setCopied(false); setProblem(''); }}>
    <DialogTrigger render={<Button variant="ghost" size="lg" aria-label="Use in Claude" />}><ClaudeMark /><span className="max-sm:hidden">Use in Claude</span></DialogTrigger>
    <DialogContent className="max-h-[calc(100dvh-2rem)] gap-6 overflow-y-auto rounded-[18px] p-5 sm:max-w-110 sm:p-6">
      <div className="space-y-2">
        <DialogTitle className="flex items-center gap-2.5 text-xl leading-6.5 font-semibold tracking-tight"><ClaudeMark size={22} />{web ? 'Claude is connected' : 'Use Glacier in Claude'}</DialogTitle>
        <DialogDescription className={cn(web && 'flex items-center gap-1.5')}>{web
          ? <><Check size={16} className="shrink-0 text-success" aria-hidden />Since {web.since}.{web.used && ` Last used ${web.used}.`}</>
          : demo ? 'Once you install Glacier, you can ask Claude about your posts, comments and numbers, or have it make changes.'
          : reachable ? 'Ask about your posts, comments and numbers, or make changes, from Claude on any device.'
          : 'Claude Code can use Glacier on this computer. Claude’s website and apps need Glacier on a public address.'}</DialogDescription>
      </div>
      {!web && !demo && reachable && <ol className="space-y-4.5">{STEPS.map(([title, detail], i) => <li key={title} className="flex items-start gap-3.5">
        <span aria-hidden className="grid size-6.5 shrink-0 place-items-center rounded-full bg-muted text-[13px] font-semibold">{i + 1}</span>
        <div className="pt-0.75"><p className="font-[570]">{title}</p><p className="text-muted-foreground">{detail}</p></div>
      </li>)}</ol>}
      {(web || demo) && <div>
        <h3 className="pb-1.5 text-[13px] font-medium text-muted-foreground">Try asking Claude</h3>
        <ul className="divide-y border-t">{QUESTIONS.map(q => <li key={q} className="flex min-h-11 items-center justify-between gap-3">{q}{!demo && <CopyButton text={q} />}</li>)}</ul>
      </div>}
      {(web || demo || reachable) && <div className="flex gap-2.5">
        {web && <Button variant="outline" disabled={busy} onClick={() => cut('web')} className="h-10.5 flex-1 text-[15px] text-destructive hover:text-destructive">Disconnect</Button>}
        {demo ? <Open href={GUIDE}>Install Glacier</Open> : <Open href={web ? 'https://claude.ai/new'
          : `https://claude.ai/customize/connectors?${new URLSearchParams({ modal: 'add-custom-connector', connectorName: 'Glacier', connectorUrl: mcp })}`}>Open Claude</Open>}
      </div>}
      {/* Claude sometimes opens the page without the form, for example after signing in on the way. */}
      {!web && !demo && reachable && <div className="-mt-2 space-y-2">
        <p className="text-muted-foreground">Form didn’t open? In Claude, press <b className="font-medium text-foreground">Add</b>, then <b className="font-medium text-foreground">Add custom connector</b>, and paste this address:</p>
        <p className="flex items-center justify-between gap-2 rounded-[10px] bg-muted py-1.5 pr-1.5 pl-3.5"><span className="min-w-0 wrap-anywhere select-all">{mcp}</span><CopyButton text={mcp} /></p>
      </div>}
      {!demo && <div className="space-y-1 border-t pt-4.5">
        <div className="flex items-center justify-between gap-4">
          <p className="flex items-center gap-2.5"><Terminal size={17} className="shrink-0 text-muted-foreground" aria-hidden />{code ? 'Claude Code is connected' : 'Using Claude Code?'}</p>
          <button type="button" className="font-medium text-primary hover:underline"
            onClick={() => navigator.clipboard.writeText(`claude mcp add --scope user --transport http glacier ${mcp}`).then(() => setCopied(true), () => setProblem("Couldn't copy the command."))}>Copy command</button>
        </div>
        {code && <div className="flex items-center justify-between gap-4 text-muted-foreground"><p>Since {code.since}.{code.used && ` Last used ${code.used}.`}</p>
          <button type="button" disabled={busy} className="font-medium text-destructive hover:underline" onClick={() => cut('code')}>Disconnect</button></div>}
        <p role="status" className="text-muted-foreground empty:hidden">{copied && 'Copied. Run it in your terminal, then type /mcp in Claude Code and choose glacier to sign in.'}</p>
      </div>}
      {problem && <p role="alert" className="text-destructive">{problem}</p>}
    </DialogContent>
  </Dialog>;
}
