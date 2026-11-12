/** Values a component writes to mean "leave the stored value alone". */
const KEEP_EXISTING = '__keep_existing__';

/**
 * Settings whose value in the form differs from what was last loaded.
 * Only keys that exist in `saved` count: anything else is not a stored
 * setting and could not be saved by the settings endpoint anyway.
 */
export function getDirtyKeys(
  formData: Record<string, string>,
  saved: Record<string, string>,
  exclude: (key: string) => boolean = () => false
): string[] {
  return Object.keys(formData).filter(key =>
    key in saved &&
    !exclude(key) &&
    formData[key] !== KEEP_EXISTING &&
    (formData[key] ?? '') !== (saved[key] ?? '')
  );
}
