'use client';

import { useActionState, useState, useTransition, type ComponentProps } from 'react';
import { Message } from '../../components/bits';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import type { Teammate } from '../../lib/people';
import { addTeammate, changeRole, removeTeammate } from './actions';
import { Invite, Joined, Manage, Remove, SignInNote } from './members';

const ROLES = {
  owner: ['Owner', 'Does everything, and is the only one who connects channels and changes the team, time zone and alerts.'],
  editor: ['Editor', 'Schedules and approves posts, answers comments and changes brands.'],
  contributor: ['Contributor', 'Writes drafts, which go out once an editor or the owner approves them.'],
  viewer: ['Viewer', 'Sees everything and can ask the assistant, but changes nothing.'],
} as const;

function RoleSelect(props: ComponentProps<typeof NativeSelect>) {
  return <NativeSelect name="role" aria-label="Role" {...props}>
    {(['editor', 'contributor', 'viewer'] as const).map(role => <NativeSelectOption key={role} value={role}>{ROLES[role][0]}</NativeSelectOption>)}
  </NativeSelect>;
}

/** Who can sign in to this workspace. Only the `owner` gets the controls; anyone else can leave. */
export function Team({ list, owner, address }: { list: Teammate[]; owner: boolean; address: string }) {
  const you = list.find(m => m.you && m.role !== 'owner');
  return <>
    {owner && <Invite title="Invite someone to your team" detail="They work in this workspace with you." action={addTeammate}><RoleSelect defaultValue="editor" /></Invite>}
    <div className="border-y">
      <Table aria-label="Team">
        <TableHeader>
          <TableRow>
            <TableHead>Person</TableHead>
            <TableHead>Role</TableHead>
            <TableHead className="hidden sm:table-cell">Status</TableHead>
            {owner && <TableHead><span className="sr-only">Actions</span></TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>{list.map(m => <TableRow key={m.id}>
          <TableCell className="max-w-[45vw] truncate font-medium" title={m.email}>{m.email}{m.you && <span className="font-normal text-muted-foreground"> (you)</span>}</TableCell>
          <TableCell className="text-muted-foreground">{ROLES[m.role][0]}</TableCell>
          <TableCell className="hidden sm:table-cell"><Joined {...m} /></TableCell>
          {owner && <TableCell className="w-12 text-right">{m.role !== 'owner' && <Manage email={m.email}>
            <Role key={m.role} member={m} />
            <Remove id={m.id} joined={!!m.joined} action={removeTeammate} label="Remove from the team"
              warning="Removing them ends their access at once, along with any AI apps they connected, and deletes their chats with Glacier. Their drafts and posts stay." />
          </Manage>}</TableCell>}
        </TableRow>)}</TableBody>
      </Table>
    </div>
    <dl className="grid gap-x-5 gap-y-2 @2xl/main:grid-cols-[auto_1fr]">{Object.values(ROLES).map(([name, detail]) => <div key={name} className="contents">
      <dt className="font-medium">{name}</dt><dd className="text-muted-foreground max-@2xl/main:-mt-2">{detail}</dd></div>)}</dl>
    {you && <Leave id={you.id} />}
    {owner && <SignInNote address={address} />}
  </>;
}

function Leave({ id }: { id: string }) {
  const [error, leave, leaving] = useActionState(removeTeammate, '');
  return <form action={leave} className="flex flex-col items-start gap-3 border-t pt-5">
    <input type="hidden" name="id" value={id} />
    <Label className="items-start leading-normal font-normal"><Checkbox name="confirm" required className="mt-0.5" /><span>Leave this team. This ends your access and deletes your chats with Glacier. Your drafts and posts stay.</span></Label>
    <Button type="submit" variant="destructive" disabled={leaving} aria-busy={leaving}>Leave</Button>
    <Message>{error}</Message>
  </form>;
}

function Role({ member: { id, role } }: { member: Teammate }) {
  const [problem, setProblem] = useState('');
  const [changing, change] = useTransition();
  const [choice, choose] = useState<string>(role);
  return <div className="flex flex-col gap-2 border-b p-4">
    <div className="flex items-center gap-2">
      <RoleSelect value={choice} onChange={e => choose(e.target.value)} />
      {choice !== role && <Button disabled={changing} aria-busy={changing}
        onClick={() => change(async () => setProblem(await changeRole(id, choice).catch(() => 'Could not be confirmed. Reload the page.')))}>Save role</Button>}
    </div>
    <p className="text-muted-foreground">{ROLES[choice as keyof typeof ROLES][1]}</p>
    <Message>{problem}</Message>
  </div>;
}
