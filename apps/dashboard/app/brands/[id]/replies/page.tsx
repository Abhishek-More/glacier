import { cacheLife } from 'next/cache';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { Jump } from '../../../../components/client';
import { Column, Group, Row } from '../../../../components/settings';
import { Fresh, Shell, ShellLoading } from '../../../../components/shell';
import { Button } from '../../../../components/ui/button';
import { bankFor, isId, replyVideos } from '../../../../lib/comments';
import { can } from '../../../../lib/studio';
import { BankEditor } from '../../bank-editor';

type Props = PageProps<'/brands/[id]/replies'>;
const FRAME = { section: '/brands', flush: true } as const;

/** What Glacier may post for a brand, or with ?video= only under that video. */
export default function Page({ params, searchParams }: Props) {
  return <><Suspense fallback={<ShellLoading {...FRAME} />}><Loaded params={params} searchParams={searchParams} /></Suspense><Fresh /></>;
}

async function Loaded({ params, searchParams }: Props) {
  'use cache: private';
  cacheLife('page');
  const [{ id }, { video }] = await Promise.all([params, searchParams]);
  if (!isId(id)) notFound();
  const wanted = isId(video) ? video : null;
  const [view, videos, editor] = await Promise.all([bankFor(wanted ? { video: wanted } : { brand: id }), wanted ? [] : replyVideos(id), can('editor')]);
  if (!view || view.brandId !== id) notFound();
  const page = `/brands/${id}/replies`;
  const href = (video: string) => `${page}?video=${video}`;
  const own = videos.filter(v => v.has_bank), others = videos.filter(v => !v.has_bank);
  const back = wanted ? { href: page, label: 'First comment and replies' } : { href: `/brands/${id}`, label: view.brand };
  return <Shell {...FRAME} title={view.video?.title ?? 'First comment and replies'} back={back}><Column>
    <BankEditor key={`${wanted ?? id}-${view.bank?.version ?? 'new'}`} {...view} editor={editor} />
    {videos.length > 0 && <Group title="Different for one video" detail="Used first for that video.">
      {own.map(v => <Row key={v.id} title={v.title}>
        <Button variant="outline" nativeButton={false} render={<Link href={href(v.id)} aria-label={`Replies for ${v.title}`} />}>{editor ? 'Edit' : 'See'}</Button>
      </Row>)}
      {/* A native select, because a brand can have hundreds of videos. */}
      {others.length > 0 && editor && <div className="px-3.5 py-3"><Jump label="Choose video" value="" options={[{ value: '', label: 'Choose video', href: page }, ...others.map(v => ({ value: v.id, label: v.title, href: href(v.id) }))]} /></div>}
    </Group>}
  </Column></Shell>;
}
