export type BootSkeletonVariant = 'media' | 'person' | 'shelves';

/**
 * Which skeleton a path gets while the app checks a saved login on a full page
 * load: the desktop detail pages (PLX-316) and the Home and Discover shelves
 * (PLX-319). Everything else keeps the spinner. Episodes are left out: they have
 * a layout of their own.
 */
export const bootSkeletonVariant = (pathname: string): BootSkeletonVariant | null => {
  if (pathname === '/' || pathname === '' || /^\/discover\/?$/.test(pathname)) return 'shelves';
  if (/^\/person\/\d+/.test(pathname)) return 'person';
  if (/\/episode\//.test(pathname)) return null;
  if (/^\/(movie|tv)\/\d+/.test(pathname)) return 'media';
  return null;
};
