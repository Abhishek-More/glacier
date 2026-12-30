const LIMIT = 5;
let sent = 0;

/** Tells the server that this page broke, so whoever looks after Glacier hears about it. */
export function report(error: unknown) {
  // A page that breaks over and over says it a few times.
  if (!(error instanceof Error) || process.env.NODE_ENV !== 'production' || sent++ >= LIMIT) return;
  const { name, message, stack = '' } = error;
  fetch('/errors', {
    method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ page: location.pathname, name, message: message.slice(0, 1000), stack: stack.slice(0, 4000) }),
  }).catch(() => {});
}
