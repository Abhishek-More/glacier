'use client';

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export const TICK = { fill: 'var(--muted-foreground)', fontSize: 12 };
export const TOOLTIP = { borderRadius: 10, borderColor: 'var(--border)', background: 'var(--popover)' };

/** How much of the audience is still watching through the video. */
export function RetentionChart({ curve }: { curve: number[] }) {
  const last = curve.length - 1;
  const data = curve.map((value, i) => ({ at: Math.round(100 * i / last), value }));
  return <div role="img" aria-label={`Viewers still watching: ${curve[Math.round(last / 2)]}% halfway and ${curve[last]}% at the end`} className="h-52">
    <ResponsiveContainer>
      <LineChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
        <XAxis dataKey="at" type="number" domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={v => `${v}%`} tickLine={false} axisLine={false} tick={TICK} tickMargin={10} />
        <YAxis tickFormatter={v => `${v}%`} tickLine={false} axisLine={false} width={45} tick={TICK} domain={[0, 'auto']} />
        {/* Above it, people watched the same part again. */}
        <ReferenceLine y={100} stroke="var(--border)" />
        <Tooltip labelFormatter={at => `${at}% through the video`} formatter={v => `${v}% watching`} contentStyle={TOOLTIP} />
        <Line name="This post" dataKey="value" stroke="var(--chart-1)" strokeWidth={2} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  </div>;
}
