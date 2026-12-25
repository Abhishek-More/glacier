export async function elevenlabs() {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return [];
  const response = await fetch('https://api.elevenlabs.io/v1/user/subscription', {
    headers: { 'xi-api-key': key }, signal: AbortSignal.timeout(15000), redirect: 'error',
  });
  if (!response.ok) throw new Error('ElevenLabs subscription unavailable');
  const { tier, character_count: used, character_limit: limit, next_character_count_reset_unix: reset,
    next_invoice: invoice, current_overage: overage, currency, billing_period: period } = await response.json();
  if (![used, limit].every(Number.isFinite) || limit <= 0) throw new Error('Invalid credit balance');
  const detail = [tier, `${used.toLocaleString('en-US')} / ${limit.toLocaleString('en-US')} credits used`,
    reset && `resets ${new Date(reset * 1000).toISOString().slice(0,10)}`,
    overage && Number(overage.amount) > 0 && `${overage.amount} ${overage.currency} overage`,
    Number.isSafeInteger(invoice?.amount_due_cents) && `next invoice ${(invoice.amount_due_cents / 100).toFixed(2)} ${currency}`,
  ].filter(Boolean).join(' · ');
  const free = tier === 'free' && Number(overage?.amount) === 0;
  // A renewal is not a payment. Only use it as a monthly plan estimate until a receipt arrives.
  const monthly = currency === 'usd' && period === 'monthly_period' && Number.isSafeInteger(invoice?.amount_due_cents);
  const usd = free ? 0 : monthly ? invoice.amount_due_cents / 100 : null;
  return [{ label: 'ElevenLabs', kind: free ? 'included' : monthly ? 'estimated' : 'unavailable', usd,
    detail, percent: Math.floor(100 * used / limit), forecast: usd }];
}
