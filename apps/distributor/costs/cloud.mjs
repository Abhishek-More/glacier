// Glacier-scoped cloud costs for one UTC calendar-month period [start, end), end capped to now.
// Rows: { label, kind: 'actual'|'estimated'|'included'|'unavailable', usd, detail, forecast? }.
// Missing config returns []; a failed request throws. Secrets stay in headers, never in messages.
const TIMEOUT = 30_000;

const config = (...names) => {
  const values = names.map(name => process.env[name]?.trim());
  return values.every(Boolean) ? values : null;
};

const monthEnd = date => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
const current = (start, end) => end < monthEnd(start);
// Month-length / elapsed multiplier for a partial month; skipped in its first day (too noisy).
const pace = (start, end) => {
  const full = monthEnd(start) - start, done = end - start;
  return done < full && done >= 864e5 ? full / done : null;
};
const row = (label, kind, usd, detail, forecast) =>
  ({ label, kind, usd, detail, ...(forecast != null && { forecast }) });
const money = usd => `$${usd.toFixed(2)}`;

async function call(label, url, init = {}, parse = response => response.json()) {
  let response;
  try {
    response = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT) });
  } catch (cause) {
    throw new Error(`${label} failed (${cause?.name === 'TimeoutError' ? 'timeout' : 'network'})`, { cause });
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const code = [body?.error?.code, body?.code, body?.errors?.[0]?.code]
      .find(value => typeof value === 'string' && /^[\w.-]{1,64}$/.test(value));
    throw new Error(`${label} failed (${[response.status, code].filter(Boolean).join(' ')})`);
  }
  return parse(response);
}

// R2 list prices (developers.cloudflare.com/r2/pricing, Dec 2026). GB = 10^9 bytes; usage rounds
// up to whole billing units after the monthly free tier. Pre-2027 pay-as-you-go accounts keep
// $0.015/GB-month until 2027-03-15.
const R2_RATE_CHANGE = Date.UTC(2027, 2, 15);
const R2_CLASS_A = new Set(['ListBuckets', 'PutBucket', 'ListObjects', 'PutObject', 'CopyObject',
  'CompleteMultipartUpload', 'CreateMultipartUpload', 'LifecycleStorageTierTransition',
  'ListMultipartUploads', 'UploadPart', 'UploadPartCopy', 'ListParts', 'PutBucketEncryption',
  'PutBucketCors', 'PutBucketLifecycleConfiguration']);
const R2_CLASS_B = new Set(['HeadBucket', 'HeadObject', 'GetObject', 'UsageSummary',
  'GetBucketEncryption', 'GetBucketLocation', 'GetBucketCors', 'GetBucketLifecycleConfiguration']);
const r2Price = (gbMonth, storageRate, classA, classB) =>
  Math.ceil(Math.max(0, gbMonth - 10)) * storageRate
  + Math.ceil(Math.max(0, classA - 1e6) / 1e6) * 4.5
  + Math.ceil(Math.max(0, classB - 1e7) / 1e6) * 0.36;
const R2_QUERY = `query ($account: string!, $bucket: string!, $start: Time!, $end: Time!) {
  viewer { accounts(filter: { accountTag: $account }) {
    storage: r2StorageAdaptiveGroups(limit: 10000,
      filter: { bucketName: $bucket, datetime_geq: $start, datetime_lt: $end }) {
      max { payloadSize metadataSize } dimensions { date storageClass } }
    operations: r2OperationsAdaptiveGroups(limit: 10000,
      filter: { bucketName: $bucket, datetime_geq: $start, datetime_lt: $end }) {
      sum { requests } dimensions { actionType storageClass responseStatusCode } }
  } } }`;

// Neon published usage rates (neon.com/docs/introduction/usage-calculations, Dec 2026).
// Agent, Enterprise and legacy plans have different or custom pricing and stay unpriced.
const NEON = 'https://console.neon.tech/api/v2';
const NEON_RATES = {
  launch: { compute: 0.106, privateGb: 0, active: 0.10, waiting: 0.025, childBranches: 9 },
  scale: { compute: 0.222, privateGb: 0.01, active: 0.12, waiting: 0.03, childBranches: 24 },
};
const NEON_METRICS = ['compute_unit_seconds', 'root_branch_bytes_month', 'child_branch_bytes_month',
  'instant_restore_bytes_month', 'snapshot_storage_bytes_month', 'public_network_transfer_bytes',
  'private_network_transfer_bytes', 'extra_branches_month', 'functions_active_capacity_microseconds',
  'functions_waiting_capacity_microseconds', 'functions_invocations', 'object_storage_bytes_month'];
// m: metric totals with extra_branches_month already reduced to billable branch-hours.
const neonPrice = (m, rate, scale = 1) => {
  const v = name => (m[name] ?? 0) * scale;
  return v('compute_unit_seconds') / 3600 * rate.compute
    + (v('root_branch_bytes_month') + v('child_branch_bytes_month')) / 1e9 * 0.35
    + v('instant_restore_bytes_month') / 1e9 * 0.20
    + v('snapshot_storage_bytes_month') / 1e9 * 0.09
    + Math.max(0, v('public_network_transfer_bytes') / 1e9 - 500) * 0.09
    + v('private_network_transfer_bytes') / 1e9 * rate.privateGb
    + v('extra_branches_month') / 744 * 1.5
    + v('functions_active_capacity_microseconds') / 3.6e9 * rate.active
    + v('functions_waiting_capacity_microseconds') / 3.6e9 * rate.waiting
    + v('functions_invocations') / 1e6 * 0.6
    + v('object_storage_bytes_month') / 1e9 * 0.023;
};
const neonUsage = m => `${((m.compute_unit_seconds ?? 0) / 3600).toFixed(1)} CU-hours, ${
  (((m.root_branch_bytes_month ?? 0) + (m.child_branch_bytes_month ?? 0)) / 1e9).toFixed(2)} GB-month storage`;

export const cloud = {
  // Organization Admin API key + Glacier project ids; other projects are filtered out server-side.
  async openai(start, end) {
    const [key, ids] = config('OPENAI_ADMIN_KEY', 'OPENAI_PROJECT_ID') ?? [];
    if (!key) return [];
    const projects = ids.split(',').map(id => id.trim()).filter(Boolean);
    if (!projects.length || projects.some(id => !/^proj_[\w-]+$/.test(id))) throw new Error('Invalid OpenAI project');
    const query = new URLSearchParams({
      start_time: Math.floor(start / 1000), end_time: Math.ceil(end / 1000), bucket_width: '1d', limit: 31,
    });
    for (const id of projects) query.append('project_ids', id);
    let usd = 0;
    for (let page = null; ;) {
      if (page) query.set('page', page);
      const body = await call('OpenAI costs', `https://api.openai.com/v1/organization/costs?${query}`,
        { headers: { authorization: `Bearer ${key}` } });
      for (const bucket of body.data) for (const { amount } of bucket.results) {
        if (amount.currency?.toLowerCase() !== 'usd' || amount.value == null) throw new Error('Invalid OpenAI cost');
        usd += Number(amount.value);
      }
      if (!body.has_more) break;
      if (!body.next_page || body.next_page === page) throw new Error('Incomplete OpenAI costs');
      page = body.next_page;
    }
    const factor = pace(start, end);
    return [row('OpenAI API', 'actual', usd, 'Project usage, before any account-level credits', factor && usd * factor)];
  },

  // Estimated at list price from bucket analytics (adaptive sampling); Cloudflare bills R2 per account.
  async r2(start, end) {
    const [token, account, bucket] = config('CLOUDFLARE_ANALYTICS_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_BUCKETNAME') ?? [];
    if (!token) return [];
    const body = await call('Cloudflare R2 analytics', 'https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query: R2_QUERY, variables: { account, bucket, start: start.toISOString(), end: end.toISOString() } }),
    });
    const groups = body.data?.viewer?.accounts?.[0];
    if (body.errors?.length || !groups) throw new Error('Cloudflare R2 analytics failed (query)');
    const label = `Cloudflare R2 ${bucket}`;
    const classes = [...groups.storage, ...groups.operations].map(group => group.dimensions.storageClass).filter(Boolean);
    if (classes.some(name => !/^standard$/i.test(name))) {
      return [row(label, 'unavailable', null, 'Infrequent Access usage present; only Standard storage is priced')];
    }

    const peaks = new Map(); // UTC date -> daily peak bytes
    for (const { max, dimensions } of groups.storage) {
      const bytes = (Number(max.payloadSize) || 0) + (Number(max.metadataSize) || 0);
      peaks.set(dimensions.date, Math.max(peaks.get(dimensions.date) ?? 0, bytes));
    }
    // GB-month = sum of daily peaks / 30; days without a sample carry the previous peak forward.
    let gbMonth = 0, weighted = 0, last = 0;
    for (let day = new Date(start); day < end; day = new Date(day.getTime() + 864e5)) {
      last = peaks.get(day.toISOString().slice(0, 10)) ?? last;
      const gb = last / 1e9 / 30;
      gbMonth += gb;
      weighted += gb * (day < R2_RATE_CHANGE ? 0.015 : 0.0185);
    }
    const storageRate = gbMonth ? weighted / gbMonth : 0.015;

    let classA = 0, classB = 0;
    for (const { sum, dimensions } of groups.operations) {
      if ([401, 403].includes(Number(dimensions.responseStatusCode))) continue; // auth failures are free
      if (R2_CLASS_A.has(dimensions.actionType)) classA += Number(sum.requests) || 0;
      else if (R2_CLASS_B.has(dimensions.actionType)) classB += Number(sum.requests) || 0;
    }

    const usd = r2Price(gbMonth, storageRate, classA, classB);
    const factor = pace(start, end);
    const detail = `${gbMonth.toFixed(2)} GB-month, ${classA} Class A, ${classB} Class B ops; list price after free tier, assuming no other bucket uses it`;
    return [row(label, usd ? 'estimated' : 'included', usd, detail,
      factor && r2Price(gbMonth * factor, storageRate, classA * factor, classB * factor))];
  },

  // FOCUS charges tagged with the Glacier project; team-level rows (plan fee, seats) are excluded.
  async vercel(start, end) {
    const [token, team, project] = config('VERCEL_API_TOKEN', 'VERCEL_TEAM_ID', 'VERCEL_PROJECT_ID') ?? [];
    if (!token) return [];
    const headers = { authorization: `Bearer ${token}` };
    const { billing } = await call('Vercel team', `https://api.vercel.com/v2/teams/${encodeURIComponent(team)}`, { headers });
    if (billing?.plan === 'hobby') return [row('Vercel', 'included', 0, 'Hobby plan')];

    const query = new URLSearchParams({ teamId: team, from: start.toISOString(), to: end.toISOString() });
    const lines = await call('Vercel charges', `https://api.vercel.com/v1/billing/charges?${query}`, { headers }, response => response.text());
    let usd = 0, teamLevel = 0;
    for (const line of lines.split('\n')) {
      if (!line.trim()) continue;
      const charge = JSON.parse(line);
      const at = Date.parse(charge.ChargePeriodStart); // Los Angeles days: count each once, by its start
      if (!(at >= start && at < end)) continue;
      const cost = Number(charge.BilledCost) || 0;
      if (charge.Tags?.ProjectId === project) usd += cost;
      else if (!charge.Tags?.ProjectId) teamLevel += cost;
    }
    const factor = pace(start, end);
    const detail = `${billing?.plan ?? 'unknown'} plan, billed cost for this project${teamLevel ? `; excludes ${money(teamLevel)} team-level charges` : ''}`;
    return [row('Vercel', 'actual', usd, detail, factor && usd * factor)];
  },

  // Free plan is $0; Launch/Scale are estimated from project consumption at published rates.
  async neon(start, end) {
    const [key, projectId] = config('NEON_API_KEY', 'NEON_PROJECT_ID') ?? [];
    if (!key) return [];
    const headers = { authorization: `Bearer ${key}`, accept: 'application/json' };
    const { project } = await call('Neon project', `${NEON}/projects/${encodeURIComponent(projectId)}`, { headers });
    if (!project?.org_id) throw new Error('Neon project has no organization');
    const { plan } = await call('Neon organization', `${NEON}/organizations/${encodeURIComponent(project.org_id)}`, { headers });
    if (plan === 'free') {
      const usage = current(start, end) && project.consumption_period_start
        ? `; ${((project.compute_time_seconds ?? 0) / 3600).toFixed(1)} CU-hours since ${project.consumption_period_start.slice(0, 10)}` : '';
      return [row('Neon', 'included', 0, `Free plan (current plan)${usage}`)];
    }

    // Lookback limits: hourly 168 h, daily 60 days, monthly 1 year. `to` rounds down to the granularity.
    const age = Date.now() - start;
    const granularity = age < 167 * 36e5 ? 'hourly' : age < 59 * 864e5 ? 'daily' : 'monthly';
    if (end - start < 36e5) return [row('Neon', 'unavailable', null, `${plan} plan; no complete hour of usage yet`)];
    const query = new URLSearchParams({
      org_id: project.org_id, project_ids: projectId, granularity,
      from: start.toISOString(), to: end.toISOString(), metrics: NEON_METRICS.join(','),
    });
    const body = await call('Neon consumption', `${NEON}/consumption_history/v2/projects?${query}`, { headers });
    const periods = (body.projects ?? []).filter(item => item.project_id === projectId).flatMap(item => item.periods ?? []);
    if (!periods.length) return [row('Neon', 'unavailable', null, 'No usage period reported')];

    const factor = pace(start, end);
    let usd = 0, forecast = 0;
    const all = {}, unpriced = new Set();
    for (const period of periods) {
      const rate = NEON_RATES[period.period_plan];
      if (!rate) unpriced.add(period.period_plan);
      const metrics = {};
      for (const bucket of period.consumption ?? []) {
        const hours = (Date.parse(bucket.timeframe_end) - Date.parse(bucket.timeframe_start)) / 36e5;
        for (const { metric_name: name, value } of bucket.metrics ?? []) {
          let amount = Number(value) || 0;
          if (name === 'extra_branches_month') amount = Math.max(0, amount - (rate?.childBranches ?? 0) * hours);
          metrics[name] = (metrics[name] ?? 0) + amount;
          all[name] = (all[name] ?? 0) + amount;
        }
      }
      if (rate) {
        usd += neonPrice(metrics, rate);
        if (factor) forecast += neonPrice(metrics, rate, factor);
      }
    }
    if (unpriced.size) {
      return [row('Neon', 'unavailable', null, `${[...unpriced].join(', ')} plan pricing not published per metric; ${neonUsage(all)}`)];
    }
    return [row('Neon', 'estimated', usd, `${plan} plan, published rates; ${neonUsage(all)}`, factor && forecast)];
  },

  // X exposes the payer's current credit balance only, not spend per period.
  async x(start, end) {
    const [token] = config('X_BEARER_TOKEN') ?? [];
    if (!token) return [];
    if (!current(start, end)) return [row('X API', 'unavailable', null, 'X reports only the current credit balance')];
    const { data } = await call('X credits', 'https://api.x.com/2/usage/credits', { headers: { authorization: `Bearer ${token}` } });
    const balance = Number(data?.total_balance);
    if (!Number.isFinite(balance)) throw new Error('X credits failed (no balance)');
    return [row('X API', 'unavailable', null,
      `Credit balance ${money(balance)} (prepaid ${money(Number(data.prepaid_balance) || 0)}, free ${money(Number(data.free_balance) || 0)}); no per-period spend API`)];
  },
};
