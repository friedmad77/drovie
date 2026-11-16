import { useEffect, useRef, useState } from 'react';
import { appUrl } from '../../utils/basePath';

const STORAGE_KEY = 'plex_app_promo_dismissed_v1';
const DISMISS_WINDOW_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
// Compared against window.location.pathname, so it carries the base path.
// Dev still serves the site at /app/; production 301s it to drovie.app.
const MARKETING_PATH = appUrl('app');
// The product site. Link straight to it rather than through /app/'s redirect.
const MARKETING_URL = 'https://drovie.app/';
// Header.tsx and SideNavigation.tsx read this var to shift their fixed
// positioning down when the banner is visible.
const HEIGHT_VAR = '--promo-banner-h';

const isRecentlyDismissed = (): boolean => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const dismissedAt = new Date(raw).getTime();
    if (Number.isNaN(dismissedAt)) return false;
    return Date.now() - dismissedAt < DISMISS_WINDOW_MS;
  } catch {
    return false;
  }
};

/**
 * The banner advertises the maintainer's iPhone app, Drovie for Plex, and its
 * landing page at drovie.app, neither of which ships with a self-hosted install. It only renders in
 * builds made with VITE_IOS_APP_PROMO=true (deployment/docker/Dockerfile.prod).
 */
const isPromoEnabled = (): boolean => import.meta.env.VITE_IOS_APP_PROMO === 'true';

const isAndroid = (): boolean => /Android/i.test(navigator.userAgent);

const isOnMarketingPage = (): boolean => {
  const p = window.location.pathname;
  return p === MARKETING_PATH || p.startsWith(`${MARKETING_PATH}/`);
};

export const IOSAppPromoBanner = () => {
  // Start hidden to avoid a flash on dismissed/Android visitors. Reveal in useEffect.
  const [visible, setVisible] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isPromoEnabled()) return;
    if (isAndroid()) return;
    if (isOnMarketingPage()) return;
    if (isRecentlyDismissed()) return;
    setVisible(true);
  }, []);

  // Publish height to a CSS variable so the fixed Header and SideNav can offset.
  useEffect(() => {
    const root = document.documentElement;
    if (!visible || !ref.current) {
      root.style.removeProperty(HEIGHT_VAR);
      return;
    }
    const setHeight = () => {
      const h = ref.current?.getBoundingClientRect().height ?? 0;
      root.style.setProperty(HEIGHT_VAR, `${h}px`);
    };
    setHeight();
    const observer = new ResizeObserver(setHeight);
    observer.observe(ref.current);
    return () => {
      observer.disconnect();
      root.style.removeProperty(HEIGHT_VAR);
    };
  }, [visible]);

  const dismiss = () => {
    try {
      localStorage.setItem(STORAGE_KEY, new Date().toISOString());
    } catch {
      // localStorage unavailable (private mode, quota) — still hide for this session
    }
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div ref={ref} className="fixed top-0 left-0 right-0 z-[201] bg-plex-orange-light text-plex-black text-sm font-medium shadow-sm">
      <div className="max-w-screen-xl mx-auto px-4 py-2 flex items-center justify-between gap-3">
        <a
          href={MARKETING_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-2 hover:underline flex-1 min-w-0"
        >
          <img
            src={appUrl('static/images/logos/drovie-icon.svg')}
            alt=""
            aria-hidden="true"
            className="w-5 h-5 flex-shrink-0"
          />
          <span className="truncate">
            Drovie for Plex is here — your Plex night, on iPhone.
          </span>
          <span className="font-semibold whitespace-nowrap">Get the app →</span>
        </a>
        <button
          type="button"
          aria-label="Dismiss"
          onClick={dismiss}
          className="flex-shrink-0 w-6 h-6 flex items-center justify-center rounded hover:bg-black/10 text-base leading-none"
        >
          ×
        </button>
      </div>
    </div>
  );
};

IOSAppPromoBanner.displayName = 'IOSAppPromoBanner';
