import { LandingVerdict } from './landingDetector';

export interface FlipDecision {
  putioStatus: string;
  currentStatus: string;
  verdict: LandingVerdict;
  featureEnabled: boolean;
  processorReachable: boolean;
  correlated: boolean;
}

const FLIPPABLE_FROM = ['acquiring', 'approved'];

/**
 * Whether put.io completion should now write status='available'.
 *
 * Pre-integration behaviour was "flip the moment put.io says COMPLETED". Every
 * degraded path below returns to exactly that, which is what makes this safe:
 * the processor can DELAY the flip, but can never BLOCK it.
 */
export function shouldFlipToAvailable(d: FlipDecision): boolean {
  if (d.putioStatus !== 'COMPLETED') return false;
  if (!FLIPPABLE_FROM.includes(d.currentStatus)) return false;

  // Any of these means we have no trustworthy final-mile signal --
  // fall back to the pre-integration behaviour rather than waiting.
  if (!d.featureEnabled) return true;
  if (!d.processorReachable) return true;
  if (!d.correlated) return true;

  return d.verdict === 'landed' || d.verdict === 'timed_out';
}
