import { useEffect } from 'react';

/**
 * Marks each `.shelf-sticky-header` with `data-stuck="true"` while it is pinned
 * (or being pushed out) under the app header, so its backdrop only shows once
 * content scrolls beneath it. The sticking itself is plain CSS (see
 * `.shelf-sticky-header` in index.css); this only drives the background.
 *
 * A header counts as stuck while its shelf straddles the header's sticky `top`.
 * One listener per page, read in one animation frame, so it costs a handful of
 * rect reads per scroll frame regardless of how many shelves there are.
 */
export const useStuckShelfHeaders = (): void => {
  useEffect(() => {
    let frame = 0;

    const update = () => {
      frame = 0;
      const headers = document.querySelectorAll<HTMLElement>('.shelf-sticky-header');
      headers.forEach((header) => {
        const shelf = header.parentElement;
        if (!shelf) return;
        const stickTop = parseFloat(getComputedStyle(header).top) || 0;
        const rect = shelf.getBoundingClientRect();
        const stuck = rect.top < stickTop - 0.5 && rect.bottom > stickTop;
        const next = stuck ? 'true' : 'false';
        if (header.dataset.stuck !== next) header.dataset.stuck = next;
      });
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    // Shelves mount and change height as their data loads.
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    schedule();

    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      observer.disconnect();
    };
  }, []);
};
