// Loaded before every test file: gives the file an empty, migrated database of its own. scripts/test.mjs starts the server.
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';

const { TEST_POSTGRES } = process.env;
if (!TEST_POSTGRES) throw new Error('Run tests with pnpm test, which starts a throwaway database.');
const url = new URL(TEST_POSTGRES);
if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error('Tests only run against a database on this computer.');

const name = `test_${randomUUID().replaceAll('-', '')}`;
const admin = postgres(url.href, { max: 1, onnotice: () => {} });
await admin.unsafe(`create database ${name} template glacier_template`);
await admin.end();
url.pathname = `/${name}`;
process.env.DATABASE_URL = process.env.GLACIER_TEST_DATABASE = url.href;
