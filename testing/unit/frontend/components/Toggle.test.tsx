import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Toggle } from '../../../../src/shared/components/ui/Toggle';

describe('Toggle', () => {
  it('renders label text', () => {
    render(<Toggle enabled={false} onChange={() => {}} label="Enable feature" />);
    expect(screen.getByText('Enable feature')).toBeInTheDocument();
  });

  it('renders description when provided', () => {
    render(
      <Toggle
        enabled={false}
        onChange={() => {}}
        label="Feature"
        description="This enables the feature"
      />
    );
    expect(screen.getByText('This enables the feature')).toBeInTheDocument();
  });

  it('does not render description when not provided', () => {
    const { container } = render(
      <Toggle enabled={false} onChange={() => {}} label="Feature" />
    );
    expect(container.querySelector('p')).not.toBeInTheDocument();
  });

  it('calls onChange with toggled value on click', async () => {
    const handleChange = vi.fn();
    const user = userEvent.setup();
    render(<Toggle enabled={false} onChange={handleChange} label="Feature" />);
    await user.click(screen.getByRole('button'));
    expect(handleChange).toHaveBeenCalledWith(true);
  });

  it('calls onChange with false when currently enabled', async () => {
    const handleChange = vi.fn();
    const user = userEvent.setup();
    render(<Toggle enabled={true} onChange={handleChange} label="Feature" />);
    await user.click(screen.getByRole('button'));
    expect(handleChange).toHaveBeenCalledWith(false);
  });

  it('does not call onChange when disabled', async () => {
    const handleChange = vi.fn();
    const user = userEvent.setup();
    render(<Toggle enabled={false} onChange={handleChange} label="Feature" disabled />);
    await user.click(screen.getByRole('button'));
    expect(handleChange).not.toHaveBeenCalled();
  });

  it('applies enabled visual state', () => {
    render(<Toggle enabled={true} onChange={() => {}} label="Feature" />);
    const button = screen.getByRole('button');
    expect(button.className).toContain('bg-plex-orange');
  });

  it('applies disabled visual state', () => {
    render(<Toggle enabled={false} onChange={() => {}} label="Feature" />);
    const button = screen.getByRole('button');
    expect(button.className).toContain('bg-plex-gray-light');
  });

  it('applies disabled styling when disabled prop is true', () => {
    render(<Toggle enabled={false} onChange={() => {}} label="Feature" disabled />);
    const button = screen.getByRole('button');
    expect(button.className).toContain('opacity-50');
    expect(button.className).toContain('cursor-not-allowed');
  });

  it('moves toggle knob when enabled', () => {
    const { container } = render(<Toggle enabled={true} onChange={() => {}} label="Feature" />);
    const knob = container.querySelector('span.inline-block') as HTMLElement;
    expect(knob.className).toContain('translate-x-6');
  });

  it('moves toggle knob to start when disabled', () => {
    const { container } = render(<Toggle enabled={false} onChange={() => {}} label="Feature" />);
    const knob = container.querySelector('span.inline-block') as HTMLElement;
    expect(knob.className).toContain('translate-x-1');
  });
});
