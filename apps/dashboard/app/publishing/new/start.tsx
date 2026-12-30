import { FileSpreadsheet, FolderOpen, Upload } from 'lucide-react';
import { useState } from 'react';
import { StillBox } from '../../../components/bits';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { ago, count } from '../../../lib/format';
import { cn } from '../../../lib/utils';
import type { Brand, Render } from './types';
import type { Unfinished } from './unfinished';
import { MAX_UPLOAD_BYTES } from './upload';

/** What Compose shows until there is a video. `children` go under the drop area. */
export function Start({ over, unfinished, onResume, onDiscard, onFiles, onFolder, brands, renders, onPick, template, children }: {
  /** Files are being dragged over the page. */
  over: boolean;
  unfinished: Unfinished | null; onResume: () => void; onDiscard: () => void;
  onFiles: () => void; onFolder: () => void;
  brands: Brand[]; renders: Render[]; onPick: (render: Render) => void;
  /** The address of an example sheet. */
  template: string;
  children?: React.ReactNode;
}) {
  return <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
    <div className="mx-auto flex w-full max-w-240 flex-col gap-7 px-4 py-5 md:px-5 md:py-7">
      {unfinished && <section aria-label="Unfinished post" className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b pb-5">
        <div className="min-w-48 flex-1">
          <p className="truncate font-medium" title={unfinished.name}>{unfinished.name}</p>
          <p className="text-muted-foreground">Unfinished post from {ago(unfinished.at)}. Starting another one replaces it.</p>
        </div>
        <Button variant="ghost" onClick={onDiscard}>Discard</Button>
        <Button variant="outline" onClick={onResume}>Resume</Button>
      </section>}
      <div className={cn('flex min-h-60 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-input p-6 text-center md:min-h-72', over && 'border-ring bg-muted')}>
        <Upload size={20} className="mb-2 text-muted-foreground" aria-hidden />
        <h2 className="text-xl font-semibold tracking-tight">Drop your videos here</h2>
        <p className="text-balance text-muted-foreground">One opens ready to write. Several open as a list. MP4, up to {MAX_UPLOAD_BYTES / 1024 / 1024} MB each.</p>
        <div className="flex flex-wrap justify-center gap-2 pt-3">
          <Button size="lg" onClick={onFiles}>Choose files</Button>
          {/* Phones have no folders to give. */}
          <Button size="lg" variant="outline" className="pointer-coarse:hidden" onClick={onFolder}>Choose a folder</Button>
        </div>
      </div>
      {children}
      {renders.length > 0 && <Library brands={brands} renders={renders} onPick={onPick} />}
      <div className="grid gap-5 sm:grid-cols-2 sm:gap-8">
        <div className="flex gap-3"><FolderOpen size={16} className="mt-px shrink-0 text-muted-foreground" aria-hidden />
          <div><h3 className="font-medium">One folder per brand</h3><p className="text-muted-foreground">Name each folder after a brand to sort the videos for you.</p></div></div>
        <div className="flex gap-3"><FileSpreadsheet size={16} className="mt-px shrink-0 text-muted-foreground" aria-hidden />
          <div><h3 className="font-medium">Details already in a sheet?</h3><p className="text-muted-foreground">Drop a CSV with titles, captions, brands and times.{' '}
            <a href={template} download="glacier-videos.csv" className="font-medium text-primary hover:underline">Download the template</a></p></div></div>
      </div>
    </div>
  </div>;
}

const FIRST = 14;

/** Finished videos that automation didn't post. */
function Library({ brands, renders, onPick }: { brands: Brand[]; renders: Render[]; onPick: (render: Render) => void }) {
  const [term, setTerm] = useState('');
  const [brand, setBrand] = useState('');
  const [all, setAll] = useState(false);
  const query = term.trim().toLowerCase();
  const found = renders.filter(r => (!brand || brand === r.brandId) && (!query || `${r.title} ${r.tip}`.toLowerCase().includes(query)));
  const owners = brands.filter(b => renders.some(r => r.brandId === b.id));
  return <section aria-label="Videos" className="flex flex-col gap-4">
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="mr-auto text-base font-semibold">Or pick one from Videos</h2>
      <SearchInput className="w-48 max-sm:order-last max-sm:w-full" placeholder="Search videos" aria-label="Search videos" value={term} onChange={e => setTerm(e.target.value)} />
      {owners.length > 1 && <NativeSelect aria-label="Filter videos by brand" className="max-w-44" value={brand} onChange={e => setBrand(e.target.value)}>
        <NativeSelectOption value="">All brands</NativeSelectOption>
        {owners.map(b => <NativeSelectOption key={b.id} value={b.id}>{b.name}</NativeSelectOption>)}
      </NativeSelect>}
    </div>
    {found.length ? <ul className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-x-4 gap-y-5">
      {found.slice(0, all ? undefined : FIRST).map(r => <li key={r.id} className="min-w-0">
        <button type="button" onClick={() => onPick(r)} className="flex w-full cursor-pointer flex-col gap-2 rounded-lg text-left focus-ring">
          <StillBox src={r.preview} className="aspect-[9/16] w-full" />
          <span className="block w-full"><span className="block truncate font-medium" title={r.title}>{r.title}</span>
            <span className="block truncate text-muted-foreground">{r.postedTo.length ? `On ${count(r.postedTo.length, 'channel')}` : brands.find(b => b.id === r.brandId)?.name}</span></span>
        </button>
      </li>)}
    </ul> : <p role="status" className="py-3 text-muted-foreground">No matching videos.</p>}
    {!all && found.length > FIRST && <Button variant="outline" className="self-start" onClick={() => setAll(true)}>Show {found.length - FIRST} more</Button>}
  </section>;
}
