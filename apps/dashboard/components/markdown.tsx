import { Download } from 'lucide-react';
import Link from 'next/link';
import Papa from 'papaparse';
import { useContext, useRef, type ReactNode } from 'react';
import { defaultRehypePlugins, Streamdown, StreamdownContext, type Components } from 'streamdown/core';
import 'streamdown/styles.css';
import { CopyButton } from './client';
import { Button } from './ui/button';

// Answers can quote viewers, so links only go to this site and the platforms themselves, and pictures never load.
const HOSTS = /^https:\/\/([\w-]+\.)*(youtube\.com|youtu\.be|facebook\.com|instagram\.com|tiktok\.com)(\/|$)/;
const LINK = 'font-medium text-primary underline-offset-2 hover:underline';

type Node = { type: string; value?: string; tagName?: string; properties?: Record<string, unknown>; children?: Node[] };
const textOf = (node: Node): string => node.value ?? node.children?.map(textOf).join('') ?? '';
const all = (node: Node, tag: string): Node[] => (node.children ?? []).flatMap(child => child.tagName === tag ? [child] : all(child, tag));
const numeric = (cell: string) => /^[-+$–−]?[\d,.$%KMB+−–-]+$/.test(cell) || cell === 'n/a';

/** Lines numbers up on the right; a word such as "Unreported" doesn't change that. */
const alignNumbers = () => (tree: Node) => {
  for (const table of all(tree, 'table')) {
    const [head, ...body] = all(table, 'tr').map(row => (row.children ?? []).filter(cell => cell.type === 'element'));
    head?.forEach((_, n) => {
      const cells = body.map(row => row[n] ? textOf(row[n]).trim() : '');
      const right = n > 0 && cells.some(numeric) && cells.every(cell => !/\d/.test(cell) || numeric(cell));
      for (const row of [head, ...body]) if (row[n]) row[n].properties = { className: right ? 'text-right' : '' };
    });
  }
};
const PLUGINS = [defaultRehypePlugins.sanitize, alignNumbers];

/** A spreadsheet would run a cell that starts like a formula, and answers can quote viewers. Streamdown's own export does this to numbers too. */
const plain = (cell: string) => /^[=+\-@]/.test(cell) && !numeric(cell) ? `'${cell}` : cell;

function Table({ children }: { children?: ReactNode }) {
  const table = useRef<HTMLTableElement>(null);
  const { isAnimating } = useContext(StreamdownContext);
  const written = (delimiter: string) =>
    Papa.unparse(Array.from(table.current!.rows, row => Array.from(row.cells, cell => plain(cell.textContent.trim()))), { delimiter });
  function download() {
    // Excel only reads accents and emoji right with the mark in front.
    const href = URL.createObjectURL(new Blob([`\uFEFF${written(',')}`], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href, download: 'glacier-table.csv' }).click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }
  return <div>
    <div className="overflow-x-auto overflow-y-hidden"><table ref={table} className="w-full text-left text-sm tabular-nums">{children}</table></div>
    {!isAnimating && <div className="flex justify-end pt-1 text-muted-foreground">
      <CopyButton text={() => written('\t')} label="Copy table" />
      <Button variant="ghost" size="icon-sm" aria-label="Download table" title="Download table" onClick={download}><Download /></Button>
    </div>}
  </div>;
}

const Heading: Components['h1'] = ({ children }) => <p className="font-semibold text-foreground">{children}</p>;
const components: Components = {
  h1: Heading, h2: Heading, h3: Heading, h4: Heading, h5: Heading, h6: Heading,
  p: ({ children }) => <p>{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  a: ({ href = '', children }) => /^\/(?![/\\])/.test(href) ? <Link href={href} className={LINK}>{children}</Link>
    : HOSTS.test(href) ? <a href={href} target="_blank" rel="noreferrer noopener" className={LINK}>{children}</a> : <>{children}</>,
  img: ({ alt }) => <>{alt}</>,
  ul: ({ children }) => <ul className="list-disc space-y-1.5 pl-5 marker:text-muted-foreground">{children}</ul>,
  ol: ({ children, start }) => <ol start={start} className="list-decimal space-y-1.5 pl-5 marker:text-muted-foreground">{children}</ol>,
  li: ({ children }) => <li className="pl-1 [&>:is(ol,ul)]:mt-1.5">{children}</li>,
  blockquote: ({ children }) => <blockquote className="space-y-4 border-l-2 pl-4 text-muted-foreground">{children}</blockquote>,
  hr: () => <hr />,
  inlineCode: ({ children }) => <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-sm">{children}</code>,
  pre: ({ children }) => <pre className="overflow-x-auto rounded-md bg-muted px-3 py-2.5 font-mono text-sm">{children}</pre>,
  code: ({ children }) => <code>{children}</code>,
  table: ({ children }) => <Table>{children}</Table>,
  thead: ({ children }) => <thead>{children}</thead>,
  tbody: ({ children }) => <tbody>{children}</tbody>,
  tr: ({ children }) => <tr className="border-b">{children}</tr>,
  th: ({ children, className = '' }) => <th className={`h-9 pr-4 text-xs font-medium text-muted-foreground last:pr-0 ${className}`}>{children}</th>,
  td: ({ children, className = '' }) => <td className={`h-11 py-2 pr-4 last:pr-0 ${className}`}>{children}</td>,
};

export function Markdown({ text, live = false }: { text: string; live?: boolean }) {
  // A row still arriving would reflow the whole table, so a live one waits until it ends.
  return <Streamdown mode={live ? 'streaming' : 'static'} isAnimating={live} animated={{ duration: 160, stagger: 0 }} controls={false} linkSafety={{ enabled: false }}
    rehypePlugins={PLUGINS} components={components} className="space-y-4">{live ? text.replace(/(^|\n)[ \t]*\|[^\n]*$/, '$1') : text}</Streamdown>;
}
