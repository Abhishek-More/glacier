import { X } from 'lucide-react';
import { useState } from 'react';
import { tagList } from '../../../lib/hashtags';

/** Hashtags as removable chips. Space, comma, Enter or leaving the field adds what was typed. */
export function Hashtags({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [draft, setDraft] = useState('');
  const tags = tagList(value);
  function add(text: string) {
    setDraft('');
    if (text.trim()) onChange(tagList(`${value} ${text}`).join(' '));
  }
  return <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
    {tags.map(tag => <span key={tag} className="flex h-6 max-w-full items-center rounded-md border border-input pl-2 font-medium text-foreground max-md:h-7">
      <span className="truncate">{tag}</span>
      <button type="button" aria-label={`Remove ${tag}`} onClick={() => onChange(tags.filter(t => t !== tag).join(' '))}
        className="grid h-full w-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:text-foreground"><X size={13} /></button>
    </span>)}
    <input aria-label="Add hashtag" data-slot="input-group-control" placeholder="Add hashtag" value={draft}
      className="h-6 min-w-24 flex-1 bg-transparent px-1 text-foreground outline-none placeholder:text-muted-foreground max-md:h-7 max-md:text-base"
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
