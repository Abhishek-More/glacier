import { useState } from 'react';
import { ChipField } from '../../../components/chip-field';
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
    <ChipField label="Add hashtag" placeholder="Add hashtag" chips={tags} draft={draft} onDraft={text => (/[\s,]/.test(text) ? add(text) : setDraft(text))}
      onAdd={() => add(draft)} onRemove={index => onChange(tags.filter((_, i) => i !== index).join(' '))} />
  </div>;
}
