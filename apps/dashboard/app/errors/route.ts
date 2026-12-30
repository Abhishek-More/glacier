import { recordError } from '@glacier/distributor/errors';
import { z } from 'zod';
import { systemDb } from '../../lib/db';
import { requireWrite } from '../../lib/studio';

const Input = z.strictObject({ page: z.string().max(300), name: z.string().max(100), message: z.string().max(1000), stack: z.string().max(4000) });

/** Keeps an error from someone's browser. Only from people who are signed in: anyone could fill this up otherwise. */
export async function POST(request: Request) {
  try {
    await requireWrite('viewer');
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 403 });
  }
  const { data } = Input.safeParse(await request.json().catch(() => null));
  if (!data) return Response.json({ error: 'Unknown error.' }, { status: 400 });
  // Ids would make every brand's page a place of its own.
  const place = `browser: ${data.page.replace(/[0-9a-f-]{36}/gi, '[id]')}`;
  await recordError(systemDb, place, Object.assign(new Error(data.message), { name: data.name, stack: data.stack }));
  return Response.json({});
}
