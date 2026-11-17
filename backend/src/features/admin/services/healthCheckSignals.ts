/**
 * "A setting changed, so the health report may be out of date" (PLX-359).
 *
 * Kept apart from healthCheckService so the services that write settings can
 * call it without importing the checks, which import them back.
 */
type Listener = () => void;
const listeners = new Set<Listener>();

export function markHealthChecksStale(): void {
  for (const listener of listeners) listener();
}

export function onHealthChecksStale(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
