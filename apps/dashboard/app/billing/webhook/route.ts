import { billingOn, receive } from '../../../lib/billing';

/** Stripe calls this when a subscription starts, changes or ends. Its signature is the only sign-in, so nothing in the body counts before it is checked. */
export async function POST(request: Request) {
  if (!billingOn()) return new Response('Not found', { status: 404 });
  try {
    const known = await receive(await request.text(), request.headers.get('stripe-signature') ?? '');
    return known ? Response.json({}) : new Response('Bad signature', { status: 400 });
  } catch (error) {
    // Anything but a 2xx makes Stripe send it again later.
    console.error('Updating a plan from Stripe', error);
    return new Response('Try again', { status: 500 });
  }
}
