/** Labels that read better than the key spelled out. */
const LABEL_OVERRIDES: Record<string, string> = {
  nas_storage_enabled: 'NAS Storage Monitoring',
};

/** Words the key-to-label conversion should keep in capitals. */
const ACRONYMS: Record<string, string> = { Nas: 'NAS', Tv: 'TV', Gb: 'GB' };

/** `nas_movies_path` → "NAS Movies Path". */
export function settingLabel(key: string): string {
  if (LABEL_OVERRIDES[key]) return LABEL_OVERRIDES[key];
  return key
    .replace(/_/g, ' ')
    .replace(/\b\w/g, l => l.toUpperCase())
    .replace(/\b\w+\b/g, word => ACRONYMS[word] ?? word);
}
