import Link from 'next/link';
import { Suspense } from 'react';
import { Message } from '../../../components/bits';
import { Logo } from '../../../components/nav';
import { Button } from '../../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../../components/ui/card';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { HOSTED, openSignups, reviewerLogin, signedQuery } from '../../../lib/auth';
import { signInReviewer } from '../actions';

const EXPIRED = 'That sign-in expired. Try again.', DENIED = 'That Google account hasn’t been invited to this Glacier.';
/** By Better Auth's names for them. Any other is a failure at Google. */
const ERRORS: Record<string, string> = {
  state_mismatch: EXPIRED, state_not_found: EXPIRED, please_restart_the_process: EXPIRED, invalid_signature: EXPIRED,
  access_denied: 'Sign-in was cancelled.',
  ...!openSignups() && { unable_to_create_user: DENIED, unable_to_create_session: DENIED },
  invalid_client: 'Glacier doesn’t know that app. Connect it again.', invalid_redirect: 'That app asked to return somewhere it isn’t from, so Glacier stopped.',
  reviewer: 'That email or password is wrong.',
};

/** shadcn login-03: where the demo banner's Sign in leads, sign-out lands and failed sign-ins return. */
export default function Page({ searchParams }: PageProps<'/auth/login'>) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6 p-6 md:p-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <span className="self-center"><Logo /></span>
        <Card>
          <CardHeader className="text-center">
            <CardTitle className="text-xl font-semibold tracking-tight">Welcome to Glacier</CardTitle>
            <CardDescription>Sign in with your Google account</CardDescription>
          </CardHeader>
          <CardContent>
            <Suspense fallback={<Google href="/auth/google" />}><Form searchParams={searchParams} /></Suspense>
          </CardContent>
        </Card>
        {HOSTED && <p className="text-center text-xs text-balance text-muted-foreground">
          By continuing, you agree to our <a className="underline" href="https://glaciersocials.com/terms">Terms of Service</a> and <a className="underline" href="https://glaciersocials.com/privacy">Privacy Policy</a>.
        </p>}
        <Link href="/" className="self-center font-medium text-primary hover:underline">View the demo</Link>
      </div>
    </div>
  );
}

async function Form({ searchParams }: Pick<PageProps<'/auth/login'>, 'searchParams'>) {
  const params = await searchParams, { next, error, signedOut, reviewer } = params;
  // An AI app's request goes on after signing in.
  const app = signedQuery(new URLSearchParams(Object.entries(params).flatMap(([key, value]) => [value ?? []].flat().map(one => [key, one]))));
  const message = typeof error === 'string' ? ERRORS[error] ?? 'Google couldn’t complete the sign-in. Try again.' : signedOut ? 'You’re signed out.' : undefined;
  return (
    <div className="flex flex-col gap-4">
      <Message ok={!error} className="text-center">{message}</Message>
      {openSignups() && <p className="text-center text-sm text-muted-foreground">New here? This makes your free workspace.</p>}
      {reviewer && reviewerLogin() ? <Reviewer /> : <Google href={`/auth/google?${app ?? new URLSearchParams(typeof next === 'string' ? { next } : {})}`} />}
    </div>
  );
}

/** At /auth/login?reviewer=1, the address Meta's app reviewers get. */
function Reviewer() {
  return (
    <form action={signInReviewer} className="flex flex-col gap-4">
      <Label className="flex-col items-stretch gap-1.5">Email<Input name="email" type="email" required autoComplete="username" className="font-normal" /></Label>
      <Label className="flex-col items-stretch gap-1.5">Password<Input name="password" type="password" required autoComplete="current-password" className="font-normal" /></Label>
      <Button type="submit" size="lg" className="w-full">Sign in</Button>
    </form>
  );
}

function Google({ href }: { href: string }) {
  return (
    <Button size="lg" className="w-full" nativeButton={false} render={<a href={href} />}>
      <svg viewBox="0 0 24 24" aria-hidden>
        <path fill="currentColor" d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z" />
      </svg>
      Continue with Google
    </Button>
  );
}
