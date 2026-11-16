import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, act } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { ScrollToTop } from '../../../src/shared/components/ScrollToTop';
import { restoreScrollState } from '../../../src/shared/utils/navigationHistory';

// PLX-309: going back returns to where the page was scrolled.

let nav: ReturnType<typeof useNavigate>;
const Grab = () => {
  nav = useNavigate();
  return null;
};

const scrollTo = vi.fn((_x: number, y: number) => {
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
});

const scrollPageTo = async (y: number) => {
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
  window.dispatchEvent(new Event('scroll'));
  // The tracker samples on the next animation frame.
  await act(async () => {
    await new Promise((r) => requestAnimationFrame(() => r(null)));
  });
};

const setup = () =>
  render(
    <MemoryRouter initialEntries={['/']}>
      <ScrollToTop />
      <Grab />
    </MemoryRouter>,
  );

describe('ScrollToTop', () => {
  beforeEach(() => {
    scrollTo.mockClear();
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
  });

  it('starts a new page at the top and restores the old one on back', async () => {
    setup();
    await scrollPageTo(1200);

    act(() => nav('/movie/550'));
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);

    act(() => nav(-1));
    expect(scrollTo).toHaveBeenLastCalledWith(0, 1200);
  });

  it('restores the pathname position on a push that asks for it', async () => {
    setup();
    await scrollPageTo(900);

    act(() => nav('/movie/550'));
    act(() => nav('/', { state: restoreScrollState }));
    expect(scrollTo).toHaveBeenLastCalledWith(0, 900);
  });

  it('leaves the scroll alone when only the query changes', async () => {
    setup();
    await scrollPageTo(400);
    scrollTo.mockClear();

    act(() => nav('/?tab=mine'));
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
