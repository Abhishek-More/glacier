import type { NextRequest } from 'next/server';
import { startConnection } from '../../../../lib/connections';

export async function GET(request: NextRequest, { params }: RouteContext<'/channels/connect/[platform]'>) {
  return startConnection(request, (await params).platform);
}
