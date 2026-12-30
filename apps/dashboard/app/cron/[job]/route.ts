import { runJob } from '@glacier/distributor/jobs';
import { systemDb } from '../../../lib/db';
import { tick } from '../../../lib/queue';

export const maxDuration = 300;

export async function GET(request: Request, { params }: RouteContext<'/cron/[job]'>) {
  return runJob(request, (await params).job, systemDb, tick);
}
