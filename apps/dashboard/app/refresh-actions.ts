'use server';

import { refresh } from 'next/cache';

/** Renders the open page again and leaves the other preloaded ones alone. Reads what the page itself may read, so anyone may call it. */
export async function refreshPage() {
  refresh();
}
