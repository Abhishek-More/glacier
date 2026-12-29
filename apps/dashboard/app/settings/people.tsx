'use client';

import Link from 'next/link';
import { Empty } from '../../components/bits';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import type { Person } from '../../lib/people';
import { invite, removePerson } from './actions';
import { Invite, Joined, Manage, Remove, SignInNote } from './members';

const GB = 1024 ** 3;

export function People({ list, address }: { list: Person[]; address: string }) {
  return <>
    <Invite title="Invite someone" detail="They get their own channels, posts and analytics, and never see yours." action={invite} />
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
          <TableCell><Joined {...p} /></TableCell>
          <TableCell className="hidden text-right tabular-nums md:table-cell">{p.channels}</TableCell>
          <TableCell className="hidden text-right tabular-nums md:table-cell">{p.posts}</TableCell>
          <TableCell className="hidden text-right tabular-nums lg:table-cell">${p.spent.toFixed(2)} of ${p.budget}</TableCell>
          <TableCell className="hidden text-right tabular-nums lg:table-cell">{(p.stored / GB).toFixed(1)} of {(p.limit / GB).toFixed(1)} GB</TableCell>
          <TableCell className="w-12 text-right"><Manage email={p.email}><Remove id={p.id} joined={!!p.joined} action={removePerson} label="Remove and delete everything"
            warning="Removing them signs their accounts out of Glacier and deletes their scheduled posts, comments, analytics, chats and uploaded videos. Posts that are already out stay on the platforms." /></Manage></TableCell>
        </TableRow>)}</TableBody>
      </Table>}
    </div>
    <SignInNote address={address}> To connect Facebook or Instagram, they each make their own free Meta app by following <Link href="/channels/meta" className="text-primary underline underline-offset-2">this guide</Link>.</SignInNote>
  </>;
}
