import React from 'react';
import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { IOSAppPromoBanner } from '../../../src/shared/components/layout/IOSAppPromoBanner';

const STORAGE_KEY = 'plex_app_promo_dismissed_v1';

// Install a real in-memory localStorage for this test file.
// The global test setup replaces window.localStorage with a vi.fn() mock
// (so AuthContext and other tests can spy on token operations), but these
// tests need actual get/set/clear semantics to exercise dismissal logic.
let store: Record<string, string> = {};
const realLocalStorage = {
  getItem: (key: string) => store[key] ?? null,
  setItem: (key: string, value: string) => { store[key] = value; },
  removeItem: (key: string) => { delete store[key]; },
  clear: () => { store = {}; },
  get length() { return Object.keys(store).length; },
  key: (index: number) => Object.keys(store)[index] ?? null,
};

beforeAll(() => {
  vi.stubGlobal('localStorage', realLocalStorage);
});

afterAll(() => {
  vi.unstubAllGlobals();
});

const setUserAgent = (ua: string) => {
  Object.defineProperty(window.navigator, 'userAgent', {
    value: ua,
    configurable: true,
  });
};

const DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15';
const IOS_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36';

describe('IOSAppPromoBanner', () => {
  beforeEach(() => {
    localStorage.clear();
    setUserAgent(DESKTOP_UA);
    vi.stubEnv('VITE_IOS_APP_PROMO', 'true');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('does not render unless the build enables the promo', () => {
    vi.stubEnv('VITE_IOS_APP_PROMO', '');
    render(<IOSAppPromoBanner />);
    expect(screen.queryByText(/PlexDrop is here/i)).not.toBeInTheDocument();
  });

  it('renders for desktop visitors by default and opens marketing page in a new tab', () => {
    render(<IOSAppPromoBanner />);
    expect(screen.getByText(/PlexDrop is here/i)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /get the app/i });
    // Default build base is '/'; a /plex build would give /plex/app/.
    expect(link).toHaveAttribute('href', '/app/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener') as unknown as string);
  });

  it('renders for iOS visitors', () => {
    setUserAgent(IOS_UA);
    render(<IOSAppPromoBanner />);
    expect(screen.getByText(/PlexDrop is here/i)).toBeInTheDocument();
  });

  it('does not render for Android visitors', () => {
    setUserAgent(ANDROID_UA);
    render(<IOSAppPromoBanner />);
    expect(screen.queryByText(/PlexDrop is here/i)).not.toBeInTheDocument();
  });

  it('does not render when dismissed within the last 30 days', () => {
    const fiveDaysAgo = Date.now() - 5 * 24 * 60 * 60 * 1000;
    localStorage.setItem(STORAGE_KEY, new Date(fiveDaysAgo).toISOString());
    render(<IOSAppPromoBanner />);
    expect(screen.queryByText(/PlexDrop is here/i)).not.toBeInTheDocument();
  });

  it('renders again when dismissal is older than 30 days', () => {
    const fortyDaysAgo = Date.now() - 40 * 24 * 60 * 60 * 1000;
    localStorage.setItem(STORAGE_KEY, new Date(fortyDaysAgo).toISOString());
    render(<IOSAppPromoBanner />);
    expect(screen.getByText(/PlexDrop is here/i)).toBeInTheDocument();
  });

  it('dismisses on click and persists to localStorage', () => {
    render(<IOSAppPromoBanner />);
    const dismissButton = screen.getByRole('button', { name: /dismiss/i });
    fireEvent.click(dismissButton);
    expect(screen.queryByText(/PlexDrop is here/i)).not.toBeInTheDocument();
    expect(localStorage.getItem(STORAGE_KEY)).toBeTruthy();
  });

  it('treats malformed localStorage value as not dismissed', () => {
    localStorage.setItem(STORAGE_KEY, 'not-a-date');
    render(<IOSAppPromoBanner />);
    expect(screen.getByText(/PlexDrop is here/i)).toBeInTheDocument();
  });
});
