/**
 * Collapse concurrent duplicate work onto one in-flight promise.
 *
 * The problem it solves: a cold cache plus a burst of identical requests means
 * every request independently does the expensive thing. For the Popular People
 * shelf that is a 5-page TMDB fan-out per request, drawn from the process-wide
 * 8-slot semaphore in `shared/tmdb/tmdbClient` — so N simultaneous cold
 * requests cost 5N upstream calls and can starve every other TMDB consumer
 * (search, other shelves, For You) while they queue. With single-flight the
 * burst costs one window and the rest await it.
 *
 * Deliberately in-process and unbounded-in-time: entries live only as long as
 * the work they represent, so there is nothing to expire or evict. This is NOT
 * a cache — it never holds a settled value. Two callers separated by even a
 * millisecond after settle both do the work; the durable de-duplication is the
 * response cache sitting in front of it.
 *
 * Rejections are shared with every waiter (they would all have failed anyway)
 * and the entry is removed on settle, so a failure is never memoized — the next
 * caller retries for real.
 *
 * Single-process only. Behind multiple backend replicas each process collapses
 * its own burst; cross-process de-duplication would need the cache layer or a
 * distributed lock.
 */
export function createSingleFlight<T>() {
  const inFlight = new Map<string, Promise<T>>();

  function run(key: string, work: () => Promise<T>): Promise<T> {
    const existing = inFlight.get(key);
    if (existing) return existing;

    // `work()` runs inside an async IIFE so that a SYNCHRONOUS throw is
    // returned as a rejected promise rather than thrown at the call site —
    // callers should not have to both `await` and `try`.
    //
    // Cleanup is unconditional. A "delete only our own entry" guard would be
    // dead code: `run` returns early whenever an entry exists, so the only
    // moment the map can hold someone else's promise is between `work()` being
    // invoked and `inFlight.set` below — and in that window this call's own
    // `set` overwrites the other entry regardless.
    //
    // That window is reachable only by re-entrancy (a `work()` that calls `run`
    // for the same key), which is NOT supported. It does not deadlock — it
    // degrades silently: the inner call's cleanup evicts the outer's entry, so
    // a later caller starts duplicate work and the collapsing quietly stops.
    // There is no re-entrant consumer today.
    const promise = (async () => work())().finally(() => {
      inFlight.delete(key);
    });

    inFlight.set(key, promise);
    return promise;
  }

  /** In-flight entry count. For tests and diagnostics. */
  run.size = () => inFlight.size;

  return run;
}
