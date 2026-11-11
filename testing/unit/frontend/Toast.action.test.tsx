import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { UIProvider, useUI } from '../../../src/shared/contexts/UIContext';
import { Toast } from '../../../src/shared/components/ui/Toast';

const Trigger = ({ onUndo }: { onUndo: () => void }) => {
  const { toast } = useUI();
  return (
    <button
      onClick={() =>
        toast.showToast('Untracked Fight Club', 'success', 5000, {
          label: 'Undo',
          onClick: onUndo,
        })
      }
    >
      fire
    </button>
  );
};

describe('Toast action button', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders the action label and invokes the handler on click', () => {
    const handler = vi.fn();
    render(
      <UIProvider>
        <Trigger onUndo={handler} />
        <Toast />
      </UIProvider>
    );
    fireEvent.click(screen.getByText('fire'));
    expect(screen.getByText('Untracked Fight Club')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('omits the action button when none is passed', () => {
    const NoAction = () => {
      const { toast } = useUI();
      return <button onClick={() => toast.showToast('plain', 'info')}>fire</button>;
    };
    render(
      <UIProvider>
        <NoAction />
        <Toast />
      </UIProvider>
    );
    fireEvent.click(screen.getByText('fire'));
    expect(screen.queryByRole('button', { name: /undo/i })).not.toBeInTheDocument();
  });
});
