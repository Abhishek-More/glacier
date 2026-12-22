import { sessionGate } from './lib/studio';

export const proxy = sessionGate;

// Everything except build assets. Sign-in pages are included: an action id can be posted to any page.
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] };
