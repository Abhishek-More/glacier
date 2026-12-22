import { Plus } from 'lucide-react';
import Link from 'next/link';
import { Empty, Kpis, Panel, VideoStatus, elapsed, isStalled } from '../../components/bits';
import { LocalTime, Refresh } from '../../components/client';
import { Shell } from '../../components/shell';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { recentVideos } from '../../lib/data';
import { clock } from '../../lib/format';
import { recentReleases } from '../../lib/postiz';

export default function Page() {
  return <Shell title="Pipelines" section="/pipelines"><Pipelines /></Shell>;
}

async function Pipelines() {
  const released = await recentReleases();
  const runs = await recentVideos(100, released.map(p => p.id));
  const dayAgo = Date.now() - 86_400_000;
  const running = runs.filter(v => v.status === 'generating');
  const recent = (status: string) => runs.filter(v => v.status === status && v.updated_at.getTime() > dayAgo).length;
  return (
    <>
      <Refresh active={running.length > 0} />
      <Kpis items={[
        { label: 'Running', value: String(running.length), tone: running.length ? 'accent' : undefined },
        { label: 'Stalled', value: String(running.filter(isStalled).length), note: '10 min idle · 20 min queued' },
        { label: 'Failed', value: String(recent('failed')), note: 'Last 24 hours' },
        { label: 'Rendered', value: String(runs.filter(v => v.rendered_at && v.rendered_at.getTime() > dayAgo).length), note: `Last 24 hours · ${recent('scheduled')} scheduled` },
      ]} />
      <Panel title="Runs" action={
        <Button nativeButton={false} render={<Link href="/pipelines/new" />}>
          <Plus aria-hidden />New pipeline
        </Button>
      }>
        {runs.length ? (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent [&_th]:text-muted-foreground [&_th:first-child]:pl-5 [&_th:last-child]:pr-5">
                <TableHead>Video</TableHead><TableHead>Run</TableHead><TableHead>Stage</TableHead>
                <TableHead className="w-44">Progress</TableHead><TableHead className="text-right">Elapsed</TableHead><TableHead>Started</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {runs.map(v => (
                <TableRow key={v.id} className="[&_td]:py-3 [&_td:first-child]:pl-5 [&_td:last-child]:pr-5">
                  <TableCell className="max-w-80">
                    <Link href={`/videos/${v.id}`} className="block truncate font-[570] hover:text-primary">{v.title ?? v.tip}</Link>
                    <span className="block truncate text-muted-foreground">{v.niche}</span>
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">#{v.id.slice(0, 8)}</TableCell>
                  <TableCell><VideoStatus video={v} /></TableCell>
                  <TableCell>
                    {v.progress == null ? <span className="text-muted-foreground">–</span> : (
                      <span className="flex items-center gap-3"><Progress value={v.progress} className="flex-1" /><span className="w-9 text-right font-mono text-xs">{v.progress}%</span></span>
                    )}
                  </TableCell>
                  <TableCell className="text-right font-mono">{clock(elapsed(v))}</TableCell>
                  <TableCell className="text-muted-foreground"><LocalTime value={v.created_at} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : <Empty>No runs yet. Start a new pipeline to write scripts and choose which ones to render.</Empty>}
      </Panel>
    </>
  );
}
