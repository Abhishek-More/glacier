import { youtubeNotice } from '../lib/post-rules';
import { cn } from '../lib/utils';

const [before, after] = youtubeNotice('|').split('|');
const link = (url: string, className: string) => <a href={`https://${url}`} target="_blank" rel="noreferrer" className={cn('underline', className)}>https://{url}</a>;

/** Goes on every screen with a button that uploads to YouTube. Phones get YouTube's address for them. */
export const YouTubeNotice = ({ className }: { className?: string }) => <p className={cn('text-xs text-muted-foreground', className)}>
  {before}{link('www.youtube.com/t/terms', 'max-md:hidden')}{link('m.youtube.com/t/terms', 'md:hidden')}{after}
</p>;
