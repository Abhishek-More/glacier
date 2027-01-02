const TAG = /#[\p{L}\p{N}_]+/gu;

/** Splits hashtags, adds missing #s and drops repeats, including any already in `body`. */
export function tagList(raw: string, body = '') {
  const seen = new Set(body.match(TAG)?.map(t => t.toLowerCase()));
  return raw.split(/[\s,]+/).flatMap(part => {
    const tag = part.startsWith('#') ? part : `#${part}`;
    const key = tag.toLowerCase();
    if (tag === '#' || seen.has(key)) return [];
    seen.add(key);
    return tag;
  });
}

/** Separates closing lines made only of hashtags from the text above them. */
export function splitTags(text: string) {
  const [closing = ''] = text.match(/(?:^|\n)\s*(?:#[\p{L}\p{N}_]+\s*)+$/u) ?? [];
  return { body: text.slice(0, text.length - closing.length).trim(), tags: closing.trim() };
}

/** A post's starting text. Captions often end in hashtags the brand adds too, so one set is kept apart. */
export function postCopy(caption = '', brand?: { defaultCaption: string; hashtags: string }) {
  const copy = [caption, brand?.defaultCaption ?? ''].map(splitTags);
  return {
    body: copy.map(c => c.body).filter(Boolean).join('\n\n'),
    hashtags: tagList([...copy.map(c => c.tags), brand?.hashtags ?? ''].join(' ')).join(' '),
  };
}

/** The longest caption, hashtags included, a platform takes. */
export const captionLimit = (platform: string) => platform === 'instagram' || platform === 'tiktok' ? 2200 : platform === 'facebook' ? 63_206 : 5000;
