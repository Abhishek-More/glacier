// Stops a build that adds one-off colors, text sizes or controls. The rules are in AGENTS.md.
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const HUES = 'red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone';

/** `allowed` is how many each file may have. Raise a number only for a real exception, and say why. */
const RULES = [
  {
    // Hex after a quote, bracket, comma or space, so links such as "/page#add" don't count.
    find: new RegExp(`-(?:${HUES})-\\d{2,3}\\b|(?<=['"\`[(,:\\s])#(?:[\\da-f]{8}|[\\da-f]{6}|[\\da-f]{3,4})\\b|\\b(?:rgb|hsl)a?\\(|\\bokl(?:ch|ab)\\(`, 'gi'),
    fix: 'Use a color from app/globals.css, such as text-muted-foreground or bg-muted.',
    allowed: {
      'app/globals.css': Infinity, // Where the colors are defined.
      'app/analytics/report.ts': 1, // Posts without a brand.
      'app/chat-snow.tsx': 4, // The penguin and snow are drawn on a canvas.
      'app/costs/page.tsx': 10, // One color for each provider.
      'components/app-marks.tsx': 3, // Claude's logo.
      'components/cover-picker.tsx': 1, // The background of a saved picture.
      'components/platform-icon.tsx': 4, // The platforms' logos.
      'lib/format.ts': 5, // One color for each platform.
    },
  },
  {
    find: /\btext-\[(?:length:)?[\d.]+|\btext-(?:lg|2xl|[4-9]xl)\b|\bfont-size:|\bfontSize:/g,
    fix: 'Use text-xs, text-sm, text-base, text-xl or text-3xl.',
    allowed: {
      'app/analytics/retention.tsx': 1, // Chart labels, which can't take a class.
    },
  },
  {
    // Hidden and file inputs have no look of their own.
    find: /<(?:button|select|textarea)\b|<input\b(?!(?:(?!\/>)[^])*?\btype="(?:hidden|file)")/g,
    skip: 'components/ui/',
    fix: 'Use Button, Input, SearchInput, NativeSelect or Textarea from components/ui.',
    // Whole rows and cards that can be pressed, links inside a sentence, and controls drawn over something else.
    allowed: {
      'app/analytics/table.tsx': 1,
      'app/analytics/videos.tsx': 1,
      'app/chat-change.tsx': 1,
      'app/chat-uploads.tsx': 1,
      'app/chat.tsx': 6, // The message box places its own buttons.
      'app/comments/controls.tsx': 4,
      'app/connect.tsx': 2,
      'app/publishing/board.tsx': 2,
      'app/publishing/new/editor.tsx': 1, // Lies invisibly over the brand it holds.
      'app/publishing/new/list.tsx': 1, // The same, over the day.
      'app/publishing/new/row.tsx': 4,
      'app/publishing/new/stage.tsx': 1,
      'app/publishing/new/start.tsx': 1,
      'app/publishing/tags/manage.tsx': 1,
      'app/publishing/video-row.tsx': 1,
      'components/chip-field.tsx': 2,
      'components/cover-picker.tsx': 2,
    },
  },
];

const root = join(import.meta.dirname, '..');
let failed = false;
for (const path of globSync('{app,components,hooks,lib}/**/*.{ts,tsx,css}', { cwd: root }).sort()) {
  // Lines that are only a comment are blanked, which keeps the line numbers.
  const text = readFileSync(join(root, path), 'utf8').replace(/^[ \t]*(?:\/\/|\/?\*).*$/gm, '');
  for (const { find, skip, fix, allowed } of RULES) {
    if (skip && path.startsWith(skip)) continue;
    const found = [...text.matchAll(find)];
    const limit = allowed[path] ?? 0;
    if (found.length <= limit) continue;
    failed = true;
    console.error(`\n${path} has ${found.length}, and ${limit} allowed. ${fix}`);
    for (const { 0: match, index } of found) console.error(`  ${path}:${text.slice(0, index).split('\n').length}  ${match}`);
  }
}
if (failed) {
  console.error('\nSee "Dashboard design" in AGENTS.md. For a real exception, raise the number in apps/dashboard/scripts/check-design.mjs.');
  process.exit(1);
}
console.log('Design check passed.');
