import 'server-only';
import OpenAI from 'openai';

let client: OpenAI | undefined;
/**
 * Throws without OPENAI_API_KEY. Never retries by itself: each try costs money, and people have a button for it.
 * The SDK would send OPENAI_PROJECT_ID along, which here lists the projects whose costs are shown.
 */
export const openai = () => client ??= new OpenAI({ project: null, organization: null, maxRetries: 0, fetchOptions: { redirect: 'error' } });

/** Why OpenAI didn't answer, to show as written. Null if it wasn't OpenAI refusing. */
export function refusal(error: unknown) {
  if (!(error instanceof OpenAI.APIError) || !error.status) return null;
  console.error('OpenAI', error.message.slice(0, 500));
  return error.status === 429 ? 'OpenAI is busy or out of credit. Try again in a minute.' : 'OpenAI refused the request.';
}
