import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { UIProvider, useUI } from '../../../../src/shared/contexts/UIContext';
import { Toast } from '../../../../src/shared/components/ui/Toast';

// Helper to show a toast before testing the Toast component
const ToastTrigger = ({ message, type, duration }: { message: string; type: 'success' | 'error' | 'warning' | 'info'; duration?: number }) => {
  const { toast } = useUI();
  return (
    <button
      data-testid="show-toast"
      onClick={() => toast.showToast(message, type, duration)}
    >
      Show Toast
    </button>
  );
};

const renderToastWithTrigger = (props: { message: string; type: 'success' | 'error' | 'warning' | 'info'; duration?: number }) => {
  return render(
    <UIProvider>
      <ToastTrigger {...props} />
      <Toast />
    </UIProvider>
  );
};

describe('Toast', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns null when toast is not visible', () => {
    render(
      <UIProvider>
        <Toast />
      </UIProvider>
    );
    // Toast renders nothing when not visible
    expect(screen.queryByRole('button', { name: 'Close notification' })).not.toBeInTheDocument();
  });

  it('renders message when visible', async () => {
    renderToastWithTrigger({ message: 'Operation successful', type: 'success' });

    act(() => {
      screen.getByTestId('show-toast').click();
    });

    expect(screen.getByText('Operation successful')).toBeInTheDocument();
  });

  it('renders success icon', () => {
    renderToastWithTrigger({ message: 'Success!', type: 'success' });
    act(() => {
      screen.getByTestId('show-toast').click();
    });

    // Success toast has green styling
    const toast = screen.getByText('Success!').closest('div[class*="bg-green"]');
    expect(toast).toBeInTheDocument();
  });

  it('renders error icon', () => {
    renderToastWithTrigger({ message: 'Error!', type: 'error' });
    act(() => {
      screen.getByTestId('show-toast').click();
    });

    const toast = screen.getByText('Error!').closest('div[class*="bg-red"]');
    expect(toast).toBeInTheDocument();
  });

  it('renders warning icon', () => {
    renderToastWithTrigger({ message: 'Warning!', type: 'warning' });
    act(() => {
      screen.getByTestId('show-toast').click();
    });

    const toast = screen.getByText('Warning!').closest('div[class*="bg-yellow"]');
    expect(toast).toBeInTheDocument();
  });

  it('renders info icon', () => {
    renderToastWithTrigger({ message: 'Info!', type: 'info' });
    act(() => {
      screen.getByTestId('show-toast').click();
    });

    const toast = screen.getByText('Info!').closest('div[class*="bg-blue"]');
    expect(toast).toBeInTheDocument();
  });

  it('calls hideToast on close button click', () => {
    renderToastWithTrigger({ message: 'Dismiss me', type: 'info' });

    act(() => {
      screen.getByTestId('show-toast').click();
    });

    expect(screen.getByText('Dismiss me')).toBeInTheDocument();

    act(() => {
      screen.getByRole('button', { name: 'Close notification' }).click();
    });

    expect(screen.queryByText('Dismiss me')).not.toBeInTheDocument();
  });

  it('auto-hides after duration', () => {
    renderToastWithTrigger({ message: 'Auto hide', type: 'success', duration: 2000 });

    act(() => {
      screen.getByTestId('show-toast').click();
    });

    expect(screen.getByText('Auto hide')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(2000);
    });

    expect(screen.queryByText('Auto hide')).not.toBeInTheDocument();
  });

  it('auto-hides with default 3000ms duration', () => {
    renderToastWithTrigger({ message: 'Default duration', type: 'info' });

    act(() => {
      screen.getByTestId('show-toast').click();
    });

    expect(screen.getByText('Default duration')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(2999);
    });
    expect(screen.getByText('Default duration')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByText('Default duration')).not.toBeInTheDocument();
  });
});
