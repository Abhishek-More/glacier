// Stops a build that adds a server action or route without deciding how AI apps on /mcp get the same. The rules are in AGENTS.md.
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const PERSON = 'Signing in, the team, channels and the time zone stay with a person.';
const APPS = 'How AI apps connect in the first place.';
const PAYING = 'Paying stays with a person, on Stripe’s own pages. read_health tells what a plan costs.';
const PLATFORM = 'For Google, Meta or the timer, not for people.';
const CHAT = 'The dashboard’s own chat. AI apps bring theirs.';
const WRITES = 'The app’s model writes captions itself.';

/** The tools that do or read the same, or in words why there are none. */
const COVERED = {
  'app/auth/actions.ts': { signOut: PERSON, signInReviewer: PERSON },
  'app/brands/actions.ts': {
    disconnect: PERSON, createBrand: ['manage_brand'], renameBrand: ['manage_brand'], deleteBrand: ['manage_brand'], moveChannel: ['move_channel'],
    chooseAccount: PERSON, saveBrand: ['change_brand'], saveMeta: PERSON, removeMeta: PERSON, forget: PERSON,
  },
  'app/chat-actions.ts': { decide: 'confirm_change runs it.' },
  'app/comments/actions.ts': {
    setCommentsPaused: ['pause'], saveComments: ['change_brand'], saveBank: ['change_replies'], approveBank: ['change_replies'], revokeBank: ['change_replies'],
    moderate: ['answer_comment', 'update_comment'],
  },
  'app/connect-actions.ts': { allow: APPS, refuse: APPS, disconnect: APPS },
  'app/publishing/actions.ts': {
    changePost: ['change_posts'], changePosts: 'change_posts changes several with changePost().', saveVideo: ['edit_post'],
  },
  'app/publishing/new/actions.ts': {
    publish: ['post_video'], publishAll: 'post_video adds one video at a time.', storedUploads: 'Only restores an unfinished post in the browser.',
    rewriteCaption: WRITES, writeCaption: WRITES,
  },
  'app/publishing/tags/actions.ts': { createTag: ['change_tag'], changeTag: ['change_tag'], deleteTag: ['change_tag'] },
  'app/refresh-actions.ts': { refreshPage: 'Only redraws the open page.' },
  'app/settings/actions.ts': {
    subscribe: PAYING, manageBilling: PAYING,
    changeStorage: 'Only a human operator can change storage limits.', changePlan: 'Only a human operator can change plans.', changeAlerts: ['change_alerts'], changeZone: PERSON, addTeammate: PERSON, changeRole: PERSON, removeTeammate: PERSON, invite: PERSON, removePerson: PERSON,
  },

  'app/.well-known/oauth-authorization-server/route.ts': { GET: APPS },
  'app/.well-known/oauth-protected-resource/[[...path]]/route.ts': { GET: APPS },
  'app/analytics/export/route.ts': { GET: ['export_analytics'] },
  'app/analytics/posts/route.ts': { GET: ['read_post'] },
  'app/analytics/videos/route.ts': { GET: ['export_analytics'] },
  'app/auth/callback/route.ts': { GET: PERSON },
  'app/auth/google/route.ts': { GET: PERSON },
  'app/auth/oauth2/[endpoint]/route.ts': { GET: APPS, POST: APPS },
  'app/billing/return/route.ts': { GET: PAYING },
  'app/billing/webhook/route.ts': { POST: 'For Stripe, not for people.' },
  'app/channels/callback/[provider]/route.ts': { GET: PERSON },
  'app/channels/connect/[platform]/route.ts': { GET: PERSON },
  'app/chat/mentions/route.ts': { GET: CHAT },
  'app/chat/route.ts': { GET: CHAT, POST: CHAT, PATCH: CHAT },
  'app/cron/[job]/route.ts': { GET: PLATFORM },
  'app/errors/route.ts': { POST: 'For the pages themselves, when they break.' },
  'app/mcp/route.ts': { POST: APPS },
  'app/mcp/upload/route.ts': { POST: ['upload_file'], PUT: ['upload_file'], DELETE: ['upload_file'] },
  'app/media/[...path]/route.ts': { GET: PLATFORM, HEAD: PLATFORM },
  'app/publishing/new/upload/route.ts': { POST: ['upload_file'], PUT: ['upload_file'], DELETE: ['upload_file'] },
  'app/publishing/posts/route.ts': { GET: ['read_post'] },
  'app/publishing/tiktok/route.ts': { GET: 'TikTok wants a person to choose how a post goes out directly, so AI apps send TikTok drafts.' },
  'app/search/route.ts': { GET: ['list_videos', 'list_comments'] },
};

const root = join(import.meta.dirname, '..');
const source = path => readFileSync(join(root, path), 'utf8');
const tools = new Set(['lib/assistant-tools.ts', 'lib/assistant-changes.ts', 'lib/mcp-tools.ts']
  .flatMap(path => [...source(path).matchAll(/^  (\w+): (?:tool|mcp)\(/gm)].map(([, name]) => name)));
// Every change an AI app confirms is run from here.
const runner = source('app/chat-actions.ts');
const METHOD = /^(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$/;

const problems = [], seen = new Set();
// ** leaves out folders that start with a dot.
for (const path of globSync(['{app,components,lib}/**/*.{ts,tsx}', 'app/.*/**/*.ts'], { cwd: root }).sort()) {
  const route = /(?:^|\/)route\.ts$/.test(path), text = source(path);
  if (!route && !/^\s*['"]use server['"]/m.test(text)) continue;
  const names = [...text.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map(([, name]) => name).filter(name => !route || METHOD.test(name));
  if (!names.length) problems.push(`${path}: export its ${route ? 'methods' : 'actions'} by name, so this check can see them.`);
  for (const name of names) {
    seen.add(`${path} ${name}`);
    const how = COVERED[path]?.[name];
    if (!how) problems.push(`${path}: ${name} is new. Give AI apps a tool for it in lib/mcp-tools.ts, or say why not.`);
    if (!Array.isArray(how)) continue;
    for (const tool of how) if (!tools.has(tool)) problems.push(`${path}: ${name} names the tool ${tool}, which doesn't exist.`);
    if (!route && !new RegExp(`\\b${name}\\b`).test(runner)) problems.push(`${path}: app/chat-actions.ts never runs ${name}, so ${how.join(' and ')} can't.`);
  }
}
for (const [path, names] of Object.entries(COVERED)) for (const name of Object.keys(names)) {
  if (!seen.has(`${path} ${name}`)) problems.push(`${path}: ${name} is gone. Remove it from this list.`);
}
if (problems.length) {
  console.error(`\n${problems.join('\n')}\n\nSee "Server actions, routes and MCP" in AGENTS.md. The list is in apps/dashboard/scripts/check-mcp.mjs.`);
  process.exit(1);
}
console.log('MCP check passed.');
