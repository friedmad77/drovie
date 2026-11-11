/**
 * Serialize a value to JSON for safe insertion into a PostgreSQL `jsonb`
 * column.
 *
 * PostgreSQL's `jsonb` type cannot store strings containing the null byte
 * (U+0000) -- attempting to insert one raises:
 *
 *   error: unsupported Unicode escape sequence
 *
 * TMDB occasionally returns descriptions, episode overviews, or other free-
 * text fields that contain literal null bytes (usually from upstream data
 * pipelines that didn't strip them). When that data flows into a cache
 * INSERT, the entire write fails and the cache stays cold forever -- every
 * subsequent request hits "cache miss -> fetch -> fail to write" in a loop.
 *
 * This helper does the minimum needed to avoid that: strip the literal
 * "backslash-u-0000" escape from the serialized JSON. All other Unicode is
 * left intact.
 *
 * Note: JSON.stringify emits the six-character escape "\\u0000" for U+0000,
 * not the raw byte, so a string-level regex on the serialized output is
 * sufficient.
 */
export function stringifyForJsonb(value: unknown): string {
  return JSON.stringify(value).replace(/\\u0000/g, '');
}
