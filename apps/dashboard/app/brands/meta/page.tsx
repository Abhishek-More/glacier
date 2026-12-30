import { meta_apps } from '@glacier/database/schema';
import { ArrowUpRight, Check } from 'lucide-react';
import { headers } from 'next/headers';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { CopyButton } from '../../../components/client';
import { PlatformIcon } from '../../../components/platform-icon';
import { Shell, ShellLoading } from '../../../components/shell';
import { buttonVariants } from '../../../components/ui/button';
import { isStudio, read, UUID } from '../../../lib/data';
import { can, publicOrigin } from '../../../lib/studio';
import { connectHref } from '../connection';
import { Keys, RemoveApp } from './form';

const META = 'https://developers.facebook.com/apps/';
/** What lib/connections.ts asks for beyond what Meta's two use cases turn on by themselves. */
const PAGE_PERMISSIONS = ['pages_manage_posts', 'pages_manage_engagement', 'pages_read_engagement', 'pages_read_user_content', 'read_insights'];
const INSTAGRAM_PERMISSIONS = ['instagram_basic', 'instagram_content_publish', 'instagram_manage_comments', 'instagram_manage_insights'];

export default function Page({ searchParams }: PageProps<'/brands/meta'>) {
  const frame = { section: '/brands', title: 'Set up Facebook and Instagram' } as const;
  return <Suspense fallback={<ShellLoading {...frame} />}><Shell {...frame} back={{ href: '/brands', label: 'Brands' }}><Guide searchParams={searchParams} /></Shell></Suspense>;
}

/** These describe the service Glacier Socials LLC runs, so nobody else's Glacier may hand them out. */
const HOSTED = 'https://dashboard.glaciersocials.com';
const legalPages = (origin: string) => ({
  privacy: process.env.PRIVACY_URL || (origin === HOSTED ? 'https://glaciersocials.com/privacy' : null),
  deletion: process.env.DATA_DELETION_URL || (origin === HOSTED ? 'https://glaciersocials.com/data-deletion' : null),
});

const Open = ({ href, children }: { href: string; children: string }) =>
  <a href={href} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'outline', size: 'lg', className: 'self-start' })}>{children}<ArrowUpRight aria-hidden /></a>;

const Away = ({ href, children }: { href: string; children: string }) =>
  <a href={href} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">{children}</a>;

const Value = ({ label, text }: { label?: string; text: string }) => <div>
  {label && <p className="pb-1 font-medium">{label}</p>}
  <div className="flex max-w-xl items-center justify-between gap-2 rounded-md bg-muted py-1 pr-1 pl-3"><span className="min-w-0 wrap-anywhere select-all">{text}</span><CopyButton text={text} /></div>
</div>;

const Todo = ({ children }: { children: ReactNode }) => <ol className="list-[lower-alpha] space-y-2 pl-5 marker:text-muted-foreground">{children}</ol>;

const Step = ({ n, title, children }: { n: number; title: string; children: ReactNode }) => <li className="flex gap-3 rounded-lg border bg-card p-4 @xl/main:p-5">
  <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-xs font-medium tabular-nums">{n}</span>
  <div className="flex min-w-0 flex-1 flex-col gap-4 leading-relaxed">
    <h2 className="pt-px text-base font-semibold">{title}</h2>
    {children}
  </div>
</li>;

const Fix = ({ title, children }: { title: string; children: ReactNode }) => <details className="px-4 py-3">
  <summary className="cursor-pointer font-medium">{title}</summary><div className="pt-2 leading-relaxed text-muted-foreground">{children}</div></details>;

async function Guide({ searchParams }: Pick<PageProps<'/brands/meta'>, 'searchParams'>) {
  const [studio, owner, { brand: asked }] = await Promise.all([isStudio(), can('owner'), searchParams]);
  // The brand someone was connecting when they were sent here.
  const brand = typeof asked === 'string' && UUID.test(asked) ? asked : null;
  const [app] = studio ? [] : await read(async tx => tx.select({ app_id: meta_apps.app_id, name: meta_apps.name }).from(meta_apps));
  // Straight to the right page once the app is known. Before that, Meta's list of apps.
  const link = (path: string) => app ? `${META}${app.app_id}/${path}/` : META;
  const origin = publicOrigin(await headers());
  const { privacy, deletion } = legalPages(origin);
  return <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
    <div className="space-y-2 leading-relaxed">
      <p>Meta owns Facebook and Instagram. Before Glacier can post for you, Meta wants you to have your own “app”. It’s just a page of settings on Meta’s website. It’s free, there’s no coding, and you only do this once.</p>
      <p className="text-muted-foreground">Use a computer and keep this page open next to Meta’s. Words in <b className="text-foreground">bold</b> are what to look for on Meta’s pages. Meta changes its pages now and then, so a button may be named slightly differently.</p>
      {studio && <p className="rounded-lg bg-muted px-4 py-3">This is the guide people you invite follow. Your own Pages use the Meta app from Glacier’s settings file, so you don’t need it.</p>}
    </div>

    <ol className="flex flex-col gap-4">
      <Step n={1} title="Check you have these">
        <ul className="list-disc space-y-2 pl-5">
          <li><b>A Facebook Page</b> you manage. A personal profile won’t work. <Away href="https://www.facebook.com/pages/create">Create a Page</Away></li>
          <li><b>For Instagram, a professional account.</b> It’s free to switch in the Instagram app. <Away href="https://help.instagram.com/502981923235522">How to switch</Away></li>
          <li><b>Your Instagram linked to your Facebook Page.</b> <Away href="https://www.facebook.com/business/help/898752960195806">How to link them</Away></li>
        </ul>
        <p>Only want Facebook? Skip everything about Instagram.</p>
      </Step>

      <Step n={2} title="Create your app on Meta">
        <Open href={`${META}creation/`}>Open Meta</Open>
        <Todo>
          <li>Log in with the Facebook account that manages your Page.</li>
          <li>First time here? Meta asks you to sign up as a developer. Accept the terms, confirm your phone and email, and pick any job title.</li>
          <li>Give the app a name, such as “Sunny Bakery posts”. Meta doesn’t allow “Facebook”, “FB” or “Instagram” in it. Add your email and press <b>Next</b>.</li>
          <li>On the left, choose <b>Content management</b>. Tick <b>Manage everything on your Page</b> and <b>Manage messaging &amp; content on Instagram</b>. Press <b>Next</b>.</li>
          <li>Choose <b>I don’t want to connect a business portfolio yet</b>. Press <b>Next</b>.</li>
          <li>Press <b>Next</b> again, then <b>Create app</b>. Meta asks for your Facebook password.</li>
        </Todo>
      </Step>

      <Step n={3} title="Copy two codes into Glacier">
        <p>They let Glacier use your app. Treat the secret like a password: only paste it here, and never send it to anyone.</p>
        <Todo>
          <li>In Meta’s left menu, near the bottom, press <b>App settings</b>, then <b>Basic</b>.</li>
          <li>Copy the <b>App ID</b> at the top and paste it below.</li>
          <li>Next to <b>App secret</b>, press <b>Show</b>. Meta asks for your Facebook password again. Copy the secret and paste it below.</li>
        </Todo>
        {studio ? <p className="text-muted-foreground">The people you invite get two boxes here to paste them into.</p>
          : !app ? owner ? <Keys /> : <p className="rounded-lg bg-muted px-4 py-3">Only the owner of this workspace can save them.</p>
          : <>
            <p role="status" className="flex items-start gap-2 font-medium"><Check size={16} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden />Saved. Glacier is using your app “{app.name}”.</p>
            {owner && <details><summary className="cursor-pointer text-muted-foreground">Change or remove this app</summary>
              <div className="flex flex-col gap-6 pt-4"><Keys /><RemoveApp /></div></details>}
          </>}
      </Step>

      <Step n={4} title="Fill in the rest of that page">
        <p>Stay on <b>App settings</b>, <b>Basic</b>. {app && <Away href={link('settings/basic')}>Open it again</Away>}</p>
        <Todo>
          <li>Paste these two addresses into the boxes with the same names. For <b>User data deletion</b>, use the box under <b>Data deletion instructions URL</b>.</li>
        </Todo>
        {privacy && <Value label="Privacy policy URL" text={privacy} />}
        {deletion && <Value label="User data deletion" text={deletion} />}
        {!(privacy && deletion) && <p className="rounded-lg bg-warning/10 px-4 py-3">{studio
          ? 'Set PRIVACY_URL and DATA_DELETION_URL to your own pages, so the people you invite can copy them here.'
          : 'The owner of this Glacier hasn’t added both addresses yet. Ask them for their privacy policy and data deletion pages.'}</p>}
        <ol start={2} className="list-[lower-alpha] space-y-2 pl-5 marker:text-muted-foreground">
          <li>For <b>Category</b>, choose <b>Business and pages</b>.</li>
          <li>Leave everything else as it is, and press <b>Save changes</b> at the bottom.</li>
        </ol>
      </Step>

      <Step n={5} title="Turn on what Glacier needs">
        <p>These let Glacier post, show comments and count views. <Away href={link('use_cases')}>Open Use cases</Away></p>
        <Todo>
          <li>In the left menu, press <b>Use cases</b>. Next to <b>Manage everything on your Page</b>, press <b>Customize</b>.</li>
          <li>Find each name below in the list and press <b>Add</b> next to it. The button changes to <b>Actions</b> when it’s done. If Meta warns that it affects other use cases, press <b>Add</b> again.</li>
        </Todo>
        <Permissions names={PAGE_PERMISSIONS} />
        <ol start={3} className="list-[lower-alpha] space-y-2 pl-5 marker:text-muted-foreground">
          <li>Press <b>Use cases</b> at the top. Next to <b>Manage messaging &amp; content on Instagram</b>, press <b>Customize</b>.</li>
          <li>Add these four the same way. Some names look alike, so skip the ones that start with <b>instagram_business</b>.</li>
        </ol>
        <Permissions names={INSTAGRAM_PERMISSIONS} />
      </Step>

      <Step n={6} title="Tell Meta where Glacier is">
        <p>This lets Meta send you back to Glacier after you sign in. <Away href={link('business-login/settings')}>Open the settings</Away></p>
        <Todo>
          <li>In the left menu, press <b>Facebook Login for Business</b>, then <b>Settings</b>.</li>
          <li>Paste this address into <b>Valid OAuth Redirect URIs</b> and press Enter. It turns into a small gray label.</li>
        </Todo>
        <Value text={`${origin}/channels/callback/meta`} />
        <ol start={3} className="list-[lower-alpha] space-y-2 pl-5 marker:text-muted-foreground"><li>Press <b>Save Changes</b> further down the page.</li></ol>
      </Step>

      <Step n={7} title="Publish your app">
        <p>Until you do this, you’re the only one who can see what Glacier posts. <Away href={link('go_live')}>Open Publish</Away></p>
        <Todo>
          <li>In the left menu, press <b>Publish</b>.</li>
          <li>Press <b>Publish</b> in the bottom right corner and wait for <b>Your app was successfully published</b>.</li>
        </Todo>
        <p className="text-muted-foreground">Meta says the public can use your app now, but nobody gets into your accounts or Glacier with it. You can ignore <b className="text-foreground">App Review</b>, <b className="text-foreground">Business verification</b> and <b className="text-foreground">Become a Tech Provider</b>. Those are for apps that other people sign in to. Yours is only for you.</p>
      </Step>

      <Step n={8} title="Connect your channels">
        {studio || app ? <>
          {!brand && <p>Open a brand in Glacier, press <b>Connect a channel</b> and choose Facebook or Instagram.</p>}
          <p>Meta asks what your app may do. Pick your Page, and your Instagram account if you have one. <b>Leave every switch on</b>, then press <b>Save</b>.</p>
          {!studio && owner && !brand && <Link href="/brands" className={buttonVariants({ variant: 'outline', size: 'lg', className: 'self-start' })}>Open Brands</Link>}
          {!studio && owner && brand && <div className="flex flex-wrap gap-2.5">
            {(['facebook', 'instagram'] as const).map(id => <a key={id} href={connectHref(id, { brand })} className={buttonVariants({ variant: 'outline', size: 'lg' })}>
              <PlatformIcon identifier={id} size={16} />Connect {id === 'facebook' ? 'Facebook' : 'Instagram'}</a>)}
          </div>}
        </> : <p className="text-muted-foreground">The buttons appear here once you’ve saved your two codes in step 3.</p>}
      </Step>
    </ol>

    <section aria-labelledby="stuck">
      <h2 id="stuck" className="pb-3 text-base font-semibold">Something went wrong?</h2>
      <div className="divide-y rounded-lg border bg-card">
        <Fix title="Meta says “URL blocked” or “This redirect failed”">The address in step 6 is missing or a little different. Copy it again with the button, paste it, press Enter and save.</Fix>
        <Fix title="Meta says “Invalid Scopes”">Meta lists one or more names after that message. Add those names in step 5, then connect again.</Fix>
        <Fix title="Meta says the app isn’t available or isn’t active">You’re probably logged in to a different Facebook account. Log in with the one you used to create the app, then connect again.</Fix>
        <Fix title="Glacier says it needs every permission">A switch was turned off on Meta’s page. Connect again and leave them all on.</Fix>
        <Fix title="I can’t press Publish on Meta">Something in step 4 is missing. Check the privacy address, the data deletion address and the category, then save again.</Fix>
        <Fix title="My posts go out, but nobody else can see them">Your app isn’t published yet. Do step 7.</Fix>
        <Fix title="My Instagram account doesn’t show up">It has to be a professional account that is linked to the Facebook Page you picked. Check step 1, then connect again.</Fix>
      </div>
    </section>
  </div>;
}

const Permissions = ({ names }: { names: string[] }) => <ul className="flex max-w-xl flex-col gap-1.5">{names.map(name => <li key={name}><Value text={name} /></li>)}</ul>;
