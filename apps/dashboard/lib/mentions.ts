import 'server-only';
import { directory, videoItem, type Directory, type Refs } from './assistant-tools';
import type { Mention, Mentionable } from './chat';
import { isStudio, library, video } from './data';
import { platform } from './format';
import { channels } from './posts';

// ponytail: only the newest videos can be picked; search the library as someone types once people miss older ones.
const VIDEOS = 200;

/** Everything a message can name with @. Customers have no video library. */
export async function mentionable(): Promise<Mentionable[]> {
  const [brands, connected, studio] = await Promise.all([directory(), channels(), isStudio()]);
  const videos = studio ? (await library({}, VIDEOS)).list : [];
  const brandOf = new Map(brands.flatMap(b => b.accounts.map(a => [a.id, b.name])));
  return [
    ...brands.map((b): Mentionable => ({ kind: 'brand', id: b.id, name: b.name, detail: '' })),
    // A brand's channels often share its name.
    ...connected.map((c): Mentionable => ({ kind: 'channel', id: c.id, name: `${c.name} on ${platform(c.identifier).name}`, detail: brandOf.get(c.id) ?? '', platform: c.identifier })),
    ...videos.map(videoItem).map((v): Mentionable => ({ kind: 'video', id: v.id, name: v.title, detail: v.brand, preview: v.preview })),
  ];
}

export const mentionKey = ({ kind, id }: Mention) => `${kind} ${id}`;

/** What each name stands for, looked up again: the browser only says which one was picked. Gives videos a ref the tools accept. */
export async function resolveMentions(mentions: Mention[], brands: Directory, refs: Refs) {
  const wanted = [...new Map(mentions.map(m => [mentionKey(m), m])).values()];
  const connected = wanted.some(m => m.kind === 'channel') ? await channels() : [];
  return new Map(await Promise.all(wanted.map(async (m): Promise<[string, object]> => {
    if (m.kind === 'brand') {
      const brand = brands.find(b => b.id === m.id);
      return [mentionKey(m), brand ? { brand: brand.name } : { gone: true }];
    }
    if (m.kind === 'channel') {
      const channel = connected.find(c => c.id === m.id);
      return [mentionKey(m), channel ? { account: channel.name, platform: platform(channel.identifier).name, brand: brands.find(b => b.accounts.some(a => a.id === m.id))?.name } : { gone: true }];
    }
    const found = await isStudio() ? await video(m.id) : null;
    if (!found) return [mentionKey(m), { gone: true }];
    const { ref, title, brand, status } = refs.add('videos', videoItem(found));
    return [mentionKey(m), { video: ref, title, brand, status }];
  })));
}
