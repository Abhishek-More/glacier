/** Works through `items`, `lanes` at a time, and starts none after `until`. If one throws, the others still finish before this does. */
export async function inLanes(items, lanes, until, work) {
  const queue = items.values();
  const ended = await Promise.allSettled(Array.from({ length: lanes }, async () => {
    while (Date.now() < until) {
      const { done, value } = queue.next();
      if (done) return;
      await work(value);
    }
  }));
  const failed = ended.find(lane => lane.status === 'rejected');
  if (failed) throw failed.reason;
}
