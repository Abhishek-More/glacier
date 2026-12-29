'use client';

import { ArrowUpRight, Check, Monitor, Sparkles, Terminal } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition, type ReactNode } from 'react';
import { AppBubbles, ChatGPTMark, ClaudeMark } from '../components/app-marks';
import { CopyButton } from '../components/client';
import { Button, buttonVariants } from '../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '../components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import type { App } from '../lib/mcp-access';
import { cn } from '../lib/utils';
import { disconnect } from './connect-actions';

/** Dates are already written out for the page. */
export type Connection = { ids: string[]; name: string; since: string; used: string | null };
const TITLE = 'Use Glacier in your AI app';
const KNOWN: Record<App, true> = { claude: true, 'claude-code': true, chatgpt: true };
const QUESTIONS = ['What’s going out tomorrow?', 'Which account grew the most this month?', 'Go through my comments with me'];
const GUIDE = 'https://github.com/Abhishek-More/glacier#use-it-from-claude-chatgpt-or-another-ai-app';
const PANEL = 'flex min-w-0 flex-col gap-4 pt-4 sm:gap-6';
const WIDE = 'flex-1 max-md:h-10';
/** The usual gray of an active tab barely shows on a dark dialog. */
const TAB = 'flex-1 data-active:bg-accent max-md:h-10';

const Open = ({ href, children }: { href: string; children: string }) => <a href={href} target="_blank" rel="noreferrer"
  className={cn(buttonVariants({ size: 'lg' }), WIDE)}>{children}<ArrowUpRight aria-hidden /></a>;

const Address = ({ mcp }: { mcp: string }) => <div className="flex items-center justify-between gap-2 rounded-md border border-input py-1 pr-1 pl-3 text-foreground">
  <span className="min-w-0 wrap-anywhere select-all">{mcp}</span><CopyButton text={mcp} /></div>;

/** Phones show the titles alone, to keep the window short. */
const Steps = ({ steps }: { steps: [title: string, detail: string, extra?: ReactNode][] }) => <ol className="space-y-2.5 sm:space-y-4">{steps.map(([title, detail, extra], i) => <li key={title} className="flex items-start gap-3">
  <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-sm bg-accent text-xs font-medium">{i + 1}</span>
  <div className="min-w-0 flex-1 md:pt-px"><p className="font-medium">{title}</p><p className="text-muted-foreground empty:hidden max-sm:hidden">{detail}</p>{extra && <div className="pt-2">{extra}</div>}</div>
</li>)}</ol>;

const Questions = ({ copy }: { copy: boolean }) => <div className={cn(copy && 'max-sm:hidden')}>
  <h3 className="pb-1.5 text-xs font-medium text-muted-foreground">Try asking</h3>
  <ul className="divide-y border-t">{QUESTIONS.map(q => <li key={q} className="flex min-h-10 items-center justify-between gap-3 sm:min-h-11">{q}{copy && <CopyButton text={q} />}</li>)}</ul>
</div>;

const when = ({ since, used }: Connection) => `Since ${since}.${used ? ` Last used ${used}.` : ''}`;

/** An app that has access, on one line, and how to end it. */
const Row = ({ app, busy, onDisconnect }: { app: Connection; busy: boolean; onDisconnect: () => void }) => <div className="flex items-center justify-between gap-4 text-muted-foreground"><p>{when(app)}</p>
  <button type="button" disabled={busy} aria-label={`Disconnect ${app.name}`} className="shrink-0 font-medium text-destructive hover:underline" onClick={onDisconnect}>Disconnect</button></div>;

/** An app that has access: when it used it, what to ask, and how to end it. */
const Connected = ({ connection, name, href, busy, onDisconnect }: { connection: Connection; name: string; href: string; busy: boolean; onDisconnect: () => void }) => <>
  <p className="flex items-start gap-2"><Check size={16} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden />
    <span><span className="font-medium">{name} is connected</span><span className="block text-muted-foreground">{when(connection)}</span></span></p>
  <Questions copy />
  <div className="flex gap-2.5">
    <Button variant="outline" size="lg" disabled={busy} onClick={onDisconnect} className={cn(WIDE, 'text-destructive hover:text-destructive')}>Disconnect</Button>
    <Open href={href}>{`Open ${name}`}</Open>
  </div>
</>;

/** Connects AI apps, or shows which are. `mcp` is this Glacier's own address for them; `apps` is keyed by App, or by id for apps Glacier doesn't know. */
export function ConnectApps({ mcp, demo, apps }: { mcp: string; demo: boolean; apps: Record<string, Connection | undefined> }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, start] = useTransition();
  // Websites have to reach it. Programs such as Claude Code run on this computer.
  const reachable = mcp.startsWith('https:');
  const { claude, chatgpt, 'claude-code': code } = apps;
  const others = Object.entries(apps).filter(([key]) => !Object.hasOwn(KNOWN, key)).map(([, app]) => app!);

  // Allowing happens in another tab, so look again on the way back.
  useEffect(() => {
    if (!open) return;
    const refresh = () => router.refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [open, router]);

  const cut = ({ ids }: Connection) => start(async () => {
    setProblem(await disconnect(ids));
    router.refresh();
  });
  const pasteIt = <><p className="text-muted-foreground">In Claude, press <b className="font-medium text-foreground">Add</b>, then <b className="font-medium text-foreground">Add custom connector</b>, and paste this address:</p><Address mcp={mcp} /></>;

  return <Dialog open={open} onOpenChange={next => { setOpen(next); setCopied(false); setProblem(''); }}>
    <DialogTrigger render={<Button variant="ghost" className="max-md:h-9" aria-label={TITLE} title={TITLE} />}><AppBubbles /></DialogTrigger>
    <DialogContent className="max-h-[calc(100dvh-2rem)] gap-4 overflow-y-auto sm:max-w-110 sm:gap-5 sm:p-5">
      <div className="space-y-2">
        <DialogTitle className="pr-8 font-semibold">{TITLE}</DialogTitle>
        <DialogDescription className={cn(!demo && 'max-sm:sr-only')}>{demo ? 'Once you install Glacier, you can ask your AI app about your posts, comments and numbers, or have it make changes.'
          : 'Ask about your posts, comments and numbers, or make changes, without opening Glacier.'}</DialogDescription>
      </div>
      {demo ? <><Questions copy={false} /><div className="flex"><Open href={GUIDE}>Install Glacier</Open></div></>
        : <Tabs defaultValue={claude ? 'claude' : chatgpt ? 'chatgpt' : others.length ? 'other' : 'claude'} className="min-w-0 gap-0">
          <TabsList className="w-full">
            <TabsTrigger value="claude" className={TAB}><ClaudeMark />Claude</TabsTrigger>
            <TabsTrigger value="chatgpt" className={TAB}><ChatGPTMark />ChatGPT</TabsTrigger>
            <TabsTrigger value="other" className={TAB}><Sparkles className="size-4 text-primary" aria-hidden />Other</TabsTrigger>
          </TabsList>

          <TabsContent value="claude" className={PANEL}>
            {claude ? <Connected connection={claude} name="Claude" href="https://claude.ai/new" busy={busy} onDisconnect={() => cut(claude)} />
              : !reachable ? <p className="text-muted-foreground">Claude Code can use Glacier on this computer. Claude’s website and apps need Glacier on a public address.</p>
              : <>
                <Steps steps={[
                  ['Open Claude', 'Glacier’s name and address are already filled in.'],
                  ['Click Add, then Connect', 'Claude sends you back here.'],
                  ['Click Allow', 'That’s it. There’s no password or key to copy.'],
                ]} />
                <div className="flex"><Open href={`https://claude.ai/customize/connectors?${new URLSearchParams({ modal: 'add-custom-connector', connectorName: 'Glacier', connectorUrl: mcp })}`}>Open Claude</Open></div>
                {/* Claude sometimes opens the page without the form, for example after signing in on the way. */}
                <div className="-mt-2 space-y-2 max-sm:hidden"><p className="font-medium">Form didn’t open?</p>{pasteIt}</div>
                <details className="sm:hidden"><summary className="cursor-pointer font-medium text-primary">Form didn’t open?</summary><div className="space-y-2 pt-2">{pasteIt}</div></details>
              </>}
            {/* Nobody runs it on a phone, but it can be disconnected from one. */}
            <div className={cn('space-y-1 border-t pt-4 sm:pt-4.5', !code && reachable && 'max-sm:hidden')}>
              <div className="flex items-center justify-between gap-4">
                <p className="flex items-center gap-2.5"><Terminal size={16} className="shrink-0 text-muted-foreground" aria-hidden />{code ? 'Claude Code is connected' : 'Using Claude Code?'}</p>
                <button type="button" className={cn('font-medium text-primary hover:underline', reachable && 'max-sm:hidden')}
                  onClick={() => navigator.clipboard.writeText(`claude mcp add --scope user --transport http glacier ${mcp}`).then(() => setCopied(true), () => setProblem("Couldn't copy the command."))}>Copy command</button>
              </div>
              {code && <Row app={code} busy={busy} onDisconnect={() => cut(code)} />}
              <p role="status" className="text-muted-foreground empty:hidden">{copied && 'Copied. Run it in your terminal, then type /mcp in Claude Code and choose glacier to sign in.'}</p>
            </div>
          </TabsContent>

          <TabsContent value="chatgpt" className={PANEL}>
            {chatgpt ? <Connected connection={chatgpt} name="ChatGPT" href="https://chatgpt.com/" busy={busy} onDisconnect={() => cut(chatgpt)} />
              : !reachable ? <p className="text-muted-foreground">ChatGPT needs Glacier on a public address.</p>
              : <>
                <p className="flex items-start gap-3 sm:hidden"><Monitor size={16} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden />
                  <span><span className="font-medium">Set this up on a computer</span><span className="block text-muted-foreground">ChatGPT can’t add Glacier on a phone. Open Glacier on a computer and press this button there.</span></span></p>
                <div className="space-y-6 max-sm:hidden">
                  <Steps steps={[
                    ['Open ChatGPT’s plugins', 'On a computer. Press +, then Add custom MCP server.'],
                    ['Name it Glacier and paste this address', '', <Address key="address" mcp={mcp} />],
                    ['Choose OAuth, then Create as a plugin', 'ChatGPT asks you to accept a warning first.'],
                    ['Install it, then click Allow', 'ChatGPT sends you back here for that.'],
                  ]} />
                  <div className="flex"><Open href="https://chatgpt.com/plugins">Open ChatGPT</Open></div>
                  <p className="-mt-2 text-muted-foreground">No Add custom MCP server? OpenAI only promises it on Business, Enterprise and Edu plans, and a workspace admin may have to add it.</p>
                </div>
              </>}
            <p className={cn('rounded-lg border border-input px-3 py-2.5', !chatgpt && 'max-sm:hidden')}>In ChatGPT’s settings, set Glacier’s permission to <b className="font-medium">Allow read-only tools</b>. Otherwise it may make some changes without asking you.</p>
          </TabsContent>

          <TabsContent value="other" className={PANEL}>
            <div className="space-y-2.5"><p className="text-muted-foreground">Paste this MCP address into your app:</p><Address mcp={mcp} /></div>
            {others.length > 0 && <ul aria-label="Connected apps" className="divide-y border-t max-sm:max-h-44 max-sm:overflow-y-auto">{others.map(app => <li key={app.ids[0]} className="py-3 last:pb-0">
              <p className="truncate font-medium">{app.name}</p><Row app={app} busy={busy} onDisconnect={() => cut(app)} /></li>)}</ul>}
          </TabsContent>
        </Tabs>}
      {problem && <p role="alert" className="text-destructive">{problem}</p>}
    </DialogContent>
  </Dialog>;
}
