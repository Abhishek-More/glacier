'use client';

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export type Curve = { id: string; name: string; color: string; values: number[] };
export const CURVE_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)'];
export const TICK = { fill: 'var(--muted-foreground)', fontSize: 12 };
export const TOOLTIP = { borderRadius: 10, borderColor: 'var(--border)', background: 'var(--popover)' };

/** How much of the audience is still watching through the video. Videos of different lengths line up by share, not by second. */
export function RetentionChart({ curves }: { curves: Curve[] }) {
  if (!curves.length) return null;
  const last = curves[0].values.length - 1;
  const data = curves[0].values.map((_, i) => ({ at: Math.round(100 * i / last), values: curves.map(c => c.values[i]) }));
  const label = `Viewers still watching: ${curves.map(c => `${c.name}, ${c.values[Math.round(last / 2)]}% halfway and ${c.values[last]}% at the end`).join('; ')}`;
  return <figure>
    <div role="img" aria-label={label} className="h-52">
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
          <XAxis dataKey="at" type="number" domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={v => `${v}%`} tickLine={false} axisLine={false} tick={TICK} tickMargin={10} />
          <YAxis tickFormatter={v => `${v}%`} tickLine={false} axisLine={false} width={45} tick={TICK} domain={[0, 'auto']} />
          {/* Above it, people watched the same part again. */}
          <ReferenceLine y={100} stroke="var(--border)" />
          <Tooltip labelFormatter={at => `${at}% through the video`} formatter={v => `${v}% watching`} contentStyle={TOOLTIP} />
          {curves.map((c, i) => <Line key={c.id} name={c.name} dataKey={`values.${i}`} stroke={c.color} strokeWidth={2} dot={false} isAnimationActive={false} />)}
        </LineChart>
      </ResponsiveContainer>
    </div>
    {curves.length > 1 && <figcaption className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[13px]">
      {curves.map(c => <span key={c.id} className="flex min-w-0 items-center gap-2">
        <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: c.color }} /><span className="max-w-64 truncate" title={c.name}>{c.name}</span>
      </span>)}
    </figcaption>}
  </figure>;
}
