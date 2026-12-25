import { PencilLine, Search, Sparkles } from 'lucide-react';
import { io } from 'next/cache';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { ChatGPTMark, ClaudeMark } from '../../../components/app-marks';
import { Logo } from '../../../components/nav';
import { Button, buttonVariants } from '../../../components/ui/button';
import { backToApp, findClient, readSignIn } from '../../../lib/mcp-access';
import { owner } from '../../../lib/data';
import { signedIn, studioNeedsLogin } from '../../../lib/session';
import { publicOrigin } from '../../../lib/studio';
import { cn } from '../../../lib/utils';
import { allow } from '../../connect-actions';

const ACCESS = [
  { icon: Search, title: 'Look things up', detail: 'Posts, videos, comments, analytics and costs' },
  { icon: PencilLine, title: 'Make changes', detail: 'Publish, move and cancel posts, answer comments, make videos and change automation' },
];

/** Where an AI app sends someone to say yes. */
export default function Page({ searchParams }: PageProps<'/auth/authorize'>) {
  return <div className="flex min-h-svh flex-col items-center justify-center gap-6 bg-muted p-4 md:p-10 dark:bg-background">
    <Logo />
    <Suspense><Allow searchParams={searchParams} /></Suspense>
  </div>;
}

const CARD = 'w-full max-w-110 rounded-[18px] border bg-card p-5 sm:p-7';

const Refused = ({ title, children }: { title: string; children: string }) => <div className={cn(CARD, 'space-y-1')}>
  <h1 className="text-xl font-semibold tracking-tight">{title}</h1><p className="text-muted-foreground">{children}</p></div>;

/** Where the answer goes, in words. */
function destination(uri: string) {
  const url = new URL(uri);
  if (url.protocol === 'https:') return url.host;
  return url.protocol === 'http:' ? `${url.host} on this computer` : `the app that opens ${url.protocol}// links`;
}

async function Allow({ searchParams }: Pick<PageProps<'/auth/authorize'>, 'searchParams'>) {
  await io(); // Checking a session reads the clock.
  const [params, h] = [await searchParams, await headers()];
  const origin = publicOrigin(h);
  const request = readSignIn(params, origin);
  const broken = <Refused title="This link doesn’t work">Go back to the app you came from and connect Glacier again.</Refused>;
  if (!request) return broken;
  if (!studioNeedsLogin()) return <Refused title="Google sign-in isn’t set up">Glacier needs it to know that it’s you. Set it up, then connect again.</Refused>;
  const fields = Object.entries(request) as [string, string][];
  const workspace = await signedIn();
  if (!workspace) redirect(`/auth/login?${new URLSearchParams({ next: `/auth/authorize?${new URLSearchParams(fields)}` })}`);
  const client = await findClient(request);
  if (!client) return broken;
  const { name, app } = client;
  const back = destination(request.redirect_uri);
  return <>
    <form action={allow} className={cn(CARD, 'space-y-5 sm:space-y-6')}>
      <input type="hidden" name="workspace" value={workspace} />
      {fields.map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
      <div className="space-y-3.5">
        {app === 'chatgpt' ? <ChatGPTMark size={32} /> : app ? <ClaudeMark size={32} /> : <Sparkles size={32} className="text-primary" aria-hidden />}
        <div className="space-y-1">
          <h1 className="text-[22px] leading-7 font-semibold tracking-tight">Let {app ? name : 'this app'} use Glacier?</h1>
          <p className="wrap-anywhere text-muted-foreground">You’re signed in as {await owner()}.</p>
        </div>
      </div>
      <ul className="space-y-4">{ACCESS.map(({ icon: Icon, title, detail }) => <li key={title} className="flex items-start gap-3.5">
        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-tint text-primary"><Icon size={18} /></span>
        <div><p className="font-[570]">{title}</p><p className="text-muted-foreground">{detail}</p></div>
      </li>)}</ul>
      {/* Its name is whatever it says it is, so where the answer goes matters more. */}
      {!app && <div className="space-y-1 rounded-[10px] bg-warning/10 px-3.5 py-3 wrap-anywhere">
        <p className="font-[570]">Glacier doesn’t know this app</p>
        <p>It calls itself “{name}” and returns to {back}. Any app can use any name. Only allow it if you just started this yourself.</p>
      </div>}
      <p className="rounded-[10px] bg-muted px-3.5 py-3">{app === 'chatgpt' ? 'Set Glacier’s permission in ChatGPT to Allow read-only tools, so it asks you before each change. It also reads comments from strangers.'
        : app ? 'Claude asks you before each change. Keep it that way: it also reads comments from strangers.'
        : 'Set it to ask you before each change. It also reads comments from strangers.'}</p>
      <div className="grid grid-cols-2 gap-2.5">
        <a href={backToApp(request, origin, { error: 'access_denied' })} className={cn(buttonVariants({ variant: 'outline' }), 'h-10.5 text-[15px]')}>Cancel</a>
        <Button type="submit" className="h-10.5 text-[15px]">Allow</Button>
      </div>
    </form>
    <p className="max-w-110 text-center wrap-anywhere text-muted-foreground">You’ll go back to {back}{app === 'claude-code' && '. Only allow this if you just started it in Claude Code'}</p>
  </>;
}
