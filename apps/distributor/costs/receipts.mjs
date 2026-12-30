import { cost_receipts } from '@glacier/database/schema';

// Only trusted senders in the dedicated billing inbox. Keep the amount and invoice number, not the message.
export function receipt(email, senders) {
  if (email.authentication?.dmarc !== 'pass') return;
  const from = (email.from.match(/<([^<>]+)>$/)?.[1] ?? email.from).toLowerCase();
  const provider = Object.hasOwn(senders, from) && senders[from];
  if (!['domains', 'elevenlabs', 'claude', 'codex'].includes(provider)) return;
  const text = email.text ?? '';
  const id = text.match(/^(?:receipt|invoice)(?: number| id)?[: #\t]+([A-Z0-9-]{4,80})\s*$/im)?.[1];
  const amounts = [...text.matchAll(/^\s*(?:amount paid|total paid)\s*:?\s*(?:USD\s*)?\$([\d,]+\.\d\d)(?:\s*USD)?\s*$/gim)];
  if (!id || amounts.length !== 1 || /refund|reversal|CAD|AUD|NZD/i.test(text)) return;
  return { provider, id, usd: Number(amounts[0][1].replaceAll(',', '')) };
}

export async function receipts(db, start, end) {
  const { RESEND_API_KEY: key, COSTS_INBOX: to, COSTS_SENDERS: senders } = process.env;
  if (!key || !to || !senders) return [];
  const trusted = JSON.parse(senders);
  async function get(path) {
    const res = await fetch(`https://api.resend.com/emails/receiving${path}`, {
      headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15000), redirect: 'error',
    });
    if (!res.ok) throw new Error('Billing inbox unavailable');
    return res.json();
  }
  const query = new URLSearchParams({ to, start_date: start.toISOString(), end_date: end.toISOString(), limit: 100 });
  let skipped = 0;
  for (;;) {
    const page = await get(`?${query}`);
    for (const { id } of page.data) {
      const email = await get(`/${encodeURIComponent(id)}`);
      const item = receipt(email, trusted);
      if (!item) { skipped++; continue; }
      await db.insert(cost_receipts).values({ provider: item.provider, receipt_id: item.id, received_at: email.created_at, usd: item.usd })
        .onConflictDoNothing();
    }
    if (!page.has_more) break;
    query.set('after', page.data.at(-1).id);
  }
  return [{ label: 'Billing inbox', kind: 'unavailable', usd: null,
    detail: skipped ? `${skipped} messages without a verified USD receipt` : 'Synced · verified receipts appear under each provider' }];
}
