import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal } from '../../../../src/shared/components/ui/Modal';

// Mock the icons module
vi.mock('../../../../src/shared/components/ui/icons', () => ({
  X: (props: React.SVGAttributes<SVGElement>) => <svg data-testid="x-icon" {...props} />,
}));

describe('Modal', () => {
  afterEach(() => {
    document.body.style.overflow = '';
  });

  it('returns null when isOpen={false}', () => {
    const { container } = render(
      <Modal isOpen={false} onClose={() => {}}>
        <p>Content</p>
      </Modal>
    );
    expect(container.innerHTML).toBe('');
  });

  it('renders children when isOpen={true}', () => {
    render(
      <Modal isOpen={true} onClose={() => {}}>
        <p>Modal content</p>
      </Modal>
    );
    expect(screen.getByText('Modal content')).toBeInTheDocument();
  });

  it('renders title when provided', () => {
    render(
      <Modal isOpen={true} onClose={() => {}} title="My Modal">
        <p>Content</p>
      </Modal>
    );
    expect(screen.getByText('My Modal')).toBeInTheDocument();
  });

  it('does not render header when title is not provided', () => {
    const { container } = render(
      <Modal isOpen={true} onClose={() => {}}>
        <p>Content</p>
      </Modal>
    );
    // No close button in header since there's no title
    expect(screen.queryByTestId('x-icon')).not.toBeInTheDocument();
    // Content should still render
    expect(container.textContent).toContain('Content');
  });

  it('renders headerActions', () => {
    render(
      <Modal isOpen={true} onClose={() => {}} title="Modal" headerActions={<button>Action</button>}>
        <p>Content</p>
      </Modal>
    );
    expect(screen.getByRole('button', { name: 'Action' })).toBeInTheDocument();
  });

  it('calls onClose when overlay clicked', async () => {
    const handleClose = vi.fn();
    const user = userEvent.setup();
    render(
      <Modal isOpen={true} onClose={handleClose}>
        <p>Content</p>
      </Modal>
    );
    // The overlay is the div with bg-black/70
    const overlay = document.querySelector('.bg-black\\/70') as HTMLElement;
    await user.click(overlay);
    expect(handleClose).toHaveBeenCalledOnce();
  });

  it('sets body overflow hidden when open', () => {
    render(
      <Modal isOpen={true} onClose={() => {}}>
        <p>Content</p>
      </Modal>
    );
    expect(document.body.style.overflow).toBe('hidden');
  });

  it('restores body overflow on unmount', () => {
    const { unmount } = render(
      <Modal isOpen={true} onClose={() => {}}>
        <p>Content</p>
      </Modal>
    );
    expect(document.body.style.overflow).toBe('hidden');
    unmount();
    expect(document.body.style.overflow).toBe('unset');
  });

  it('restores body overflow when closed', () => {
    const { rerender } = render(
      <Modal isOpen={true} onClose={() => {}}>
        <p>Content</p>
      </Modal>
    );
    expect(document.body.style.overflow).toBe('hidden');

    rerender(
      <Modal isOpen={false} onClose={() => {}}>
        <p>Content</p>
      </Modal>
    );
    expect(document.body.style.overflow).toBe('unset');
  });

  it('applies default lg size class', () => {
    render(
      <Modal isOpen={true} onClose={() => {}}>
        <p>Content</p>
      </Modal>
    );
    const modalContainer = document.querySelector('.max-w-4xl');
    expect(modalContainer).toBeInTheDocument();
  });

  it('applies sm size class', () => {
    render(
      <Modal isOpen={true} onClose={() => {}} size="sm">
        <p>Content</p>
      </Modal>
    );
    expect(document.querySelector('.max-w-md')).toBeInTheDocument();
  });

  it('applies md size class', () => {
    render(
      <Modal isOpen={true} onClose={() => {}} size="md">
        <p>Content</p>
      </Modal>
    );
    expect(document.querySelector('.max-w-2xl')).toBeInTheDocument();
  });

  it('applies xl size class', () => {
    render(
      <Modal isOpen={true} onClose={() => {}} size="xl">
        <p>Content</p>
      </Modal>
    );
    expect(document.querySelector('.max-w-6xl')).toBeInTheDocument();
  });

  it('applies full size class', () => {
    render(
      <Modal isOpen={true} onClose={() => {}} size="full">
        <p>Content</p>
      </Modal>
    );
    expect(document.querySelector('.max-w-full')).toBeInTheDocument();
  });
});
