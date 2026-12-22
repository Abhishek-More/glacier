import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { Access } from '../../components/access';
import { Empty, Kpis, Panel, Status } from '../../components/bits';
import { Shell } from '../../components/shell';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Progress } from '@/components/ui/progress';
import { costs, type Line } from '../../lib/costs';
import { ago, clock } from '../../lib/format';
import { studioAccess } from '../../lib/studio';

const money = (usd: number | null) => usd == null ? '–' : usd > 0 && usd < 0.01 ? '<$0.01' : `$${usd.toFixed(2)}`;
const names: Record<string, string> = { claude: 'Claude', codex: 'Codex', openai: 'OpenAI API', elevenlabs: 'ElevenLabs', kokoro: 'Kokoro', render: 'Render' };
const tones = { actual: 'success', estimated: 'accent', included: 'neutral', unavailable: 'warning' } as const;
const monthName = (key: string) => new Date(`${key}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const status = (kind: Line['kind']) => <Status tone={tones[kind]}>{kind[0].toUpperCase() + kind.slice(1)}</Status>;

export default function Page({ searchParams }: PageProps<'/costs'>) {
  return <Shell title="Costs" section="/costs"><Costs searchParams={searchParams} /></Shell>;
}

async function Costs({ searchParams }: Pick<PageProps<'/costs'>, 'searchParams'>) {
  if (await studioAccess() !== 'open') return <><Access /><Empty>Sign in to see billing and usage.</Empty></>;
  const { month } = await searchParams;
  const { period, current, history, alerts, runs, usage, electricity, equivalent, subscriptions, inbox, allTime } =
    await costs(typeof month === 'string' ? month : undefined);
  const live = period.key === current;
  const available = period.rows.filter(r => r.usd != null);
  const missing = period.rows.filter(r => r.usd == null);
  return <>
    <Access />
    <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
      <h2 className="text-base font-semibold text-foreground">{monthName(period.key)} · UTC</h2>
      <span>{live ? 'Hourly sync' : <Link href="/costs" className="text-primary">Current month</Link>} · {available.length} of {period.rows.length} sources priced</span>
    </div>
    <Kpis items={[
      { label: 'Tracked spend', value: money(period.spend), note: `${money(period.actual)} actual · ${money(period.estimated)} estimated` },
      live ? { label: 'Month-end forecast', value: money(period.forecast), note: 'Connected sources only' }
        : { label: 'Videos rendered', value: String(period.rendered), note: `${period.failed} failed runs` },
      { label: 'Per rendered video', value: money(period.perVideo), note: `${period.rendered} rendered · ${period.failed} failed runs` },
      { label: 'AI equivalent', value: money(equivalent), note: 'Not added to spend' },
    ]} />
    {alerts.length > 0 && <ul className="rounded-xl bg-warning/10 px-5 py-3 text-warning">{alerts.map(a => <li key={a}>{a}</li>)}</ul>}
    <Panel title="Provider costs" action={<span className="text-xs">USD</span>}>
      {available.map(row => <div key={row.provider} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 border-b px-5 py-4 sm:grid-cols-[1fr_auto_98px]">
        <div className="min-w-0"><p className="font-semibold">{row.label}</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{row.detail}{row.synced && ` · Updated ${ago(row.synced)}`}</p>
          {row.percent != null && <div className="mt-2 max-w-60"><Progress value={Math.min(100, row.percent)} /></div>}
        </div>
        <div className="col-start-1 row-start-2 sm:col-start-auto sm:row-start-auto">{status(row.kind)}</div>
        <span className="text-right text-base font-semibold tabular-nums">{money(row.usd)}</span>
      </div>)}
      {!available.length && <Empty>No priced sources for this month.</Empty>}
      {missing.length > 0 && <Collapsible className="border-b px-5 py-3">
        <CollapsibleTrigger className="group flex cursor-pointer items-center gap-1.5 text-left text-muted-foreground">
          <ChevronDown aria-hidden className="size-4 shrink-0 -rotate-90 transition-transform group-data-panel-open:rotate-0" />
          Unavailable ({missing.length}): {missing.map(r => r.label).join(', ')}
        </CollapsibleTrigger>
        <CollapsibleContent>
          {missing.map(r => <p key={r.provider} className="mt-2 text-sm"><strong>{r.label}</strong> · {r.detail}</p>)}
        </CollapsibleContent>
      </Collapsible>}
      <p className="px-5 py-3 text-xs leading-5 text-muted-foreground">Partial totals. Estimates use Glacier’s Railway resource usage before workspace credits and ElevenLabs’ next monthly invoice until a paid receipt arrives. Missing data is not zero. {inbox}</p>
    </Panel>
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <Panel title="Generation usage">
        {usage.length === 0 && <Empty>No metered calls yet. Earlier videos have no recorded token usage.</Empty>}
        {usage.map(u => <div key={`${u.provider}:${u.model}`} className="flex items-center justify-between gap-3 border-b px-5 py-3">
          <div><p className="font-medium">{names[u.provider]} · {u.calls} {u.calls === 1 ? 'call' : 'calls'}</p>
            <p className="text-xs text-muted-foreground">{u.model} {u.tokens != null && `${u.tokens.toLocaleString('en-US')} tokens · ${u.priced}/${u.calls} priced`}</p></div>
          <div className="text-right text-sm tabular-nums">{u.seconds != null ? clock(u.seconds) : u.provider === 'elevenlabs' ? `${u.credits ?? '–'} credits` : `${money(u.equivalent)} equivalent`}</div>
        </div>)}
        {electricity != null && <p className="border-b px-5 py-3 text-sm">Render power estimate: {money(electricity)} · 65 W at $0.17/kWh, excluded from spend.</p>}
        <div className="flex items-center gap-3 px-5 py-3 text-xs text-muted-foreground">{status('included')} Claude and Codex use shared plans. Only reported calls count toward AI equivalent.</div>
        {subscriptions.map(s => <p key={s.provider} className="px-5 pb-3 text-sm">{names[s.provider]} plan receipt: {money(s.usd)} · shared, excluded</p>)}
      </Panel>
      <Panel title="Monthly history" action={<span className="text-xs">{money(allTime)} tracked all time</span>}>
        {history.map(h => <Link href={`/costs?month=${h.key}`} key={h.key} aria-current={h.key === period.key ? 'page' : undefined}
          className="flex items-center justify-between gap-3 border-b px-5 py-3 last:border-0 hover:bg-muted/50 aria-current:bg-primary/10">
          <span className="font-medium">{monthName(h.key)}</span><span className="text-xs text-muted-foreground">{h.rendered} rendered</span>
          <span className="font-semibold tabular-nums">{money(h.spend)}</span></Link>)}
      </Panel>
    </div>
    {runs.length > 0 && <Panel title="Recent metered videos" action={<span className="text-xs">Includes retries</span>}>
      {runs.map(run => <Link key={run.id} href={`/videos/${run.id}`} className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3 last:border-0 hover:bg-muted/50">
        <div className="min-w-0"><p className="truncate font-medium">{run.title}</p><p className="text-xs text-muted-foreground">{run.brand} · {run.status}</p></div>
        <p className="text-sm tabular-nums">{money(run.equivalent)} AI equivalent · {run.credits ?? '–'} credits · {run.seconds == null ? '–' : clock(run.seconds)} render</p>
      </Link>)}
    </Panel>}
  </>;
}
