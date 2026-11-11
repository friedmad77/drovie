import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CircularProgress } from '../../../src/shared/components/ui/CircularProgress';

/**
 * The final mile has stages nothing measures: the cron window before rclone
 * starts, and `library_copy`, which is a plain `cp`. The ring must say "working,
 * amount unknown" there — printing "0%" invents a measurement, which is the
 * same class of lie as the unexplained 100% this whole feature removes.
 */
describe('CircularProgress — indeterminate', () => {
  it('shows no percentage when indeterminate', () => {
    render(<CircularProgress progress={0} indeterminate />);
    expect(screen.queryByText('0%')).toBeNull();
    expect(screen.getByTestId('circular-progress-indeterminate')).toBeTruthy();
  });

  it('never draws the checkmark when indeterminate, even at 100', () => {
    const { container } = render(<CircularProgress progress={100} indeterminate />);
    expect(container.querySelector('.checkmark-path')).toBeNull();
  });

  it('draws no progress arc when indeterminate', () => {
    // A filled arc is itself a measurement. Offset must be the full
    // circumference — an empty track under the spinner.
    const { container } = render(<CircularProgress progress={100} indeterminate size={40} strokeWidth={4} />);
    const circles = container.querySelectorAll('circle');
    const arc = circles[circles.length - 1];
    expect(arc.getAttribute('stroke-dashoffset')).toBe(arc.getAttribute('stroke-dasharray'));
  });

  it('is unchanged when not indeterminate', () => {
    const { container } = render(<CircularProgress progress={42} />);
    expect(screen.getByText('42%')).toBeTruthy();
    expect(screen.queryByTestId('circular-progress-indeterminate')).toBeNull();
    expect(container.querySelector('.checkmark-path')).toBeNull();
  });

  it('still draws the checkmark at 100 when not indeterminate', () => {
    const { container } = render(<CircularProgress progress={100} />);
    expect(container.querySelector('.checkmark-path')).toBeTruthy();
  });
});

/**
 * Completion is a fact about the TRANSFER, not about the number on the ring.
 * The processor's library download legitimately reaches 100% partway through
 * the final mile — rclone is done, but the copy to the media share has not
 * started and the file is not on the server. A ring that infers "done" from
 * "100%" draws a green checkmark there, contradicting the caption right beneath
 * it, which is the whole bug this feature exists to remove.
 */
describe('CircularProgress — explicit completion', () => {
  it('does not complete at 100% when the caller says the transfer is not done', () => {
    const { container } = render(<CircularProgress progress={100} complete={false} />);
    expect(container.querySelector('.checkmark-path')).toBeNull();
    expect(screen.getByText('100%')).toBeTruthy();
  });

  it('completes when the caller says so', () => {
    const { container } = render(<CircularProgress progress={100} complete />);
    expect(container.querySelector('.checkmark-path')).toBeTruthy();
  });

  it('falls back to the 100% rule when the caller says nothing', () => {
    // The admin surfaces still call this component without the prop.
    const { container, rerender } = render(<CircularProgress progress={100} />);
    expect(container.querySelector('.checkmark-path')).toBeTruthy();

    rerender(<CircularProgress progress={99} />);
    expect(container.querySelector('.checkmark-path')).toBeNull();
  });

  it('never completes while indeterminate, whatever the caller says', () => {
    const { container } = render(<CircularProgress progress={100} complete indeterminate />);
    expect(container.querySelector('.checkmark-path')).toBeNull();
  });

  it('never completes during put.io COMPLETING, whatever the caller says', () => {
    // COMPLETING pins percent_done at 100 and has its own purple variant.
    const { container } = render(<CircularProgress progress={100} complete status="COMPLETING" />);
    expect(container.querySelector('.checkmark-path')).toBeNull();
  });
});

describe('CircularProgress — warning', () => {
  it('renders the amber "!" and never the green complete state or checkmark', () => {
    const { container } = render(<CircularProgress progress={100} complete warning />);
    expect(screen.getByTestId('circular-progress-warning').textContent).toBe('!');
    expect(container.querySelector('.checkmark-path')).toBeNull();
    expect(container.querySelector('circle[stroke="#22c55e"]')).toBeNull();
    expect(container.querySelector('circle[stroke="#d97706"]')).toBeTruthy();
    expect(screen.queryByText('100%')).toBeNull();
  });

  it('draws a full ring and no spinner', () => {
    const { container } = render(<CircularProgress progress={100} warning size={40} strokeWidth={4} />);
    const circles = container.querySelectorAll('circle');
    expect(circles[circles.length - 1].getAttribute('stroke-dashoffset')).toBe('0');
    expect(container.querySelector('.animate-spin')).toBeNull();
  });

  it('takes precedence over stalled and completing', () => {
    const { container } = render(<CircularProgress progress={50} warning isStalled status="COMPLETING" />);
    expect(screen.getByTestId('circular-progress-warning')).toBeTruthy();
    expect(container.querySelector('circle[stroke="#a855f7"]')).toBeNull();
  });
});
