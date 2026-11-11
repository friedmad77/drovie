import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useEffect, useRef } from 'react';
import { render, screen, act, fireEvent, within } from '@testing-library/react';
import { UIProvider, useUI } from '../../../contexts/UIContext';
import { Toast } from '../Toast';
import { scheduleUnfollowWithUndo } from '../../follows/UndoToastHelpers';

interface TriggerProps {
  commitA: () => void;
  revertA: () => void;
  commitB: () => void;
  revertB: () => void;
}

// Simulates two rapid-fire pending-untrack flows like the one in UserRequests.handleUntrack —
// each schedules a 5s commit, registers an Undo handle, and surfaces a toast with that handle.
const Trigger = ({ commitA, revertA, commitB, revertB }: TriggerProps) => {
  const { toast } = useUI();
  const fired = useRef(false);
  useEffect(() => {
    if (fired.current) return;
    fired.current = true;
    const handleA = scheduleUnfollowWithUndo({ delayMs: 5000, commit: commitA, revert: revertA });
    toast.showToast('Untracked A', 'success', 5000, {
      label: 'Undo',
      onClick: () => handleA.undo(),
    });
    const handleB = scheduleUnfollowWithUndo({ delayMs: 5000, commit: commitB, revert: revertB });
    toast.showToast('Untracked B', 'success', 5000, {
      label: 'Undo',
      onClick: () => handleB.undo(),
    });
  }, [toast, commitA, commitB, revertA, revertB]);
  return null;
};

describe('Toast multi-toast support', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows two pending-untrack toasts simultaneously and Undo on the first cancels its commit', () => {
    const commitA = vi.fn();
    const revertA = vi.fn();
    const commitB = vi.fn();
    const revertB = vi.fn();

    render(
      <UIProvider>
        <Trigger commitA={commitA} revertA={revertA} commitB={commitB} revertB={revertB} />
        <Toast />
      </UIProvider>
    );

    // Both toasts should be visible at the same time — without multi-toast support, the
    // second one would replace the first and we'd lose the Undo affordance for A.
    expect(screen.getByText('Untracked A')).toBeInTheDocument();
    expect(screen.getByText('Untracked B')).toBeInTheDocument();

    // Find the toast for A and click its Undo button.
    const toastA = screen.getByText('Untracked A').closest('[data-testid^="toast-"]') as HTMLElement;
    expect(toastA).not.toBeNull();
    fireEvent.click(within(toastA).getByRole('button', { name: 'Undo' }));

    // The row reappeared because the Undo handle's revert ran.
    expect(revertA).toHaveBeenCalledTimes(1);

    // Toast A should disappear from the DOM; toast B remains.
    expect(screen.queryByText('Untracked A')).not.toBeInTheDocument();
    expect(screen.getByText('Untracked B')).toBeInTheDocument();

    // Advance past both 5s commit windows.
    act(() => {
      vi.advanceTimersByTime(6000);
    });

    // A's commit was cancelled by the Undo; B's commit fired normally.
    expect(commitA).not.toHaveBeenCalled();
    expect(commitB).toHaveBeenCalledTimes(1);
  });

  it('auto-hides on schedule even when unrelated UI state changes during the timer', () => {
    // Regression: ToastItem's auto-dismiss timer was wired to a `toastApi` dep that
    // recomputes on every UIState change (modals/loading/other toasts). Each unrelated
    // dispatch cleared the timer and restarted it from zero, so in an active UI a toast
    // could remain visible far past its duration.
    const TriggerOnce = () => {
      const { toast, modals } = useUI();
      const fired = useRef(false);
      useEffect(() => {
        if (fired.current) return;
        fired.current = true;
        toast.showToast('hello', 'info', 1000);
      }, [toast]);
      return (
        <button data-testid="unrelated" onClick={() => modals.openBlockedMoviesModal()}>
          open modal
        </button>
      );
    };

    render(
      <UIProvider>
        <TriggerOnce />
        <Toast />
      </UIProvider>
    );

    expect(screen.getByText('hello')).toBeInTheDocument();

    // Burn 800ms of the 1000ms duration, then dispatch an unrelated state change.
    act(() => {
      vi.advanceTimersByTime(800);
    });
    act(() => {
      fireEvent.click(screen.getByTestId('unrelated'));
    });

    // Only 200ms left on the toast's original timer. Advance just past that.
    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(screen.queryByText('hello')).not.toBeInTheDocument();
  });
});
