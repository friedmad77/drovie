import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CollapsibleSection } from '../../../../src/shared/components/ui/CollapsibleSection';

// Mock heroicons
vi.mock('@heroicons/react/24/outline', () => ({
  ChevronDownIcon: (props: React.SVGAttributes<SVGElement>) => (
    <svg data-testid="chevron-down" {...props} />
  ),
  ChevronUpIcon: (props: React.SVGAttributes<SVGElement>) => (
    <svg data-testid="chevron-up" {...props} />
  ),
}));

describe('CollapsibleSection', () => {
  beforeEach(() => {
    vi.mocked(localStorage.getItem).mockReturnValue(null);
    vi.mocked(localStorage.setItem).mockClear();
  });

  it('renders title', () => {
    render(
      <CollapsibleSection id="test" title="My Section">
        <p>Content</p>
      </CollapsibleSection>
    );
    expect(screen.getByText('My Section')).toBeInTheDocument();
  });

  it('shows count badge', () => {
    render(
      <CollapsibleSection id="test" title="Section" count={5}>
        <p>Content</p>
      </CollapsibleSection>
    );
    expect(screen.getByText('5')).toBeInTheDocument();
  });

  it('shows countText badge', () => {
    render(
      <CollapsibleSection id="test" title="Section" countText="5 items">
        <p>Content</p>
      </CollapsibleSection>
    );
    expect(screen.getByText('5 items')).toBeInTheDocument();
  });

  it('renders icon when provided', () => {
    const TestIcon = ({ className }: { className?: string }) => (
      <svg data-testid="test-icon" className={className} />
    );
    render(
      <CollapsibleSection id="test" title="Section" icon={TestIcon}>
        <p>Content</p>
      </CollapsibleSection>
    );
    expect(screen.getByTestId('test-icon')).toBeInTheDocument();
  });

  it('starts collapsed by default', () => {
    render(
      <CollapsibleSection id="test" title="Section">
        <p>Content</p>
      </CollapsibleSection>
    );
    const button = screen.getByRole('button');
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('starts expanded when defaultExpanded={true}', () => {
    render(
      <CollapsibleSection id="test" title="Section" defaultExpanded={true}>
        <p>Content</p>
      </CollapsibleSection>
    );
    const button = screen.getByRole('button');
    expect(button).toHaveAttribute('aria-expanded', 'true');
  });

  it('toggles content visibility on click', async () => {
    const user = userEvent.setup();
    render(
      <CollapsibleSection id="test" title="Section">
        <p>Content</p>
      </CollapsibleSection>
    );
    const button = screen.getByRole('button');
    expect(button).toHaveAttribute('aria-expanded', 'false');

    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');

    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('toggles on Enter key', async () => {
    const user = userEvent.setup();
    render(
      <CollapsibleSection id="test" title="Section">
        <p>Content</p>
      </CollapsibleSection>
    );
    const button = screen.getByRole('button');
    button.focus();
    await user.keyboard('{Enter}');
    expect(button).toHaveAttribute('aria-expanded', 'true');
  });

  it('toggles on Space key', async () => {
    const user = userEvent.setup();
    render(
      <CollapsibleSection id="test" title="Section">
        <p>Content</p>
      </CollapsibleSection>
    );
    const button = screen.getByRole('button');
    button.focus();
    await user.keyboard(' ');
    expect(button).toHaveAttribute('aria-expanded', 'true');
  });

  it('sets aria-expanded and aria-controls correctly', () => {
    render(
      <CollapsibleSection id="my-section" title="Section">
        <p>Content</p>
      </CollapsibleSection>
    );
    const button = screen.getByRole('button');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveAttribute('aria-controls', 'section-my-section-content');

    const content = document.getElementById('section-my-section-content');
    expect(content).toBeInTheDocument();
  });

  it('persists state to localStorage', async () => {
    const user = userEvent.setup();
    render(
      <CollapsibleSection id="persist-test" title="Section">
        <p>Content</p>
      </CollapsibleSection>
    );

    await user.click(screen.getByRole('button'));
    expect(localStorage.setItem).toHaveBeenCalledWith(
      'mobile-section-persist-test-expanded',
      'true'
    );
  });

  it('reads initial state from localStorage', () => {
    vi.mocked(localStorage.getItem).mockReturnValue('true');
    render(
      <CollapsibleSection id="stored" title="Section">
        <p>Content</p>
      </CollapsibleSection>
    );
    const button = screen.getByRole('button');
    expect(button).toHaveAttribute('aria-expanded', 'true');
  });

  it('content area has aria-hidden matching collapsed state', async () => {
    const user = userEvent.setup();
    render(
      <CollapsibleSection id="aria-test" title="Section">
        <p>Content</p>
      </CollapsibleSection>
    );
    const content = document.getElementById('section-aria-test-content')!;
    expect(content).toHaveAttribute('aria-hidden', 'true');

    await user.click(screen.getByRole('button'));
    expect(content).toHaveAttribute('aria-hidden', 'false');
  });
});
