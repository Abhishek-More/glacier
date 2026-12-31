// Who may call each server action. A new action has to be added here with the least role it needs.
import { globSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { beforeAll, describe, expect, test } from 'vitest';
import { ROLES, type Role } from '../../lib/session';
import { as, db, team, type Person } from './people';

type Action = (...args: unknown[]) => Promise<unknown>;
const root = join(import.meta.dirname, '../..');

/** The least role, or 'anyone' for what signed-out visitors may do too. */
const NEEDS: Record<string, Record<string, Role | 'anyone'>> = {
  'app/auth/actions.ts': { signOut: 'anyone', signInReviewer: 'anyone' },
  'app/brands/actions.ts': {
    disconnect: 'owner', createBrand: 'editor', renameBrand: 'editor', deleteBrand: 'editor', moveChannel: 'editor', chooseAccount: 'owner',
    saveBrand: 'editor', saveMeta: 'owner', removeMeta: 'owner', forget: 'owner',
  },
  'app/chat-actions.ts': { decide: 'contributor' },
  'app/comments/actions.ts': { setCommentsPaused: 'editor', saveComments: 'editor', saveBank: 'editor', approveBank: 'editor', revokeBank: 'editor', moderate: 'editor' },
  'app/connect-actions.ts': { allow: 'viewer', refuse: 'viewer', disconnect: 'viewer' },
  'app/publishing/actions.ts': { changePost: 'contributor', changePosts: 'contributor', saveVideo: 'contributor' },
  'app/publishing/new/actions.ts': { publish: 'contributor', publishAll: 'contributor', storedUploads: 'contributor', rewriteCaption: 'contributor', writeCaption: 'contributor' },
  'app/publishing/tags/actions.ts': { createTag: 'contributor', changeTag: 'editor', deleteTag: 'editor' },
  'app/refresh-actions.ts': { refreshPage: 'anyone' },
  'app/settings/actions.ts': {
    subscribe: 'owner', manageBilling: 'owner', changeStorage: 'owner', changePlan: 'owner', changeAlerts: 'owner', changeZone: 'owner', addTeammate: 'owner', changeRole: 'owner', removeTeammate: 'owner', invite: 'owner', removePerson: 'owner',
  },
};
/** Actions that look at what they were sent before who sent it, so it has to make sense. The rest get an empty form. */
const INPUT: Record<string, unknown> = {
  createTag: { id: randomUUID(), name: 'tag' }, changeTag: { id: randomUUID(), name: 'tag', color: 1 }, deleteTag: { id: randomUUID() },
};
const ROLE = /Your role doesn’t allow that|Only the owner of this workspace/;

const files = globSync('{app,lib,components}/**/*.{ts,tsx}', { cwd: root }).filter(path => /^\s*['"]use server['"]/m.test(readFileSync(join(root, path), 'utf8')));
const actions = (await Promise.all(files.map(async path =>
  Object.entries(await import(join(root, path)) as Record<string, Action>).map(([name, action]) => ({ path, name, action, needs: NEEDS[path]?.[name] }))))).flat();

/** What an action answered, or the error it threw, as text. */
async function call(name: string, action: Action, who?: Person) {
  const input = INPUT[name] ?? new FormData(), run = () => action(input, input, input);
  try {
    return JSON.stringify(await (who ? as(who, run) : run())) ?? '';
  } catch (error) {
    return (error as Error).message;
  }
}

const tables = (await db<{ name: string }[]>`select tablename as name from pg_tables where schemaname = 'public'`).map(row => row.name);
/** Changes whenever anything in the database does. */
const everything = async () => (await Promise.all(tables.map(name => db`select md5(coalesce(string_agg(t::text, '' order by t::text), '')) as hash from ${db(name)} t`))).map(([row]) => row.hash).join();

let people: Record<Role, Person>;
beforeAll(async () => { people = await team('roles'); });

test('every server action is listed above', () => {
  expect(actions.filter(a => !a.needs).map(a => `${a.path} ${a.name}`)).toEqual([]);
  expect(Object.entries(NEEDS).flatMap(([path, names]) => Object.keys(names).filter(name => !actions.some(a => a.path === path && a.name === name)).map(name => `${path} ${name}`))).toEqual([]);
});

// A viewer is the least there is, so nobody signed in is refused what a viewer may do.
describe.each(actions.filter(a => a.needs && !['anyone', 'viewer'].includes(a.needs)))('$path $name', ({ name, action, needs }) => {
  const least = ROLES.indexOf(needs as Role);
  test.each(ROLES.slice(0, least))('refuses a %s', async role => {
    const before = await everything();
    // chooseAccount answers with the name of a message that the page shows.
    expect(await call(name, action, people[role])).toMatch(name === 'chooseAccount' ? /^"owner"$/ : ROLE);
    expect(await everything()).toBe(before);
  });
  test('refuses signed-out visitors and other websites', async () => {
    const before = await everything(), chosen = name === 'chooseAccount' ? /^"owner"$/ : null;
    expect(await call(name, action)).toMatch(chosen ?? /Changes are off in the demo/);
    (globalThis as { origin?: string }).origin = 'https://evil.test';
    try {
      expect(await call(name, action)).toMatch(chosen ?? /Cross-origin request rejected/);
    } finally {
      delete (globalThis as { origin?: string }).origin;
    }
    expect(await everything()).toBe(before);
  });
  test(`lets a ${needs} past`, async () => {
    expect(await call(name, action, people[needs as Role])).not.toMatch(ROLE);
  });
});
