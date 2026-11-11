import React, { createRef } from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Input } from '../../../../src/shared/components/ui/Input';

describe('Input', () => {
  it('renders without label', () => {
    render(<Input placeholder="Enter text" />);
    expect(screen.getByPlaceholderText('Enter text')).toBeInTheDocument();
    expect(screen.queryByRole('label')).not.toBeInTheDocument();
  });

  it('renders with label', () => {
    render(<Input label="Username" />);
    expect(screen.getByText('Username')).toBeInTheDocument();
  });

  it('shows error message and error styling', () => {
    const { container } = render(<Input error="Required field" />);
    expect(screen.getByText('Required field')).toBeInTheDocument();
    const input = container.querySelector('input') as HTMLInputElement;
    expect(input.className).toContain('border-red-500');
  });

  it('does not show error styling when no error', () => {
    const { container } = render(<Input />);
    const input = container.querySelector('input') as HTMLInputElement;
    expect(input.className).not.toContain('border-red-500');
  });

  it('handles disabled state styling', () => {
    const { container } = render(<Input disabled />);
    const input = container.querySelector('input') as HTMLInputElement;
    expect(input).toBeDisabled();
    expect(input.className).toContain('cursor-not-allowed');
    expect(input.className).toContain('bg-gray-800');
  });

  it('forwards ref correctly', () => {
    const ref = createRef<HTMLInputElement>();
    render(<Input ref={ref} />);
    expect(ref.current).toBeInstanceOf(HTMLInputElement);
  });

  it('has displayName set', () => {
    expect(Input.displayName).toBe('Input');
  });

  it('passes through HTML input props', () => {
    render(<Input placeholder="Type here" type="email" data-testid="email-input" />);
    const input = screen.getByTestId('email-input');
    expect(input).toHaveAttribute('type', 'email');
    expect(input).toHaveAttribute('placeholder', 'Type here');
  });

  it('accepts user input', async () => {
    const user = userEvent.setup();
    render(<Input placeholder="Type here" />);
    const input = screen.getByPlaceholderText('Type here');
    await user.type(input, 'hello');
    expect(input).toHaveValue('hello');
  });

  it('merges custom className', () => {
    const { container } = render(<Input className="custom-input" />);
    const input = container.querySelector('input') as HTMLInputElement;
    expect(input.className).toContain('custom-input');
  });
});
