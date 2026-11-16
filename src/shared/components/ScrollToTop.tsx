import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { wantsScrollRestore } from '../utils/navigationHistory';

/**
 * Window scroll on route changes (PLX-309).
 *
 * A new page starts at the top, as before. Going back (a POP: the browser's
 * back button or `navigate(-1)`) returns to where that history entry was
 * scrolled, and so does a push that asks for it with
 * `{ state: { restoreScroll: true } }`, which restores the last position seen
 * on that pathname (the detail pages' close button uses this to return to Home
 * or Discover).
 *
 * BrowserRouter is not a data router, so React Router's `<ScrollRestoration>`
 * isn't available; this is the same idea by hand. Pages such as Home render
 * their shelves after mounting, so the target is retried until the document is
 * tall enough, and abandoned as soon as the user scrolls themselves.
 */

/** Scroll position per history entry (location.key). */
const byKey = new Map<string, number>();
/** Last scroll position per pathname, for pushes that ask to restore. */
const byPath = new Map<string, number>();

const RESTORE_TIMEOUT_MS = 4000;

export const ScrollToTop: React.FC = () => {
  const location = useLocation();
  const navigationType = useNavigationType();
  const current = useRef({ key: location.key, pathname: location.pathname });
  const prevPathname = useRef(location.pathname);

  useEffect(() => {
    try {
      window.history.scrollRestoration = 'manual';
    } catch {
      // Not supported; the browser's own restoration is harmless here.
    }
  }, []);

  // Track the scroll position of whichever entry is current.
  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const { key, pathname } = current.current;
        byKey.set(key, window.scrollY);
        byPath.set(pathname, window.scrollY);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  useLayoutEffect(() => {
    const pathnameChanged = prevPathname.current !== location.pathname;
    prevPathname.current = location.pathname;
    current.current = { key: location.key, pathname: location.pathname };
    // Same page, different query (tabs, filters): leave the scroll alone, as before.
    if (!pathnameChanged) return;

    let target = 0;
    if (navigationType === 'POP') target = byKey.get(location.key) ?? 0;
    else if (wantsScrollRestore(location.state)) target = byPath.get(location.pathname) ?? 0;

    window.scrollTo(0, target);
    if (target <= 0) return;

    // The page may not be tall enough yet; keep trying while it fills in.
    let frame = 0;
    let done = false;
    const started = performance.now();
    const stop = () => {
      done = true;
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('wheel', stop);
      window.removeEventListener('touchstart', stop);
      window.removeEventListener('keydown', stop);
      window.removeEventListener('mousedown', stop);
    };
    const tick = () => {
      if (done) return;
      if (Math.abs(window.scrollY - target) > 1) window.scrollTo(0, target);
      const reached = Math.abs(window.scrollY - target) <= 1;
      // Hold the position briefly after reaching it: shelves above can still
      // swap a skeleton for content and push the page down.
      if ((reached && performance.now() - started > 600) || performance.now() - started > RESTORE_TIMEOUT_MS) {
        stop();
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    window.addEventListener('wheel', stop, { passive: true });
    window.addEventListener('touchstart', stop, { passive: true });
    window.addEventListener('keydown', stop);
    window.addEventListener('mousedown', stop);
    frame = requestAnimationFrame(tick);
    return stop;
  }, [location.key, location.pathname, location.state, navigationType]);

  return null;
};
