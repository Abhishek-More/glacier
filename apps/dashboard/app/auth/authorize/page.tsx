import { eq } from '@glacier/database';
import { members } from '@glacier/database/schema';
import { PencilLine, Search, Sparkles } from 'lucide-react';
import { io } from 'next/cache';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { ChatGPTMark, ClaudeMark } from '../../../components/app-marks';
import { Loading } from '../../../components/loading';
import { Logo } from '../../../components/nav';
import { Button } from '../../../components/ui/button';
import { appRequest, auth, signedQuery, studioNeedsLogin } from '../../../lib/auth';
import { appName, knownApp } from '../../../lib/mcp-access';
import { read } from '../../../lib/data';
import { session, type Role } from '../../../lib/session';
import { cn } from '../../../lib/utils';
import { allow, refuse } from '../../connect-actions';

const LOOK = { icon: Search, title: 'Look things up', detail: 'Posts, videos, comments, analytics and costs' };
const CHANGE = { icon: PencilLine, title: 'Make changes', detail: 'Publish, edit and cancel posts, answer comments, and change brands, tags and settings' };
/** An app can do what the person who allows it can. */
const ACCESS: Record<Role, (typeof LOOK)[]> = {
  viewer: [LOOK], contributor: [LOOK, { ...CHANGE, title: 'Write drafts', detail: 'An editor or the owner approves them before they go out' }],
  editor: [LOOK, CHANGE], owner: [LOOK, CHANGE],
};

/** Where an AI app sends someone to say yes. */
export default function Page({ searchParams }: PageProps<'/auth/authorize'>) {
  return <div className="flex min-h-svh flex-col items-center justify-center gap-6 p-4 md:p-10">
    <Logo />
    <Suspense fallback={<Loading className="flex-none" />}><Allow searchParams={searchParams} /></Suspense>
  </div>;
}

const CARD = 'w-full max-w-110 rounded-lg border bg-card p-5 sm:p-6';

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
  const broken = <Refused title="This link doesn’t work">Go back to the app you came from and connect Glacier again.</Refused>;
  if (!studioNeedsLogin()) return <Refused title="Google sign-in isn’t set up">Glacier needs it to know that it’s you. Set it up, then connect again.</Refused>;
  // Better Auth sent the browser here, with the app's request signed.
  const query = signedQuery(new URLSearchParams(Object.entries(await searchParams).flatMap(([key, value]) => [value ?? []].flat().map(one => [key, one]))));
  const request = await appRequest(query);
  if (!query || !request) return broken;
  const who = await session();
  if (!who?.member) redirect(`/auth/login?${query}`);
  const id = request.get('client_id')!;
  const client = await auth().api.getOAuthClientPublic({ query: { client_id: id }, headers: await headers() }).catch(() => null);
  if (!client) return broken;
  const { name, app } = knownApp(id) ?? { name: appName(client.client_name), app: null };
  const { member, role } = who;
  const [me] = await read(tx => tx.select({ email: members.email }).from(members).where(eq(members.id, member)));
  const back = destination(request.get('redirect_uri')!);
  return <>
    <form action={allow} className={cn(CARD, 'space-y-5 sm:space-y-6')}>
      <input type="hidden" name="member" value={member} />
      <input type="hidden" name="query" value={query} />
      <div className="space-y-3.5">
        {app === 'chatgpt' ? <ChatGPTMark size={32} /> : app ? <ClaudeMark size={32} /> : <Sparkles size={32} className="text-muted-foreground" aria-hidden />}
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight">Let {app ? name : 'this app'} use Glacier?</h1>
          <p className="wrap-anywhere text-muted-foreground">You’re signed in as {me.email}.</p>
        </div>
      </div>
      <ul className="space-y-4">{ACCESS[role].map(({ icon: Icon, title, detail }) => <li key={title} className="flex items-start gap-3">
        <Icon size={16} className="mt-px shrink-0 text-muted-foreground" aria-hidden />
        <div><p className="font-medium">{title}</p><p className="text-muted-foreground">{detail}</p></div>
      </li>)}</ul>
      {/* Its name is whatever it says it is, so where the answer goes matters more. */}
      {!app && <div className="space-y-1 rounded-lg bg-warning/10 px-3.5 py-3 wrap-anywhere">
        <p className="font-medium">Glacier doesn’t know this app</p>
        <p>It calls itself “{name}” and returns to {back}. Any app can use any name. Only allow it if you just started this yourself.</p>
      </div>}
      <p className="rounded-lg bg-muted px-3.5 py-3">{app === 'chatgpt' ? 'Set Glacier’s permission in ChatGPT to Allow read-only tools, so it asks you before each change. It also reads comments from strangers.'
        : app ? 'In Manual mode, Claude asks you before each change. In Auto mode it may not. It also reads comments from strangers.'
        : 'Set it to ask you before each change. It also reads comments from strangers.'}</p>
      <div className="grid grid-cols-2 gap-2.5">
        <Button type="submit" variant="outline" size="lg" formAction={refuse}>Cancel</Button>
        <Button type="submit" size="lg">Allow</Button>
      </div>
    </form>
    <p className="max-w-110 text-center wrap-anywhere text-muted-foreground">You’ll go back to {back}{app === 'claude-code' && '. Only allow this if you just started it in Claude Code'}</p>
  </>;
}
