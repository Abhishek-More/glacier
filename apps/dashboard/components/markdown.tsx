import Link from 'next/link';
import { Fragment, type ReactNode } from 'react';

// ponytail: only what the assistant is told to write (paragraphs, lists, tables, bold, code, links). Swap in a real
// parser if it ever needs nesting or code blocks.
const INLINE = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|(?<![\w*])\*([^*\s][^*]*?)\*(?![\w*])/g;
// Answers can quote viewers, so links only go to this site and the platforms themselves.
const HOSTS = /^https:\/\/([\w-]+\.)*(youtube\.com|youtu\.be|facebook\.com|instagram\.com)(\/|$)/;
const LINK = 'font-medium text-primary underline-offset-2 hover:underline';

/** Each word in its own span, so a word that arrives while streaming fades in once. */
const words = (text: string) => text.split(/(?<=\s)/).map((word, i) => <span key={i} className="word">{word}</span>);

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let from = 0;
  for (const match of text.matchAll(INLINE)) {
    const [all, bold, code, label, href, italic] = match;
    out.push(<Fragment key={from}>{words(text.slice(from, match.index))}</Fragment>);
    const key = `m${match.index}`;
    if (bold) out.push(<strong key={key} className="font-semibold text-foreground">{words(bold)}</strong>);
    else if (code) out.push(<code key={key} className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[0.88em]">{code}</code>);
    else if (italic) out.push(<em key={key}>{words(italic)}</em>);
    else if (/^\/(?![/\\])/.test(href)) out.push(<Link key={key} href={href} className={LINK}>{words(label)}</Link>);
    else if (HOSTS.test(href)) out.push(<a key={key} href={href} target="_blank" rel="noreferrer noopener" className={LINK}>{words(label)}</a>);
    else out.push(<Fragment key={key}>{words(label)}</Fragment>);
    from = match.index + all.length;
  }
  out.push(<Fragment key={from}>{words(text.slice(from))}</Fragment>);
  return out;
}

/** Hides markup that is still arriving: an unclosed bold run, code span or link. */
function settle(text: string) {
  const cut = text.lastIndexOf('\n') + 1;
  let line = text.slice(cut).replace(/\[([^\]]*)(\]\([^)]*)?$/, '$1');
  if ((line.match(/\*\*/g)?.length ?? 0) % 2) line = line.endsWith('**') ? line.slice(0, -2) : `${line}**`;
  if ((line.match(/`/g)?.length ?? 0) % 2) line = line.endsWith('`') ? line.slice(0, -1) : `${line}\``;
  return text.slice(0, cut) + line;
}

const cells = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim());
const isRow = (line: string) => line.trim().startsWith('|');
const BULLET = /^\s*[-*•]\s+/, NUMBER = /^\s*\d+[.)]\s+/;
const numeric = (cell: string) => /^[-+$–−]?[\d,.$%KMB+−–-]+$/.test(cell) || cell === 'n/a';

export function Markdown({ text, live = false }: { text: string; live?: boolean }) {
  const lines = (live ? settle(text) : text).split('\n');
  const blocks: ReactNode[] = [];
  for (let i = 0; i < lines.length;) {
    const start = i;
    const take = (match: (line: string) => boolean) => {
      while (i < lines.length && match(lines[i])) i++;
      return lines.slice(start, i);
    };
    if (!lines[i].trim()) { i++; continue; }
    if (isRow(lines[i])) {
      const rows = take(isRow);
      // A row still arriving would reflow the whole table, so a live one waits until it ends.
      if (live && i === lines.length) rows.pop();
      const [head, ...rest] = rows.map(cells);
      const body = rest.filter(row => !row.every(cell => /^:?-+:?$/.test(cell)));
      if (!head || !rest.length) continue;
      // Numbers line up on the right; a word such as "Unreported" doesn't change that.
      const right = head.map((_, n) => n > 0 && body.some(row => numeric(row[n] ?? '')) && body.every(row => !/\d/.test(row[n] ?? '') || numeric(row[n])));
      blocks.push(<div key={start} className="overflow-x-auto overflow-y-hidden"><table className="w-full text-left text-[15px] tabular-nums">
        <thead><tr className="border-b">{head.map((cell, n) => <th key={n} className={`py-2 pr-4 text-sm font-medium text-muted-foreground last:pr-0 ${right[n] ? 'text-right' : ''}`}>{cell}</th>)}</tr></thead>
        <tbody>{body.map((row, r) => <tr key={r} className="rise border-b">{head.map((_, n) => <td key={n} className={`py-2.5 pr-4 last:pr-0 ${right[n] ? 'text-right' : ''}`}>{inline(row[n] ?? '')}</td>)}</tr>)}</tbody>
      </table></div>);
      continue;
    }
    const marker = [BULLET, NUMBER].find(m => m.test(lines[i]));
    if (marker) {
      const items = take(line => marker.test(line)).map(line => line.replace(marker, ''));
      const List = marker === NUMBER ? 'ol' : 'ul';
      blocks.push(<List key={start} className={`space-y-1.5 pl-5 marker:text-muted-foreground ${marker === NUMBER ? 'list-decimal' : 'list-disc'}`}>
        {items.map((item, n) => <li key={n} className="pl-1">{inline(item)}</li>)}
      </List>);
      continue;
    }
    const paragraph = take(line => !!line.trim() && !isRow(line) && !BULLET.test(line) && !NUMBER.test(line));
    blocks.push(<p key={start}>{inline(paragraph.join(' ').replace(/^#+\s+/, ''))}</p>);
  }
  return <>{blocks}</>;
}
