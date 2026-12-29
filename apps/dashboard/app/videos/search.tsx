'use client';

import { Search } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '../../components/ui/button';
import { SearchInput } from '../../components/ui/input';

/** A button that opens the search field. `children` are hidden inputs with the other filters. Give it `q` as its key, so it follows the address. */
export function SearchField({ q, children }: { q?: string; children: ReactNode }) {
  const [open, setOpen] = useState(!!q);
  const button = useRef<HTMLButtonElement>(null);
  if (!open) return <Button ref={button} variant="ghost" size="icon" aria-label="Search videos" title="Search videos" onClick={() => setOpen(true)}><Search /></Button>;
  // `peer`: the page hides the other header controls on phones while this has focus, to fit a wider field.
  return <form action="/videos" role="search" className="peer w-56 max-sm:w-28 max-sm:focus-within:w-56 md:max-lg:w-44">
    <SearchInput name="q" defaultValue={q} autoFocus={!q} placeholder="Search by title or tip" aria-label="Search videos"
      onBlur={event => { if (!q && !event.target.value) setOpen(false); }}
      onKeyDown={event => {
        if (event.key !== 'Escape' || q || event.nativeEvent.isComposing) return;
        flushSync(() => setOpen(false));
        button.current?.focus();
      }} />
    {children}
  </form>;
}
