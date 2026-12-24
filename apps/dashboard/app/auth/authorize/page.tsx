import { PencilLine, Search } from 'lucide-react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { ClaudeMark } from '../../../components/claude-mark';
import { Logo } from '../../../components/nav';
import { Button, buttonVariants } from '../../../components/ui/button';
import { backToClaude, CLIENTS, readSignIn } from '../../../lib/claude';
import { ADMIN, isDemo, studioNeedsLogin } from '../../../lib/session';
import { publicOrigin } from '../../../lib/studio';
import { cn } from '../../../lib/utils';
import { allow } from '../../claude-actions';

const ACCESS = [
  { icon: Search, title: 'Look things up', detail: 'Posts, videos, comments, analytics and costs' },
  { icon: PencilLine, title: 'Make changes', detail: 'Publish, move and cancel posts, answer comments, make videos and change automation' },
];

/** Where Claude sends the admin to say yes. */
export default function Page({ searchParams }: PageProps<'/auth/authorize'>) {
  return <div className="flex min-h-svh flex-col items-center justify-center gap-6 bg-muted p-4 md:p-10 dark:bg-background">
    <Logo />
    <Suspense><Allow searchParams={searchParams} /></Suspense>
  </div>;
}

const CARD = 'w-full max-w-110 rounded-[18px] border bg-card p-7';

async function Allow({ searchParams }: Pick<PageProps<'/auth/authorize'>, 'searchParams'>) {
  const [params, h] = [await searchParams, await headers()];
  const origin = publicOrigin(h);
  const request = readSignIn(params, origin);
  if (!request || !studioNeedsLogin()) return <div className={cn(CARD, 'space-y-1')}>
    <h1 className="text-xl font-semibold tracking-tight">{request ? 'Google sign-in isn’t set up' : 'This link doesn’t work'}</h1>
    <p className="text-muted-foreground">{request ? 'Glacier needs it to know that it’s you. Set it up, then connect Claude again.' : 'Go back to Claude and connect Glacier again.'}</p>
  </div>;
  const fields = Object.entries(request) as [string, string][];
  if (await isDemo()) redirect(`/auth/login?${new URLSearchParams({ next: `/auth/authorize?${new URLSearchParams(fields)}` })}`);
  const { name, app } = CLIENTS[request.client_id];
  return <>
    <form action={allow} className={cn(CARD, 'space-y-6')}>
      {fields.map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
      <div className="space-y-3.5">
        <ClaudeMark size={32} />
        <div className="space-y-1">
          <h1 className="text-[22px] leading-7 font-semibold tracking-tight">Let {name} use Glacier?</h1>
          <p className="wrap-anywhere text-muted-foreground">You’re signed in as {ADMIN}.</p>
        </div>
      </div>
      <ul className="space-y-4">{ACCESS.map(({ icon: Icon, title, detail }) => <li key={title} className="flex items-start gap-3.5">
        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-tint text-primary"><Icon size={18} /></span>
        <div><p className="font-[570]">{title}</p><p className="text-muted-foreground">{detail}</p></div>
      </li>)}</ul>
      <p className="rounded-[10px] bg-muted px-3.5 py-3">Claude asks you before each change. Keep it that way: it also reads comments from strangers.</p>
      <div className="grid grid-cols-2 gap-2.5">
        <a href={backToClaude(request, origin, { error: 'access_denied' })} className={cn(buttonVariants({ variant: 'outline' }), 'h-10.5 text-[15px]')}>Cancel</a>
        <Button type="submit" className="h-10.5 text-[15px]">Allow</Button>
      </div>
    </form>
    <p className="max-w-110 text-center text-muted-foreground">{app === 'web' ? 'You’ll go back to claude.ai'
      : `You’ll go back to ${new URL(request.redirect_uri).host} on this computer. Only allow this if you just started it in Claude Code.`}</p>
  </>;
}
