import { accessWorkspace } from '../../../lib/mcp-access';
import { viaMcp } from '../../../lib/session';
import { publicOrigin } from '../../../lib/studio';
import * as upload from '../../publishing/new/upload/route';

// The same uploads as Compose, for the command upload_file gives an AI app. Its key only works here.
export const maxDuration = 300;

const withKey = (run: (request: Request) => Promise<Response>) => async (request: Request) => {
  const key = /^Bearer (\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  const access = key ? await accessWorkspace(key, 'upload') : null;
  if (!access) return Response.json({ error: 'This upload key expired. Call upload_file for a new one.' }, { status: 401 });
  return viaMcp.run({ ...access, origin: publicOrigin(request.headers) }, () => run(request));
};

export const POST = withKey(upload.POST);
export const PUT = withKey(upload.PUT);
export const DELETE = withKey(upload.DELETE);
