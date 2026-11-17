import React from 'react';
import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const apiGet = vi.fn();
vi.mock('../../../src/shared/utils/api', () => ({ api: { get: (...args: unknown[]) => apiGet(...args) } }));

import { IOSAppPromoBanner } from '../../../src/shared/components/layout/IOSAppPromoBanner';

const STORAGE_KEY = 'plex_app_promo_dismissed_v1';
const HAS_APP_KEY = 'drovie_has_apple_app_v1';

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
    apiGet.mockReset();
    apiGet.mockResolvedValue({ usesAppleApp: false });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders for desktop visitors by default and opens marketing page in a new tab', () => {
    render(<IOSAppPromoBanner />);
    expect(screen.getByText(/Drovie for Plex is here/i)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /get the app/i });
    expect(link).toHaveAttribute('href', 'https://drovie.app/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener') as unknown as string);
  });

  it('renders for iOS visitors', () => {
    setUserAgent(IOS_UA);
    render(<IOSAppPromoBanner />);
    expect(screen.getByText(/Drovie for Plex is here/i)).toBeInTheDocument();
  });

  it('does not render for Android visitors', () => {
    setUserAgent(ANDROID_UA);
    render(<IOSAppPromoBanner />);
    expect(screen.queryByText(/Drovie for Plex is here/i)).not.toBeInTheDocument();
  });

  it('does not render when dismissed within the last 30 days', () => {
    const fiveDaysAgo = Date.now() - 5 * 24 * 60 * 60 * 1000;
    localStorage.setItem(STORAGE_KEY, new Date(fiveDaysAgo).toISOString());
    render(<IOSAppPromoBanner />);
    expect(screen.queryByText(/Drovie for Plex is here/i)).not.toBeInTheDocument();
  });

  it('renders again when dismissal is older than 30 days', () => {
    const fortyDaysAgo = Date.now() - 40 * 24 * 60 * 60 * 1000;
    localStorage.setItem(STORAGE_KEY, new Date(fortyDaysAgo).toISOString());
    render(<IOSAppPromoBanner />);
    expect(screen.getByText(/Drovie for Plex is here/i)).toBeInTheDocument();
  });

  it('dismisses on click and persists to localStorage', () => {
    render(<IOSAppPromoBanner />);
    const dismissButton = screen.getByRole('button', { name: /dismiss/i });
    fireEvent.click(dismissButton);
    expect(screen.queryByText(/Drovie for Plex is here/i)).not.toBeInTheDocument();
    expect(localStorage.getItem(STORAGE_KEY)).toBeTruthy();
  });

  it('treats malformed localStorage value as not dismissed', () => {
    localStorage.setItem(STORAGE_KEY, 'not-a-date');
    render(<IOSAppPromoBanner />);
    expect(screen.getByText(/Drovie for Plex is here/i)).toBeInTheDocument();
  });

  // PLX-364: no point advertising the app to someone who already uses it.
  it('does not ask the server when signed out', () => {
    render(<IOSAppPromoBanner />);
    expect(apiGet).not.toHaveBeenCalled();
    expect(screen.getByText(/Drovie for Plex is here/i)).toBeInTheDocument();
  });

  it('hides for good once the server says the account uses the app', async () => {
    apiGet.mockResolvedValue({ usesAppleApp: true });
    render(<IOSAppPromoBanner signedIn />);
    expect(apiGet).toHaveBeenCalledWith('/api/auth/apple-app');
    await waitFor(() => expect(screen.queryByText(/Drovie for Plex is here/i)).not.toBeInTheDocument());
    expect(localStorage.getItem(HAS_APP_KEY)).toBe('true');
  });

  it('keeps showing when the account does not use the app, or the check fails', async () => {
    render(<IOSAppPromoBanner signedIn />);
    await waitFor(() => expect(apiGet).toHaveBeenCalled());
    expect(screen.getByText(/Drovie for Plex is here/i)).toBeInTheDocument();

    apiGet.mockRejectedValue(new Error('offline'));
    render(<IOSAppPromoBanner signedIn />);
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2));
    expect(screen.getAllByText(/Drovie for Plex is here/i).length).toBeGreaterThan(0);
  });

  it('stays hidden, even signed out, in a browser that already learned the account uses the app', () => {
    localStorage.setItem(HAS_APP_KEY, 'true');
    render(<IOSAppPromoBanner />);
    expect(screen.queryByText(/Drovie for Plex is here/i)).not.toBeInTheDocument();
  });
});
