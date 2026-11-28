import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { TransferStageStepper } from '../../../src/shared/components/TransferStageStepper';

describe('TransferStageStepper', () => {
  it('marks earlier steps complete and the current one active', () => {
    render(<TransferStageStepper stage="library_download" localProgress={62} putioProgress={100} />);
    expect(screen.getByTestId('step-putio')).toHaveAttribute('data-state', 'complete');
    expect(screen.getByTestId('step-library')).toHaveAttribute('data-state', 'active');
    expect(screen.getByTestId('step-plex')).toHaveAttribute('data-state', 'pending');
  });

  it('renders an INDETERMINATE bar when progress is null, never NaN%', () => {
    render(<TransferStageStepper stage="library_download" localProgress={null} putioProgress={100} />);
    expect(screen.getByTestId('progress-bar')).toHaveAttribute('data-indeterminate', 'true');
    expect(screen.queryByText(/NaN/)).toBeNull();
  });

  it('shows no speed or ETA during the copy phase and explains the wait', () => {
    render(
      <TransferStageStepper stage="library_copy" localProgress={40}
        localSpeed={null} localEta={null} putioProgress={100} />
    );
    expect(screen.queryByTestId('transfer-speed')).toBeNull();
    expect(screen.queryByTestId('transfer-eta')).toBeNull();
    expect(screen.getByTestId('stage-caption')).toHaveTextContent(/copying to media share/i);
  });

  it('shows speed and ETA when the stage provides them', () => {
    render(
      <TransferStageStepper stage="library_download" localProgress={62}
        localSpeed={412_000_000} localEta={14} putioProgress={100} />
    );
    expect(screen.getByTestId('transfer-speed')).toBeInTheDocument();
    expect(screen.getByTestId('transfer-eta')).toHaveTextContent('14s');
  });

  it('flags stale processor data without hiding it', () => {
    render(<TransferStageStepper stage="library_download" localProgress={62} putioProgress={100} processorStale />);
    expect(screen.getByTestId('stale-flag')).toBeInTheDocument();
    expect(screen.getByTestId('progress-bar')).toBeInTheDocument();
  });

  it('putio_finalize uses putioCompletionProgress, not the pinned putioProgress=100', () => {
    render(
      <TransferStageStepper stage="putio_finalize" putioProgress={100}
        putioCompletionProgress={40} />
    );
    const bar = screen.getByTestId('progress-bar');
    expect(bar).toHaveAttribute('data-indeterminate', 'false');
    expect(bar).toHaveStyle({ width: '40%' });
  });

  it('putio_finalize with no completion progress yet renders indeterminate, not 0% or 100%', () => {
    render(
      <TransferStageStepper stage="putio_finalize" putioProgress={100}
        putioCompletionProgress={null} />
    );
    expect(screen.getByTestId('progress-bar')).toHaveAttribute('data-indeterminate', 'true');
  });
  // --- P2-b: the stepper REPLACES the old single-bar rendering, so anything it
  // omits is a regression against what users see today, not merely a gap.

  it('renders a numeric percent beside the bar during the put.io download', () => {
    render(<TransferStageStepper stage="putio_download" putioProgress={62} />);
    expect(screen.getByTestId('transfer-percent')).toHaveTextContent('62%');
  });

  it('omits the numeric percent when the bar is indeterminate, never 0% or NaN%', () => {
    render(<TransferStageStepper stage="library_download" localProgress={null} putioProgress={100} />);
    expect(screen.getByTestId('progress-bar')).toHaveAttribute('data-indeterminate', 'true');
    expect(screen.queryByTestId('transfer-percent')).toBeNull();
    expect(screen.queryByText(/NaN/)).toBeNull();
  });

  it('falls back to put.io speed/ETA during putio_download, where local* is always null', () => {
    render(
      <TransferStageStepper stage="putio_download" putioProgress={62}
        localSpeed={null} localEta={null}
        putioSpeed={412_000_000} putioEta={14} />
    );
    expect(screen.getByTestId('transfer-speed')).toBeInTheDocument();
    expect(screen.getByTestId('transfer-eta')).toHaveTextContent('14s');
  });

  it('falls back to put.io speed/ETA during putio_finalize too', () => {
    render(
      <TransferStageStepper stage="putio_finalize" putioProgress={100}
        putioCompletionProgress={40} localSpeed={null} localEta={null}
        putioSpeed={1_000_000} putioEta={30} />
    );
    expect(screen.getByTestId('transfer-speed')).toBeInTheDocument();
    expect(screen.getByTestId('transfer-eta')).toHaveTextContent('30s');
  });

  it('renders downloaded / size beside the bar', () => {
    render(
      <TransferStageStepper stage="putio_download" putioProgress={52}
        bytesDone={4_509_715_660} sizeBytes={8_697_308_282} />
    );
    expect(screen.getByTestId('transfer-bytes')).toHaveTextContent('4.2 GB / 8.1 GB');
  });

  it('omits the byte pair when the size is unknown, rather than showing 0 B / 0 B', () => {
    render(<TransferStageStepper stage="putio_download" putioProgress={52} bytesDone={0} sizeBytes={0} />);
    expect(screen.queryByTestId('transfer-bytes')).toBeNull();
  });

  it('NEVER borrows put.io speed/ETA for library_copy, which reports neither', () => {
    // A plain `cp` has no rate. Showing a stale put.io number here would be a
    // fabricated one, which is worse than showing nothing.
    render(
      <TransferStageStepper stage="library_copy" localProgress={40}
        localSpeed={null} localEta={null}
        putioSpeed={412_000_000} putioEta={14} />
    );
    expect(screen.queryByTestId('transfer-speed')).toBeNull();
    expect(screen.queryByTestId('transfer-eta')).toBeNull();
    expect(screen.getByTestId('stage-caption')).toHaveTextContent(/copying to media share/i);
  });

  it('keeps using the processor rate during library_download, not put.io\'s', () => {
    render(
      <TransferStageStepper stage="library_download" localProgress={62}
        localSpeed={1024} localEta={7}
        putioSpeed={412_000_000} putioEta={14} />
    );
    expect(screen.getByTestId('transfer-speed')).toHaveTextContent('1 KB/s');
    expect(screen.getByTestId('transfer-eta')).toHaveTextContent('7s');
  });
});

describe('TransferStageStepper — Plex warnings', () => {
  const runner = { title: 'The Runner', year: 2026, tmdbId: 1386315 };

  it('replaces "waiting to start" with what Plex matched', () => {
    render(<TransferStageStepper stage="library_download" localProgress={null} putioProgress={100} plexMismatch={runner} />);
    expect(screen.getByTestId('stage-caption'))
      .toHaveTextContent('Plex matched this as The Runner (2026). Fix the match in Plex.');
  });

  it('leaves the year out when Plex has none', () => {
    render(<TransferStageStepper stage="library_download" localProgress={null} putioProgress={100}
      plexMismatch={{ ...runner, year: null }} />);
    expect(screen.getByTestId('stage-caption'))
      .toHaveTextContent('Plex matched this as The Runner. Fix the match in Plex.');
  });

  it('says "Not found on Plex" when only plexMissing is set', () => {
    render(<TransferStageStepper stage="library_download" localProgress={null} putioProgress={100} plexMissing />);
    expect(screen.getByTestId('stage-caption')).toHaveTextContent('Not found on Plex');
  });

  it('prefers the mismatch over plexMissing', () => {
    render(<TransferStageStepper stage="plex_scan" localProgress={null} putioProgress={100} plexMissing plexMismatch={runner} />);
    expect(screen.getByTestId('stage-caption')).toHaveTextContent(/Plex matched this as The Runner/);
  });
});

