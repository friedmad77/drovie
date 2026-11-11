import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { scheduleUnfollowWithUndo } from '../../../src/shared/components/follows/UndoToastHelpers';

describe('scheduleUnfollowWithUndo', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('calls commit after the delay if undo is not invoked', async () => {
    const commit = vi.fn().mockResolvedValue(undefined);
    const revert = vi.fn();
    const handle = scheduleUnfollowWithUndo({ delayMs: 5000, commit, revert });
    vi.advanceTimersByTime(4999);
    expect(commit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2);
    await Promise.resolve();
    expect(commit).toHaveBeenCalledTimes(1);
    expect(revert).not.toHaveBeenCalled();
    expect(handle.isPending()).toBe(false);
  });

  it('calls revert and skips commit when undo is invoked before the delay', () => {
    const commit = vi.fn().mockResolvedValue(undefined);
    const revert = vi.fn();
    const handle = scheduleUnfollowWithUndo({ delayMs: 5000, commit, revert });
    handle.undo();
    vi.advanceTimersByTime(10000);
    expect(commit).not.toHaveBeenCalled();
    expect(revert).toHaveBeenCalledTimes(1);
    expect(handle.isPending()).toBe(false);
  });

  it('ignores undo after commit has fired', async () => {
    const commit = vi.fn().mockResolvedValue(undefined);
    const revert = vi.fn();
    const handle = scheduleUnfollowWithUndo({ delayMs: 100, commit, revert });
    vi.advanceTimersByTime(101);
    await Promise.resolve();
    handle.undo();
    expect(revert).not.toHaveBeenCalled();
    expect(commit).toHaveBeenCalledTimes(1);
  });
});
