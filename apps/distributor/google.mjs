// Exchange a Postiz YouTube grant for a short-lived access token. Nothing is stored, and Postiz's own token keeps working.
export async function renewYouTube(grant) {
  const { YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET } = process.env;
  if (!grant || !YOUTUBE_CLIENT_ID || !YOUTUBE_CLIENT_SECRET) throw new Error('Check Postiz grant');
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000),
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: grant,
      client_id: YOUTUBE_CLIENT_ID, client_secret: YOUTUBE_CLIENT_SECRET }),
  });
  if (!response.ok) throw new Error(`YouTube OAuth HTTP ${response.status}`);
  const { access_token } = await response.json();
  if (!access_token) throw new Error('No YouTube access token');
  return access_token;
}
