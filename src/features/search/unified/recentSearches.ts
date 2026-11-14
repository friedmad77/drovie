/**
 * Recent search queries, kept in localStorage. Backs the idle state of the
 * search panel, like RecentSearches.swift on iOS (same 10-entry cap and
 * case-insensitive de-duplication). Every access is guarded: storage can be
 * unavailable in private windows.
 */
export const RECENTS_KEY = 'drovie.search.recents';
export const MAX_RECENTS = 10;

export function readRecents(): string[] {
  try {
    const raw = localStorage.getItem(RECENTS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((e): e is string => typeof e === 'string') : [];
  } catch {
    return [];
  }
}

function write(entries: string[]): void {
  try {
    if (entries.length === 0) localStorage.removeItem(RECENTS_KEY);
    else localStorage.setItem(RECENTS_KEY, JSON.stringify(entries));
  } catch {
    // Storage unavailable; recents just won't persist.
  }
}

export function addRecent(entries: string[], query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed) return entries;
  const lower = trimmed.toLowerCase();
  const next = [trimmed, ...entries.filter((e) => e.toLowerCase() !== lower)].slice(0, MAX_RECENTS);
  write(next);
  return next;
}

export function removeRecent(entries: string[], query: string): string[] {
  const next = entries.filter((e) => e !== query);
  if (next.length !== entries.length) write(next);
  return next;
}

export function clearRecents(): string[] {
  write([]);
  return [];
}
