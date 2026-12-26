'use client';

import { Ellipsis, UserPlus } from 'lucide-react';
import { useActionState, useState, useTransition, type ComponentProps } from 'react';
import { Status } from '../../components/bits';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from '../../components/ui/popover';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { ago } from '../../lib/format';
import type { Teammate } from '../../lib/people';
import { addTeammate, changeRole, removeTeammate } from './actions';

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
  const [result, run, pending] = useActionState(addTeammate, null);
  return <>
    {owner && <section className="rounded-2xl border bg-card px-5 py-5 @xl/main:px-6">
      <h2 className="text-lg font-semibold tracking-tight">Invite someone to your team</h2>
      <p className="text-muted-foreground">They work in this workspace with you. Use the address of their Google account.</p>
      <form action={run} className="mt-4 flex max-w-2xl flex-wrap gap-2">
        <Input name="email" type="email" required maxLength={254} aria-label="Google account address" placeholder="name@gmail.com" className="min-w-52 flex-1" />
        <RoleSelect defaultValue="editor" />
        <Button type="submit" disabled={pending} aria-busy={pending}><UserPlus />Invite</Button>
      </form>
      {result && <p role={result.ok ? 'status' : 'alert'} className={result.ok ? 'mt-3 wrap-anywhere text-muted-foreground' : 'mt-3 wrap-anywhere text-destructive'}>{result.text}</p>}
    </section>}
    <div className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
      <Table aria-label="Team">
        <TableHeader>
          <TableRow className="bg-sidebar hover:bg-sidebar [&_th]:h-[42px] [&_th]:text-[13px] [&_th]:text-muted-foreground">
            <TableHead className="pl-4 md:pl-5">Person</TableHead>
            <TableHead>Role</TableHead>
            <TableHead className="hidden sm:table-cell">Status</TableHead>
            {owner && <TableHead><span className="sr-only">Actions</span></TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>{list.map(m => <TableRow key={m.id}>
          <TableCell className="max-w-[45vw] truncate py-4 pl-4 font-medium md:pl-5" title={m.email}>{m.email}{m.you && <span className="font-normal text-muted-foreground"> (you)</span>}</TableCell>
          <TableCell>{ROLES[m.role][0]}</TableCell>
          <TableCell className="hidden sm:table-cell">{m.joined ? <Status tone="success">Joined {ago(m.joined)}</Status> : <Status tone="neutral">Invited {ago(m.invited)}</Status>}</TableCell>
          {owner && <TableCell className="w-12 pr-3 md:pr-5">{m.role !== 'owner' && <Manage key={m.role} member={m} />}</TableCell>}
        </TableRow>)}</TableBody>
      </Table>
    </div>
    <dl className="grid gap-x-5 gap-y-2 @2xl/main:grid-cols-[auto_1fr]">{Object.values(ROLES).map(([name, detail]) => <div key={name} className="contents">
      <dt className="font-medium">{name}</dt><dd className="text-muted-foreground max-@2xl/main:-mt-2">{detail}</dd></div>)}</dl>
    {you && <Leave id={you.id} />}
    {owner && <p className="text-muted-foreground">Glacier doesn’t email invites. Send people to <span className="font-medium text-foreground">{address}</span>, where they sign in with Google.</p>}
  </>;
}

function Leave({ id }: { id: string }) {
  const [error, leave, leaving] = useActionState(removeTeammate, '');
  return <form action={leave} className="flex flex-col items-start gap-3 border-t pt-5">
    <input type="hidden" name="id" value={id} />
    <Label className="items-start leading-normal font-normal"><Checkbox name="confirm" required className="mt-0.5" /><span>Leave this team. This ends your access and deletes your chats with Glacier. Your drafts and posts stay.</span></Label>
    <Button type="submit" variant="destructive" disabled={leaving} aria-busy={leaving}>Leave</Button>
    {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
  </form>;
}

function Manage({ member: { id, email, role, joined } }: { member: Teammate }) {
  const [problem, setProblem] = useState('');
  const [changing, change] = useTransition();
  const [error, remove, removing] = useActionState(removeTeammate, '');
  const [choice, choose] = useState<string>(role);
  return <Popover>
    <PopoverTrigger render={<Button variant="ghost" size="icon" aria-label={`Manage ${email}`} className="text-muted-foreground" />}><Ellipsis /></PopoverTrigger>
    <PopoverContent align="end" className="w-[min(26rem,calc(100vw-2rem))] gap-0 p-0">
      <PopoverHeader className="border-b px-5 py-3"><PopoverTitle className="truncate font-semibold">{email}</PopoverTitle></PopoverHeader>
      <div className="flex flex-col gap-2 border-b px-5 py-4">
        <div className="flex items-center gap-2">
          <RoleSelect value={choice} onChange={e => choose(e.target.value)} />
          {choice !== role && <Button disabled={changing} aria-busy={changing}
            onClick={() => change(async () => setProblem(await changeRole(id, choice).catch(() => 'Could not be confirmed. Reload the page.')))}>Save role</Button>}
        </div>
        <p className="text-[13px] text-muted-foreground">{ROLES[choice as keyof typeof ROLES][1]}</p>
        {problem && <p role="alert" className="text-[13px] text-destructive">{problem}</p>}
      </div>
      <form action={remove} className="flex flex-col gap-3 px-5 py-4">
        <input type="hidden" name="id" value={id} />
        {joined ? <>
          <p>Removing them ends their access at once, along with any AI apps they connected, and deletes their chats with Glacier. Their drafts and posts stay.</p>
          <Label className="items-start leading-normal font-normal"><Checkbox name="confirm" required className="mt-0.5" /><span>I understand this can’t be undone.</span></Label>
        </> : <p>They haven’t signed in yet, so nothing is lost.</p>}
        <Button type="submit" variant="destructive" disabled={removing} aria-busy={removing}>{joined ? 'Remove from the team' : 'Cancel invite'}</Button>
        {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
      </form>
    </PopoverContent>
  </Popover>;
}
