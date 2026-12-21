import { sessionGate } from './lib/studio';

export const proxy = sessionGate;

// Everything except sign-in itself and build assets.
export const config = { matcher: ['/((?!auth/|_next/static|_next/image|favicon.ico).*)'] };
