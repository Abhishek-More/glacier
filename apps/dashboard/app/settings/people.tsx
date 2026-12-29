'use client';

import { Ellipsis, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useActionState } from 'react';
import { Empty, Status } from '../../components/bits';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from '../../components/ui/popover';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { ago } from '../../lib/format';
import type { Person } from '../../lib/people';
import { invite, removePerson } from './actions';

const GB = 1024 ** 3;

export function People({ list, address }: { list: Person[]; address: string }) {
  const [result, run, pending] = useActionState(invite, null);
  return <>
    <section className="rounded-lg border bg-card p-4">
      <h2 className="text-base font-semibold">Invite someone</h2>
      <p className="mt-1 text-muted-foreground">They get their own channels, posts and analytics, and never see yours. Use the address of their Google account.</p>
      <form action={run} className="mt-4 flex max-w-xl flex-wrap gap-2">
        <Input name="email" type="email" required maxLength={254} aria-label="Google account address" placeholder="name@gmail.com" className="min-w-52 flex-1" />
        <Button type="submit" disabled={pending} aria-busy={pending}><UserPlus />Invite</Button>
      </form>
      {result && <p role={result.ok ? 'status' : 'alert'} className={result.ok ? 'mt-3 wrap-anywhere text-muted-foreground' : 'mt-3 text-destructive'}>{result.text}</p>}
    </section>
    <div className="border-y">
      {!list.length ? <Empty>Nobody invited yet.</Empty> : <Table aria-label="People">
        <TableHeader>
          <TableRow>
            <TableHead>Person</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="hidden text-right md:table-cell">Channels</TableHead>
            <TableHead className="hidden text-right md:table-cell">Posts, 30 days</TableHead>
            <TableHead className="hidden text-right lg:table-cell">AI this month</TableHead>
            <TableHead className="hidden text-right lg:table-cell">Storage</TableHead>
            <TableHead><span className="sr-only">Actions</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>{list.map(p => <TableRow key={p.id}>
          <TableCell className="max-w-[45vw] truncate font-medium" title={p.email}>{p.email}</TableCell>
          <TableCell>{p.joined ? <Status tone="success">Joined {ago(p.joined)}</Status> : <Status tone="neutral">Invited {ago(p.invited)}</Status>}</TableCell>
          <TableCell className="hidden text-right tabular-nums md:table-cell">{p.channels}</TableCell>
          <TableCell className="hidden text-right tabular-nums md:table-cell">{p.posts}</TableCell>
          <TableCell className="hidden text-right tabular-nums lg:table-cell">${p.spent.toFixed(2)} of ${p.budget}</TableCell>
          <TableCell className="hidden text-right tabular-nums lg:table-cell">{(p.stored / GB).toFixed(1)} of {(p.limit / GB).toFixed(1)} GB</TableCell>
          <TableCell className="w-12 text-right"><Remove person={p} /></TableCell>
        </TableRow>)}</TableBody>
      </Table>}
    </div>
    <p className="text-muted-foreground">Glacier doesn’t email invites. Send people to <span className="font-medium text-foreground">{address}</span>, where they sign in with Google. To connect Facebook or Instagram, they each make their own free Meta app by following <Link href="/channels/meta" className="text-primary underline underline-offset-2">this guide</Link>.</p>
  </>;
}

function Remove({ person: { id, email, joined } }: { person: Person }) {
  const [error, run, pending] = useActionState(removePerson, '');
  return <Popover>
    <PopoverTrigger render={<Button variant="ghost" size="icon" aria-label={`Manage ${email}`} />}><Ellipsis /></PopoverTrigger>
    <PopoverContent align="end" className="w-[min(26rem,calc(100vw-2rem))] gap-0 p-0">
      <PopoverHeader className="border-b px-4 py-3"><PopoverTitle className="truncate font-semibold">{email}</PopoverTitle></PopoverHeader>
      <form action={run} className="flex flex-col gap-3 p-4">
        <input type="hidden" name="id" value={id} />
        {joined ? <>
          <p>Removing them signs their accounts out of Glacier and deletes their scheduled posts, comments, analytics, chats and uploaded videos. Posts that are already out stay on the platforms.</p>
          <Label className="items-start leading-normal font-normal"><Checkbox name="confirm" required className="mt-0.5" /><span>I understand this can’t be undone.</span></Label>
        </> : <><input type="hidden" name="confirm" value="on" /><p>They haven’t signed in yet, so nothing is lost.</p></>}
        <Button type="submit" variant="destructive" disabled={pending} aria-busy={pending}>{joined ? 'Remove and delete everything' : 'Cancel invite'}</Button>
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </form>
    </PopoverContent>
  </Popover>;
}
