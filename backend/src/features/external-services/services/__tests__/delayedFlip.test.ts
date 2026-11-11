import { shouldFlipToAvailable } from '../delayedFlip';

describe('shouldFlipToAvailable', () => {
  const base = {
    putioStatus: 'COMPLETED',
    currentStatus: 'acquiring',
    verdict: 'waiting' as const,
    featureEnabled: true,
    processorReachable: true,
    correlated: true,
  };

  it('does not flip while the final mile is still running', () => {
    expect(shouldFlipToAvailable(base)).toBe(false);
  });

  it('flips once the file has landed', () => {
    expect(shouldFlipToAvailable({ ...base, verdict: 'landed' })).toBe(true);
  });

  it('flips when the safety valve expires', () => {
    expect(shouldFlipToAvailable({ ...base, verdict: 'timed_out' })).toBe(true);
  });

  it('flips immediately when the daemon is unreachable', () => {
    expect(shouldFlipToAvailable({ ...base, processorReachable: false })).toBe(true);
  });

  it('flips immediately when the transfer could not be correlated', () => {
    expect(shouldFlipToAvailable({ ...base, correlated: false })).toBe(true);
  });

  it('flips immediately when the feature is disabled (kill switch)', () => {
    expect(shouldFlipToAvailable({ ...base, featureEnabled: false })).toBe(true);
  });

  it('never flips before put.io itself is COMPLETED', () => {
    expect(shouldFlipToAvailable({ ...base, putioStatus: 'DOWNLOADING', verdict: 'landed' })).toBe(false);
  });

  it('does not re-flip a request already available', () => {
    expect(shouldFlipToAvailable({ ...base, currentStatus: 'available', verdict: 'landed' })).toBe(false);
  });
});
