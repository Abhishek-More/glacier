'use client';

import { Analytics } from '@vercel/analytics/next';

/** Counts page views. Query strings stay out: they hold sign-in state, chat ids and post ids. */
export function WebAnalytics() {
  return <Analytics beforeSend={event => ({ ...event, url: event.url.split(/[?#]/)[0] })} />;
}
