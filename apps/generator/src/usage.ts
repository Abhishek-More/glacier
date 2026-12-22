import type postgres from 'postgres';

/** One provider invocation. Tokens: input counts every prompt token (cached included), cached is the cache-read subset. */
export type Usage = {
  provider: 'claude' | 'codex' | 'openai' | 'elevenlabs' | 'kokoro' | 'render';
  model?: string | null;
  input_tokens?: number | null;
  cached_tokens?: number | null;
  output_tokens?: number | null;
  equivalent_usd?: number | null;
  credits?: number | null;
  seconds?: number | null;
};
export type Meter = (usage: Usage) => void;

/** Rows for a video, or for a studio draft (script_requests.video_id links it to the video it becomes). */
export function meter(sql: postgres.Sql, link: { video_id: string } | { script_request_id: string }): Meter {
  return usage => {
    if (usage.provider === 'render' && process.env.RAILWAY_SERVICE_ID) usage.model = 'Railway';
    const row = Object.fromEntries(Object.entries({ ...link, ...usage }).filter(([, value]) => value != null));
    // Fire and forget: metering never fails or slows generation. sql.end() still waits for the write.
    sql`insert into generation_usage ${sql(row)}`.catch(error => console.warn('usage write failed:', String(error)));
  };
}
