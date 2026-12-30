import { report } from './lib/report';

// What no page caught. app/error.tsx reports what it catches itself.
window.addEventListener('error', event => report(event.error));
window.addEventListener('unhandledrejection', event => report(event.reason));
