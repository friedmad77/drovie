/**
 * Label for the season page's request button once episodes are selected. "+ Request"
 * matches the iOS app and the movie page; "all" says the selection is every episode
 * still requestable, which is what "Select All Episodes" just picked.
 */
export function seasonRequestLabel(selectedCount: number, availableCount: number): string {
  const noun = selectedCount === 1 ? 'episode' : 'episodes';
  if (selectedCount > 1 && selectedCount === availableCount) {
    return `+ Request all ${selectedCount} ${noun}`;
  }
  return `+ Request ${selectedCount} ${noun}`;
}

/**
 * Every episode of the season is already on Plex: there is nothing to request, so the
 * season page hides its request button rather than showing a disabled one.
 * False while episodes are still loading (an empty list proves nothing).
 */
export function isSeasonFullyOnPlex(episodes: { isAvailableOnPlex?: boolean }[]): boolean {
  return episodes.length > 0 && episodes.every(ep => ep.isAvailableOnPlex === true);
}
