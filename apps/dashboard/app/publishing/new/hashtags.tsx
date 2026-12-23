import { X } from 'lucide-react';
import { useState } from 'react';

const TAG = /#[\p{L}\p{N}_]+/gu;

/** Splits hashtags, adds missing #s and drops repeats, including any already in `body`. */
export function tagList(raw: string, body = '') {
  const seen = new Set(body.match(TAG)?.map(t => t.toLowerCase()));
  return raw.split(/[\s,]+/).flatMap(part => {
    const tag = part.startsWith('#') ? part : `#${part}`;
    const key = tag.toLowerCase();
    if (tag === '#' || seen.has(key)) return [];
    seen.add(key);
    return tag;
  });
}

/** Separates closing lines made only of hashtags from the text above them. */
export function splitTags(text: string) {
  const [closing = ''] = text.match(/(?:^|\n)\s*(?:#[\p{L}\p{N}_]+\s*)+$/u) ?? [];
  return { body: text.slice(0, text.length - closing.length).trim(), tags: closing.trim() };
}

/** Hashtags as removable chips. Space, comma, Enter or leaving the field adds what was typed. */
export function Hashtags({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [draft, setDraft] = useState('');
  const tags = tagList(value);
  function add(text: string) {
    setDraft('');
    if (text.trim()) onChange(tagList(`${value} ${text}`).join(' '));
  }
  return <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
    {tags.map(tag => <span key={tag} className="flex h-7 max-w-full items-center rounded-md bg-tint pl-2 text-sm font-medium text-primary">
      <span className="truncate">{tag}</span>
      <button type="button" aria-label={`Remove ${tag}`} onClick={() => onChange(tags.filter(t => t !== tag).join(' '))}
        className="grid h-full w-6 shrink-0 place-items-center rounded-md opacity-70 hover:opacity-100"><X size={13} /></button>
    </span>)}
    <input aria-label="Add hashtag" data-slot="input-group-control" placeholder="Add hashtag" value={draft}
      className="h-7 min-w-24 flex-1 bg-transparent px-1 text-sm text-foreground outline-none placeholder:text-muted-foreground"
      onChange={e => (/[\s,]/.test(e.target.value) ? add(e.target.value) : setDraft(e.target.value))}
      onBlur={() => add(draft)}
      onKeyDown={e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          add(draft);
        }
        if (e.key === 'Backspace' && !draft && tags.length) onChange(tags.slice(0, -1).join(' '));
      }} />
  </div>;
}
