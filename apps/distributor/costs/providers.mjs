import { execFileSync } from 'node:child_process';

// Same units as railwayapp/cli src/commands/usage.rs. A workspace bill can include unrelated projects.
const rates = { CPU_USAGE: 20 / 43200, MEMORY_USAGE_GB: 10 / 43200, NETWORK_TX_GB: 0.05,
  DISK_USAGE_GB: 0.15 / 43200, BACKUP_USAGE_GB: 0.15 / 43200 };
const query = `query($id:String!, $start:DateTime!, $end:DateTime!, $metrics:[MetricMeasurement!]!) {
  project(id:$id) { createdAt services { edges { node { id name } } } }
  usage(projectId:$id, startDate:$start, endDate:$end, measurements:$metrics, groupBy:[SERVICE_ID]) {
    tags { serviceId } measurement value
  }
}`;

export async function railway(start, end) {
  const { RAILWAY_PROJECT_ID: id, COSTS_PROJECT_TOKEN: token, COSTS_WORKSPACE_TOKEN: workspace } = process.env;
  const cli = process.argv.includes('--railway-cli');
  if (!id || !(cli || token || workspace)) return [];
  const variables = { id, start, end, metrics: Object.keys(rates) };
  let result;
  if (cli) {
    result = JSON.parse(execFileSync('railway', ['api', query, '--variables', JSON.stringify(variables)], { timeout: 30000 }));
  } else {
    const auth = workspace ? { Authorization: `Bearer ${workspace}` } : { 'Project-Access-Token': token };
    const response = await fetch('https://backboard.railway.com/graphql/v2', {
      method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(20000), redirect: 'error',
    });
    if (!response.ok) throw new Error('Railway usage request failed');
    result = await response.json();
  }
  if (result.errors?.length) throw new Error('Railway usage unavailable');
  const { project, usage } = result.data;
  const since = Math.max(+start, Date.parse(project.createdAt));
  if (since >= +end) return [];
  const names = new Map(project.services.edges.map(({ node }) => [node.id, node.name]));
  const services = new Map();
  for (const { tags, measurement, value } of usage) {
    if (!Number.isFinite(value) || !Object.hasOwn(rates, measurement)) throw new Error('Invalid Railway metric');
    const name = names.get(tags.serviceId) ?? 'Other';
    services.set(name, (services.get(name) ?? 0) + rates[measurement] * value);
  }
  const usd = [...services.values()].reduce((a, b) => a + b, 0);
  const next = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1);
  const forecast = usd * (next - since) / (+end - since);
  const detail = [...services].sort((a,b) => b[1] - a[1]).map(([name, cost]) => `${name} ${cost < 0.01 ? '<$0.01' : '$' + cost.toFixed(2)}`).join(' · ');
  return [{ label: 'Railway', kind: 'estimated', usd, forecast, detail: detail || 'No project usage reported' }];
}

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
