import { z } from 'zod';
import { platform } from './format';

/** What only one platform takes. Anything left out is the platform's own default, so a post nobody touched stores {}. */
export const PostOptions = z.strictObject({
  /** Instagram: accounts invited to share the reel. Meta takes 3. */
  collaborators: z.array(z.string().regex(/^[\w.]{1,30}$/, 'Check the collaborator’s username.')).max(3, 'Instagram takes up to 3 collaborators.').optional(),
  /** Instagram: false keeps the reel out of the main feed. */
  feed: z.literal(false).optional(),
  /** YouTube: search tags, which viewers don't see. YouTube counts 500 characters with the separators, and quotes around tags with spaces. */
  keywords: z.array(z.string().trim().min(1).max(100, 'Keep each YouTube tag to 100 characters.')).max(50, 'Use up to 50 YouTube tags.')
    .refine(list => list.join('","').length <= 498, 'Use fewer or shorter YouTube tags.').optional(),
  /** YouTube: false publishes without telling subscribers. */
  notify: z.literal(false).optional(),
  /** YouTube: made for kids. */
  kids: z.literal(true).optional(),
});
export type PostOptions = z.infer<typeof PostOptions>;

const TAKES: Record<string, (keyof PostOptions)[]> = { instagram: ['collaborators', 'feed'], youtube: ['keywords', 'notify', 'kids'] };

/** Only what this platform takes, to store with its post. */
export const platformOptions = (identifier: string, options: PostOptions): PostOptions =>
  Object.fromEntries((TAKES[platform(identifier).key] ?? []).flatMap(key => options[key] === undefined ? [] : [[key, options[key]]]));
