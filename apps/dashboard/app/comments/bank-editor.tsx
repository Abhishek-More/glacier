'use client';

import { ArrowUpRight, Check, Pencil, Plus, X } from 'lucide-react';
import Link from 'next/link';
import { useActionState, useState } from 'react';
import { Status } from '../../components/bits';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';
import type { Bank, Reply } from '../../lib/comments';
import { approveBank, revokeBank, saveBank, type Result } from './actions';
import { Note } from './controls';

type Topic = { name: string; description: string; keyword: string; variations: string[] };
function groupTopics(replies: Reply[]) {
  const groups = new Map<string, Topic>();
  for (const { intent, description, keyword, text } of replies) {
    const topic = groups.get(intent);
    if (topic) topic.variations.push(text);
    else groups.set(intent, { name: intent[0] + intent.slice(1).toLowerCase().replaceAll('_', ' '), description, keyword, variations: [text] });
  }
  return [...groups.values()];
}

/** Everyone can read a set. Only an `editor` gets the buttons that change it. */
export function BankEditor({ brand, brandId, video, bank, editor }: {
  brand: string; brandId: string; video: { id: string; title: string } | null; bank: Bank | null; editor: boolean;
}) {
  const [topics, setTopics] = useState(() => groupTopics(bank?.replies ?? []));
  const [first, setFirst] = useState(bank?.first_comment ?? '');
  const [editing, setEditing] = useState<number | 'first' | null>(bank || !editor ? null : 'first');
  const [dirty, setDirty] = useState(false);
  const [result, run, pending] = useActionState(async (_: Result, data: FormData) => {
    const action = data.get('action');
    if (action === 'approve') return approveBank(null, data);
    if (action === 'revoke') return revokeBank(null, data);
    const names = new Set<string>();
    const replies: Reply[] = [];
    for (const topic of topics) {
      const intent = topic.name.trim().toUpperCase().replaceAll(' ', '_');
      if (names.has(intent)) return { ok: false, text: 'Use distinct topic names. Add variations under the same topic.' };
      names.add(intent);
      for (const text of topic.variations) replies.push({ intent, description: topic.description, keyword: topic.keyword, text });
    }
    data.set('first_comment', first);
    data.set('replies', JSON.stringify(replies));
    try {
      return await saveBank(data);
    } catch {
      return { ok: false, text: 'Save could not be confirmed. Reload and check the set before trying again.' };
    }
  }, null);
  const update = (i: number, patch: Partial<Topic>) => {
    setTopics(topics.map((t, j) => i === j ? { ...t, ...patch } : t));
    setDirty(true);
  };
  const count = topics.reduce((sum, topic) => sum + topic.variations.length, 0);
  const editButton = (index: number | 'first') => editor && <Button type="button" variant="ghost" className="text-muted-foreground" onClick={() => setEditing(index === editing ? null : index)}>
    {index === editing ? <><Check />Done</> : <><Pencil />Edit</>}
  </Button>;
  return <form action={run}>
    {bank ? <><input type="hidden" name="id" value={bank.id} /><input type="hidden" name="version" value={bank.version} /></>
      : video ? <input type="hidden" name="video" value={video.id} /> : <input type="hidden" name="brand" value={brandId} />}
    <div className="space-y-2.5 border-b py-6">
      <div className="flex items-center gap-3 font-medium text-muted-foreground">{brand}
        <Status tone={bank?.approved_at ? 'success' : 'warning'}>{bank?.approved_at ? 'Approved' : bank ? 'Draft' : 'New set'}</Status>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-2xl font-semibold tracking-tight">{video?.title ?? 'Brand default'}</h2>
        {video && <Link className="flex items-center gap-1 font-medium text-primary" href={`/videos/${video.id}`}>Open video <ArrowUpRight size={16} /></Link>}
      </div>
      <p className="text-muted-foreground">{video ? `Once approved, these replies take priority over ${brand} defaults for this video.` : 'Used for manual posts and topics not covered by a video’s approved replies.'}</p>
    </div>
    <fieldset disabled={pending}>
      <div className="space-y-2 border-b py-5">
        <div className="flex items-center justify-between"><h3 className="text-[17px] font-semibold">First comment</h3>{editButton('first')}</div>
        {editing === 'first' ? <Textarea aria-label="First comment" maxLength={500} value={first} onChange={e => { setFirst(e.target.value); setDirty(true); }}
          placeholder={video ? 'Leave empty to use the approved brand default.' : 'Posted once on each new post. Leave empty for none.'} />
          : <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{first || (video ? 'Use the approved brand default.' : 'No first comment.')}</p>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 pt-5 pb-2">
        <h3 className="text-lg font-semibold">Replies by topic</h3>
        {editor && <Button type="button" variant="outline" disabled={count >= 40} onClick={() => {
          setEditing(topics.length); setDirty(true);
          setTopics([...topics, { name: '', description: '', keyword: '', variations: [''] }]);
        }}><Plus />Add topic</Button>}
      </div>
      {topics.map((topic, i) => <div key={i} className="space-y-2.5 border-b py-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h4 className="text-[15px] font-semibold">{topic.name || 'New topic'}</h4>
            {editing !== i && <span className="text-muted-foreground">{topic.description}{topic.keyword && ` · Exact word: ${topic.keyword}`}</span>}
          </div>{editButton(i)}
        </div>
        {editing !== i ? topic.variations.map((text, j) => <p key={j} className="border-l-2 border-primary/25 pl-3 text-[15px] leading-relaxed whitespace-pre-wrap">{text || 'Empty reply'}</p>)
          : <div className="grid gap-3 @3xl/main:grid-cols-2">
            <Label className="flex-col items-stretch">Topic name<Input required maxLength={40} value={topic.name} placeholder="Heel slipping" onChange={e => update(i, { name: e.target.value })} /></Label>
            <Label className="flex-col items-stretch">Exact keyword (optional)<Input maxLength={40} pattern="[A-Za-z0-9]*" value={topic.keyword} onChange={e => update(i, { keyword: e.target.value })} /></Label>
            <Label className="col-span-full flex-col items-stretch">When to use it<Input required maxLength={200} value={topic.description} placeholder="Asks why their heel comes off" onChange={e => update(i, { description: e.target.value })} /></Label>
            {topic.variations.map((text, j) => <div key={j} className="col-span-full flex items-center gap-2">
              <Textarea required aria-label={`Reply ${j + 1}`} placeholder="Exact public reply" maxLength={500} value={text} onChange={e => update(i, { variations: topic.variations.with(j, e.target.value) })} />
              {topic.variations.length > 1 && <Button type="button" variant="ghost" size="icon" aria-label={`Remove reply ${j + 1}`} onClick={() => update(i, { variations: topic.variations.filter((_, k) => j !== k) })}><X /></Button>}
            </div>)}
            <div className="col-span-full flex flex-wrap justify-between gap-2">
              <Button type="button" variant="ghost" className="text-primary" disabled={count >= 40} onClick={() => update(i, { variations: [...topic.variations, ''] })}><Plus />Add variation</Button>
              <Button type="button" variant="ghost" className="text-destructive" onClick={() => { setTopics(topics.filter((_, j) => i !== j)); setEditing(null); setDirty(true); }}>Remove topic</Button>
            </div>
          </div>}
      </div>)}
      <div className="flex flex-wrap items-center justify-between gap-3 py-6">
        <div><p className="text-[15px] font-semibold">{first.trim() && '1 first comment and '}{count} {count === 1 ? 'reply' : 'replies'}</p>
          <p className="mt-1 text-muted-foreground">{!editor ? 'Only an editor or the owner can change these.'
            : bank?.approved_at ? 'Saving changes removes approval until you approve again.' : 'Only the saved version can be approved.'}</p></div>
        {!editor ? null : dirty || !bank ? <div className="flex gap-2">
          {dirty && <Button variant="outline" type="button" onClick={() => { setTopics(groupTopics(bank?.replies ?? [])); setFirst(bank?.first_comment ?? ''); setEditing(null); setDirty(false); }}>Discard changes</Button>}
          <Button type="submit" name="action" value="save" size="lg" disabled={!dirty}>Save draft</Button>
        </div> : bank.approved_at ? <Button type="submit" name="action" value="revoke" variant="destructive">Revoke approval</Button>
          : <Button type="submit" name="action" value="approve" size="lg" disabled={!count && !first.trim()}><Check />Approve set</Button>}
      </div>
      <Note result={result} />
    </fieldset>
  </form>;
}
