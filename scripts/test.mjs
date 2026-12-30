// pnpm test runs the logic and database tests, pnpm test:browser the browser ones. Words after it pick files: pnpm test roles
// Uses the Postgres at TEST_POSTGRES, or starts a throwaway one in Docker.
import { execFileSync, spawnSync } from 'node:child_process';
import { globSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';

const root = join(import.meta.dirname, '..');
const args = process.argv.slice(2), browser = args[0] === 'browser';
if (browser) args.shift();

// Only what programs need to run. A key from someone's shell must never reach a test.
const env = Object.fromEntries(['PATH', 'HOME', 'CI', 'TERM', 'FORCE_COLOR', 'DOCKER_HOST', 'TMPDIR', 'USER'].flatMap(key => process.env[key] ? [[key, process.env[key]]] : []));
const run = (command, params, more = {}) => spawnSync(command, params, { cwd: root, stdio: 'inherit', env: { ...env, ...more } }).status ?? 1;

let container;
function start() {
  container = execFileSync('docker', ['run', '-d', '--rm', '--tmpfs', '/var/lib/postgresql/data', '-p', '127.0.0.1::5432', '-e', 'POSTGRES_PASSWORD=local', 'postgres:17-alpine',
    '-c', 'fsync=off', '-c', 'max_connections=300'], { encoding: 'utf8' }).trim();
  const port = execFileSync('docker', ['port', container, '5432'], { encoding: 'utf8' }).trim().split(':').pop();
  return `postgres://postgres:local@127.0.0.1:${port}/postgres`;
}
function stop() {
  if (container) spawnSync('docker', ['rm', '-f', container], { stdio: 'ignore' });
  container = undefined;
}
process.on('exit', stop);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(1));

const server = process.env.TEST_POSTGRES || start();
const template = new URL(server);
if (!['127.0.0.1', 'localhost'].includes(template.hostname)) throw new Error('Tests only run against a database on this computer.');
template.pathname = '/glacier_template';

// The image restarts Postgres once while it sets up, so keep trying.
for (let tries = 0; ; tries++) {
  const sql = postgres(server, { max: 1, connect_timeout: 2, onnotice: () => {} });
  try {
    await sql`drop database if exists glacier_template`;
    await sql`create database glacier_template`;
    break;
  } catch (error) {
    if (tries === 60) throw error;
    await new Promise(resolve => setTimeout(resolve, 500));
  } finally {
    await sql.end();
  }
}
execFileSync('node', ['packages/database/src/migrate.ts'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'], env: { ...env, DATABASE_URL_UNPOOLED: template.href } });

const database = { TEST_POSTGRES: server };
if (browser) {
  const sql = postgres(server, { max: 1, onnotice: () => {} });
  await sql`drop database if exists glacier_browser with (force)`;
  await sql`create database glacier_browser template glacier_template`;
  await sql.end();
  const DATABASE_URL = Object.assign(new URL(server), { pathname: '/glacier_browser' }).href, dashboard = ['--filter', '@glacier/dashboard', 'exec'];
  process.exit(run('pnpm', [...dashboard, 'next', 'build'], { DATABASE_URL }) || run('pnpm', [...dashboard, 'playwright', 'test', ...args], { DATABASE_URL }));
}
const wanted = path => !args.length || args.some(word => path.includes(word));
const plain = globSync(['apps/distributor/**/*.test.mjs', 'packages/*/*.test.mjs'], { cwd: root, exclude: ['**/node_modules/**'] }).filter(wanted);
const dashboard = globSync('apps/dashboard/tests/server/*.test.ts', { cwd: root }).filter(wanted);
if (!plain.length && !dashboard.length) throw new Error(`No test file has ${args.join(' or ')} in its name.`);
const failed = [
  plain.length && run('node', ['--test', '--import', './scripts/test-database.mjs', ...plain], database),
  dashboard.length && run('pnpm', ['--filter', '@glacier/dashboard', 'exec', 'vitest', 'run', ...dashboard.map(path => path.replace('apps/dashboard/', ''))], database),
].some(Boolean);
process.exit(failed ? 1 : 0);
