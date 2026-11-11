import React, { createRef } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Card } from '../../../../src/shared/components/ui/Card';

describe('Card', () => {
  it('renders children', () => {
    render(<Card><p>Card content</p></Card>);
    expect(screen.getByText('Card content')).toBeInTheDocument();
  });

  it('has displayName set', () => {
    expect(Card.displayName).toBe('Card');
  });

  it('applies hover classes when hover={true}', () => {
    const { container } = render(<Card hover>Content</Card>);
    const div = container.firstChild as HTMLElement;
    expect(div.className).toContain('hover:shadow-xl');
    expect(div.className).toContain('hover:-translate-y-1');
  });

  it('does not apply hover classes by default', () => {
    const { container } = render(<Card>Content</Card>);
    const div = container.firstChild as HTMLElement;
    expect(div.className).not.toContain('hover:shadow-xl');
    expect(div.className).not.toContain('hover:-translate-y-1');
  });

  it('handles onClick', async () => {
    const handleClick = vi.fn();
    const user = userEvent.setup();
    render(<Card onClick={handleClick}>Clickable</Card>);
    await user.click(screen.getByText('Clickable'));
    expect(handleClick).toHaveBeenCalledOnce();
  });

  it('forwards ref correctly', () => {
    const ref = createRef<HTMLDivElement>();
    render(<Card ref={ref}>Ref content</Card>);
    expect(ref.current).toBeInstanceOf(HTMLDivElement);
    expect(ref.current?.textContent).toBe('Ref content');
  });

  it('merges custom className', () => {
    const { container } = render(<Card className="extra-class">Content</Card>);
    const div = container.firstChild as HTMLElement;
    expect(div.className).toContain('extra-class');
    expect(div.className).toContain('bg-plex-dark');
  });

  it('applies base classes', () => {
    const { container } = render(<Card>Content</Card>);
    const div = container.firstChild as HTMLElement;
    expect(div.className).toContain('bg-plex-dark');
    expect(div.className).toContain('rounded-xl');
    expect(div.className).toContain('shadow-lg');
  });
});
