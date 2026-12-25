import type { NextRequest } from 'next/server';
import { finishConnection } from '../../../../lib/connections';

export async function GET(request: NextRequest, { params }: RouteContext<'/channels/callback/[provider]'>) {
  return finishConnection(request, (await params).provider);
}
