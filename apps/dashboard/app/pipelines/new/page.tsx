import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { Panel, Status } from '../../../components/bits';
import { Refresh } from '../../../components/client';
import { Shell } from '../../../components/shell';
import { Button } from '@/components/ui/button';
import { studioAccess, studioData, studioNeedsLogin } from '../../../lib/studio';
import { lockStudio } from './actions';
import { Drafts, RequestForm, SignIn } from './studio';

export default function Page() {
  return <Shell title="New pipeline" section="/pipelines"><Studio /></Shell>;
}

const back = (
  <Link href="/pipelines" className="-mt-3 flex w-fit items-center gap-1.5 font-medium text-muted-foreground hover:text-primary">
    <ArrowLeft size={15} aria-hidden /> Pipelines
  </Link>
);

async function Studio() {
  const access = await studioAccess();
  if (access === 'disabled') return <>{back}<Panel title="Script studio is off">
    <div className="flex flex-col gap-3 px-5 py-5 text-muted-foreground">
      <p>Writing scripts from the dashboard needs Google sign-in and a writable database. Until then this page is read-only and the automatic schedule keeps running as usual.</p>
      <p>To turn it on, set <code className="rounded bg-muted px-1.5 font-mono text-xs text-foreground">GOOGLE_CLIENT_ID</code>, <code className="rounded bg-muted px-1.5 font-mono text-xs text-foreground">GOOGLE_CLIENT_SECRET</code> and <code className="rounded bg-muted px-1.5 font-mono text-xs text-foreground">AUTH_SECRET</code> in the dashboard environment and redeploy.</p>
    </div>
  </Panel></>;
  if (access === 'locked') return <>{back}<Panel title="Sign in to use the script studio" className="w-full max-w-md"><SignIn /></Panel></>;

  const { tips, drafts, online } = await studioData();
  const queued = drafts.filter(d => d.video_id ? d.video_status === 'generating' && d.video_stage === 'Queued' : !d.started_at && !d.error && !d.narration);
  const busy = drafts.some(d => (!d.error && !d.narration) || (d.video_id && d.video_status === 'generating'));
  return (
    <>
      <Refresh active={busy} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        {back}
        {studioNeedsLogin() && (
          <form action={lockStudio}><Button type="submit" variant="ghost" className="text-muted-foreground">Sign out</Button></form>
        )}
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
        <div className="flex flex-col gap-5">
          <Panel title="Request a script"><RequestForm tips={tips} /></Panel>
          <Panel title="Studio worker" action={<Status tone={online ? 'success' : 'warning'}>{online ? 'Online' : 'Offline'}</Status>}>
            <div className="flex flex-col gap-1.5 px-5 py-4 text-muted-foreground">
              <p>Requests start immediately when the worker is free. Otherwise they wait for the current job to finish.</p>
              <p>{queued.length ? `${queued.length} queued` : 'Nothing queued.'}</p>
            </div>
          </Panel>
        </div>
        <Panel title="Scripts" action={drafts.length ? `${drafts.length} total` : undefined}><Drafts drafts={drafts} /></Panel>
      </div>
    </>
  );
}
