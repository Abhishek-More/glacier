# Glacier

- `apps/dashboard` is the app, `apps/landing` the website and `apps/docs` the docs. Read `apps/dashboard/PRODUCT.md` before changing what the dashboard says or does.
- Pushing to `main` deploys to production.
- Before you push a dashboard change, run `pnpm --filter @glacier/dashboard lint` and `pnpm --filter @glacier/dashboard typecheck`.

## Database

- Query with Drizzle, imported from `@glacier/database`, with its tables from `@glacier/database/schema`. Use the builder for plain queries and its `sql` for the rest. A list inside `sql` needs `sql.param(list)`.
- `packages/database/src/schema.ts` is generated. After adding a migration to `packages/database/db`, run `pnpm migrate`, then `pnpm --filter @glacier/database schema`, against a database of your own. A GitHub check fails when they differ.
- Signed-out visitors read the `demo` schema, which lacks some columns, so pages they can open select columns by name.
- Drizzle puts the query in its error messages. Use `reason(error)` for a message that is saved or shown, and `refusal(error)` for the Postgres code or constraint.

## Server actions, routes and MCP

`/mcp` lets AI apps do what the pages do, through the same server actions, so permissions and checks live in the action only.

- ✓ When you add a server action or a route, give it a tool in `lib/mcp-tools.ts` and run it from `app/chat-actions.ts`, then add it to `scripts/check-mcp.mjs`. If AI apps shouldn't have it, say why there instead.
- When `publish`, `saveVideo`, `saveBrand` or `saveComments` takes a new field, `typecheck` fails until its tool passes it. Add the field to the tool's `input` too, or pass `undefined` if AI apps shouldn't have it. For other actions, check the tool yourself.
- When a page shows something new, add it to the tool that reads the same thing. No check catches this.
- If what AI apps can do changes, update `apps/docs/use/chat-and-ai-apps.mdx`.

## Dashboard design

Calm and dense, like Linear: thin lines instead of boxes, small text, and color only where it means something. `lint` checks the rules marked with ✓, and so does every build, so breaking one stops the deploy.

### Color

- ✓ Only use the colors named in `app/globals.css`. Each has a light and a dark value, so check both themes.
- Blue is for the main action on a page (`bg-primary-fill`), links (`text-primary`) and today's date. A selected row or tab is gray (`bg-muted`).
- A state is gray text unless someone has to act. `Status` adds the icon and color for those, and `Message` shows what went wrong. `text-success` is only for numbers that went up.
- White and black are only for things drawn over a video.
- Brands, tags and charts use `chartColor()` from `lib/format.ts`.

### Text

- ✓ Five sizes: `text-xs` for column names and counts, `text-sm` for almost everything, `text-base` for section titles and text people read or write, `text-xl` for a title inside a page, `text-3xl` for one big number.
- Weights are normal, `font-medium` and `font-semibold`. Numbers in columns get `tabular-nums`.
- Write sentences in sentence case, in plain words.

### Size and layout

- Take heights from `--control`, `--control-lg`, `--row` and `--header-height`. They grow on touch screens by themselves, so don't add phone heights such as `max-md:h-10`.
- Lists run edge to edge with a line between rows, not inside a card. Cards are for settings and for things you can pick up or open.
- Corners are `rounded-md` for controls and `rounded-lg` for cards. The Overview chat is the exception: its message box and bubbles are `rounded-3xl`, its suggestions and attached videos `rounded-2xl` and its round buttons `rounded-full`.
- Every page has to work at 390px wide with nothing running off the side.

### Components

✓ Use these instead of a plain `<button>`, `<input>`, `<select>` or `<textarea>`. Look here before making something new, and once two places need the same thing, share it.

| For | Use |
|---|---|
| Page frame and top bar | `Shell`, `ShellLoading`, `PageHeader` |
| Buttons | `Button`: one `default` for the main action, `outline` for the next, `ghost` in toolbars, `destructive` to delete |
| Fields | `Input`, `SearchInput`, `Textarea`, `NativeSelect`, `Checkbox`, `Switch`, `ChipField` |
| Switching views | `Views` when the view is in the address, `Tabs` or `RadioGroupPill` when it isn't |
| Filtering and sorting | `FilterMenu`, or `FilterFrame` around your own fields; `LinkMenu` |
| Tables | `Table` |
| States and results | `Status`, `Message`, `Empty`, `Unavailable`, `Loading` |
| Videos and brands | `Thumbnail`, `StillBox`, `BrandMark`, `PlatformIcon`, `Dot`, `TagName` |
| Opening something | `Dialog`, `Sheet` from the side, `Popover`, `DropdownMenu` |

They are in `components/ui`, `components/bits.tsx` and the other files in `components`.

- A row or card that is pressed as a whole can be a plain `<button>` with the `focus-ring` class. Raise that file's number in `scripts/check-design.mjs`.
- Buttons with only an icon need an `aria-label`.
- New pages and shortcuts go in `components/nav.tsx` and `components/command-menu.tsx`, so Cmd+K finds them.
