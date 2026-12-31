'use client';

import { PLANS } from '@glacier/database/plans';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { Empty, Message } from '../../components/bits';
import { Button } from '../../components/ui/button';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import type { Person } from '../../lib/people';
import { changePlan, invite, removePerson } from './actions';
import { Invite, Joined, Manage, Remove, SignInNote } from './members';

const GB = 1e9;

export function People({ list, address }: { list: Person[]; address: string }) {
  return <>
    <Invite title="Invite someone" detail="They get their own channels, posts and analytics, and never see yours." action={invite} />
    <div className="border-y">
      {!list.length ? <Empty>Nobody invited yet.</Empty> : <Table aria-label="People">
        <TableHeader>
          <TableRow>
            <TableHead>Person</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="hidden sm:table-cell">Plan</TableHead>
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
          <TableCell className="hidden text-muted-foreground sm:table-cell">{PLANS[p.plan].name}</TableCell>
          <TableCell className="hidden text-right tabular-nums md:table-cell">{p.channels}</TableCell>
          <TableCell className="hidden text-right tabular-nums md:table-cell">{p.posts}</TableCell>
          <TableCell className="hidden text-right tabular-nums lg:table-cell">${p.spent.toFixed(2)} of ${p.budget}</TableCell>
          <TableCell className="hidden text-right tabular-nums lg:table-cell">{(p.stored / GB).toFixed(1)} of {(p.limit / GB).toFixed(1)} GB</TableCell>
          <TableCell className="w-12 text-right"><Manage email={p.email}><ChangePlan key={p.plan} person={p} /><Remove id={p.id} joined={!!p.joined} action={removePerson} label="Remove and delete everything"
            warning="Removing them disconnects their channels and deletes their scheduled posts, comments, analytics, chats and uploaded videos. Posts that are already out stay on the platforms." /></Manage></TableCell>
        </TableRow>)}</TableBody>
      </Table>}
    </div>
    <SignInNote address={address}> To connect Facebook or Instagram, they each make their own free Meta app by following <Link href="/brands/meta" className="text-primary underline underline-offset-2">this guide</Link>.</SignInNote>
  </>;
}

function ChangePlan({ person: { id, plan } }: { person: Person }) {
  const [problem, setProblem] = useState('');
  const [changing, change] = useTransition();
  const [choice, choose] = useState<string>(plan);
  return <div className="flex flex-col gap-2 border-b p-4">
    <div className="flex items-center gap-2">
      <NativeSelect aria-label="Plan" value={choice} onChange={e => choose(e.target.value)}>
        {Object.entries(PLANS).map(([key, { name }]) => <NativeSelectOption key={key} value={key}>{name}</NativeSelectOption>)}
      </NativeSelect>
      {choice !== plan && <Button disabled={changing} aria-busy={changing}
        onClick={() => change(async () => setProblem(await changePlan(id, choice).catch(() => 'Could not be confirmed. Reload the page.')))}>Save plan</Button>}
    </div>
    <p className="text-muted-foreground">Also sets their AI and storage limits. Over a limit, they keep what they have but can’t add more.</p>
    <Message>{problem}</Message>
  </div>;
}
