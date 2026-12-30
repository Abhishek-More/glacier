import postgres from 'postgres';
import { viaMcp, type Role } from '../../lib/session';

/** Sees everything, as the database's owner. */
export const db = postgres(process.env.DATABASE_URL!, { idle_timeout: 1, onnotice: () => {} });

export type Person = { workspace: string; member: string; role: Role; studio: boolean };

/** Runs `fn` as this person, the way a connected AI app's request does. */
export const as = <T>(who: Person, fn: () => Promise<T>) =>
  viaMcp.run({ ...who, zone: 'America/New_York', connection: 'test', origin: 'https://glacier.test' }, fn);

/** A workspace with someone in every role. */
export async function team(name: string, studio = false) {
  const [{ id: workspace }] = studio ? await db`update workspaces set email = ${`owner@${name}.test`} where studio returning id`
    : await db`insert into workspaces (name, email) values (${name}, ${`owner@${name}.test`}) returning id`;
  const others = ['viewer', 'contributor', 'editor'] as const;
  await db`insert into members ${db(others.map(role => ({ workspace_id: workspace, email: `${role}@${name}.test`, role })))}`;
  const rows = await db<{ id: string; role: Role }[]>`select id, role from members where workspace_id = ${workspace}`;
  return Object.fromEntries(rows.map(({ id, role }) => [role, { workspace, member: id, role, studio }])) as Record<Role, Person>;
}

/** A brand with a channel, and an uploaded video to post on it. */
export async function brand({ workspace }: Person, name: string) {
  const [{ id }] = await db`insert into niches (workspace_id, slug, name, brand_name, voice) values (${workspace}, ${name}, ${name}, ${name}, '') returning id`;
  const [{ id: channel }] = await db`insert into accounts (workspace_id, platform, external_id, name) values (${workspace}, 'youtube', ${name}, ${name}) returning id`;
  await db`insert into channels (niche_id, platform, integration_id) values (${id}, 'youtube', ${channel})`;
  const [{ id: upload }] = await db`insert into manual_uploads (workspace_id, media_id, path, size, kind) values (${workspace}, ${name}, ${`https://media.test/${name}.mp4`}, 1000, 'video') returning id`;
  return { id: id as string, channel: channel as string, upload: upload as string };
}
