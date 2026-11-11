// SQL fragment that stamps `available_at` to NOW() the first time a request
// transitions to the 'available' status, and preserves the existing timestamp
// on subsequent writes. Inlined into UPDATE statements that can set status to
// 'available' — keeps the stamp behavior consistent across all call sites.
//
// Use the unconditional form when the caller already gates on the new status
// being 'available' (e.g. a fixed `SET status = 'available'`). Use the guarded
// form when the new status is a bind parameter whose value isn't known until
// query time.
export const STAMP_AVAILABLE_AT = `available_at = CASE WHEN available_at IS NULL THEN NOW() ELSE available_at END`;

// Caller passes a placeholder bound to a precomputed boolean (typically
// `status === 'available'` from JS). Keeping the comparison out of SQL avoids
// reusing the same status placeholder in two type-incompatible contexts —
// Postgres can't deduce a single type for `SET status = $N` (varchar) AND
// `$N = 'available'` (text), and raises "inconsistent types deduced".
export const stampAvailableAtWhen = (becomingAvailableParam: string): string =>
  `available_at = CASE WHEN ${becomingAvailableParam} AND available_at IS NULL THEN NOW() ELSE available_at END`;
