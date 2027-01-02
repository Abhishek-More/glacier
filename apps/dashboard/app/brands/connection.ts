/** How a sign-in through /channels/connect ended, by ?connection=. */
export const OUTCOMES = new Map<unknown, string>([
  ['saved', 'Channel connected.'],
  ['cancelled', 'Sign-in was cancelled.'],
  ['expired', 'That sign-in expired. Try again.'],
  ['owner', 'Only the owner of this workspace can connect channels.'],
  ['permissions', 'Glacier needs every permission it asks for. Try again and leave them all on.'],
  ['none', 'That sign-in has no YouTube channel, Facebook Page, linked Instagram account or TikTok account to connect. Create one there first, or sign in with another account.'],
  ['used', 'Everything in that sign-in already belongs to a brand. Move the channel from there, or sign in with another account.'],
  ['other', 'That sign-in doesn’t include this channel. Try again with the account that manages it.'],
  ['full', 'This brand already has a channel on that platform.'],
  ['setup', 'Add the platform’s app keys and TOKEN_KEY to the dashboard first.'],
  ['failed', 'The platform couldn’t complete the sign-in. Try again.'],
]);

/** Where a brand can have a channel, in the order they're shown. */
export const PLATFORMS = ['youtube', 'instagram', 'facebook', 'tiktok'] as const;
export const connectHref = (platform: string, target: { brand: string } | { channel: string }) => `/channels/connect/${platform}?${new URLSearchParams(target)}`;
