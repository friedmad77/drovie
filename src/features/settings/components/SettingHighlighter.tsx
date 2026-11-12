import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

const HIGHLIGHT = ['ring-2', 'ring-plex-orange', 'ring-offset-4', 'ring-offset-plex-dark'];

/**
 * When the address ends in `#setting-<key>` (where settings search sends
 * you), opens any Advanced disclosure around that field, scrolls to it and
 * outlines it for a moment. Renders nothing.
 */
export const SettingHighlighter: React.FC<{ ready: boolean }> = ({ ready }) => {
  const { hash, pathname } = useLocation();

  useEffect(() => {
    if (!ready || !hash.startsWith('#setting-')) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Wait a frame so the page's fields have rendered.
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(decodeURIComponent(hash.slice(1)));
      if (!el) return;
      let parent = el.parentElement;
      while (parent) {
        if (parent instanceof HTMLDetailsElement) parent.open = true;
        parent = parent.parentElement;
      }
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add(...HIGHLIGHT);
      el.querySelector<HTMLElement>('input, select, textarea, button')?.focus({ preventScroll: true });
      timer = setTimeout(() => el.classList.remove(...HIGHLIGHT), 2500);
    });
    return () => {
      cancelAnimationFrame(frame);
      if (timer) clearTimeout(timer);
    };
  }, [hash, pathname, ready]);

  return null;
};

SettingHighlighter.displayName = 'SettingHighlighter';
