import { createServer } from 'node:http';
import { runJob } from '../jobs.ts';

// No request body, cookies, query parameters or user-supplied host reach the job runner.
export function worker(db) {
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET') return res.writeHead(405, { Allow: 'GET' }).end();
    if (req.url === '/healthz') return res.writeHead(200).end('ok');
    const match = /^\/cron\/([a-z]+)$/.exec(req.url);
    if (!match) return res.writeHead(404).end();
    try {
      const request = new Request('http://worker' + req.url, { headers: { Authorization: req.headers.authorization ?? '' } });
      const response = await runJob(request, match[1], db);
      res.writeHead(response.status, { 'Content-Type': 'application/json' }).end(await response.text());
    } catch {
      res.writeHead(500).end();
    }
  });
}
