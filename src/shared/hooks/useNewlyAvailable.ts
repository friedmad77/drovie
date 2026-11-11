import { useCallback, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../features/authentication/AuthContext';
import { useUI } from '../contexts/UIContext';
import { api } from '../utils/api';
import type { AvailableTitle } from '../types';

const MIN_CHECK_INTERVAL_MS = 30_000;
const SESSION_SHOWN_KEY = 'newlyAvailableShownThisSession';
const PREVIEW_PARAM = 'preview';

const isPreviewMode = (): boolean => {
  if (typeof window === 'undefined') return false;
  const value = new URLSearchParams(window.location.search).get(PREVIEW_PARAM);
  return value === '1' || value === 'true';
};

/**
 * Drives the "now available on Plex" announcement modal and returns the dismiss
 * callback to wire to the modal. Checks fire on auth resolution, tab visibility,
 * window focus, and URL changes so mobile background-resume and manual
 * `?preview=1` URL edits both re-surface the experience.
 */
export const useNewlyAvailable = (): { dismiss: () => void } => {
  const { isAuthenticated } = useAuth();
  const { modals, state } = useUI();
  const location = useLocation();
  const lastCheckedAtRef = useRef<number>(0);
  const isCheckingRef = useRef(false);
  const shownPreviewRef = useRef(false);
  // Remember the URL search string that was active when the user last
  // dismissed a preview, so we don't re-open on every focus/visibility event
  // while ?preview=1 is still in the URL. Changing the URL (adding/removing
  // the param, or reloading) resets the match and allows a new check.
  const dismissedPreviewSearchRef = useRef<string | null>(null);
  const prevLocationSearchRef = useRef<string>(location.search);
  const isOpen = state.modals.newlyAvailableModal.isOpen;

  const checkNow = useCallback(async () => {
    if (!isAuthenticated || isCheckingRef.current || isOpen) return;

    const preview = isPreviewMode();
    if (preview) {
      if (
        typeof window !== 'undefined' &&
        dismissedPreviewSearchRef.current === window.location.search
      ) {
        return;
      }
    } else {
      if (typeof window !== 'undefined' && window.sessionStorage.getItem(SESSION_SHOWN_KEY)) {
        return;
      }
      const now = Date.now();
      if (now - lastCheckedAtRef.current < MIN_CHECK_INTERVAL_MS) return;
      lastCheckedAtRef.current = now;
    }

    isCheckingRef.current = true;
    try {
      const requests: AvailableTitle[] = await api.getNewlyAvailableRequests({ preview });
      if (Array.isArray(requests) && requests.length > 0) {
        shownPreviewRef.current = preview;
        modals.openNewlyAvailableModal(requests);
        if (!preview && typeof window !== 'undefined') {
          window.sessionStorage.setItem(SESSION_SHOWN_KEY, '1');
        }
      }
    } catch (error) {
      console.warn('[newly-available] check failed:', error);
    } finally {
      isCheckingRef.current = false;
    }
  }, [isAuthenticated, isOpen, modals]);

  const dismiss = useCallback(() => {
    const wasPreview = shownPreviewRef.current;
    shownPreviewRef.current = false;
    modals.closeNewlyAvailableModal();
    if (wasPreview) {
      if (typeof window !== 'undefined') {
        dismissedPreviewSearchRef.current = window.location.search;
      }
      return;
    }
    void api.acknowledgeNewlyAvailable().catch(() => { /* non-critical */ });
  }, [modals]);

  // Re-check on auth resolution and whenever the URL's query string changes
  // (so typing `?preview=1` mid-session re-triggers the modal). Any real URL
  // change also invalidates the dismissed-preview ref so that stripping and
  // re-adding `?preview=1` re-opens the modal even though the search string
  // ends up identical to the dismissed one.
  useEffect(() => {
    if (prevLocationSearchRef.current !== location.search) {
      dismissedPreviewSearchRef.current = null;
      prevLocationSearchRef.current = location.search;
    }
    if (isAuthenticated) {
      void checkNow();
      return;
    }
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(SESSION_SHOWN_KEY);
    }
  }, [isAuthenticated, checkNow, location.search]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void checkNow();
    };
    const handleFocus = () => { void checkNow(); };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, [isAuthenticated, checkNow]);

  return { dismiss };
};
