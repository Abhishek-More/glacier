import { Logo } from '../../../components/nav';
import { Button } from '../../../components/ui/button';

export default function Page() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
      <Logo />
      <p className="text-muted-foreground">You're signed out.</p>
      <Button nativeButton={false} render={<a href="/auth/google" />}>Sign in with Google</Button>
    </div>
  );
}
