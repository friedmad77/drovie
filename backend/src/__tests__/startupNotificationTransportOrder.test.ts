/// <reference types="jest" />

/**
 * Notification transports must be initialized before anything that can emit a
 * notification starts.
 *
 * `pushNotificationService.initialize()` and `apnsService.initialize()` used to
 * sit near the end of boot, *after* `initializePlexAvailabilityService` (whose
 * scheduler runs an availability check immediately) and after
 * `await scoringJobService.start()` (a full-library walk, measured at 4m44s in
 * production). The result: for nearly five minutes after every restart, any
 * request the scheduler found on Plex sent its email and silently lost both push
 * channels — web push logged "Push service not initialized", and APNs was
 * skipped without a word because `isReady()` returned false. Deploys restart the
 * backend, so this fired on every deploy.
 *
 * A source-order assertion because the ordering *is* the invariant and there is
 * no seam to unit test it through — `index.ts` is a top-level boot script. Same
 * approach as `omdbSingleClient.test.ts`, which guards a structural rule the
 * same way and for the same reason: cheap, runs in the normal suite, and states
 * its rationale in the failure message.
 */

import { readFileSync } from 'fs';
import { join } from 'path';

const INDEX = join(__dirname, '..', 'index.ts');

/**
 * Blank out comment-only lines, preserving offsets so positions stay comparable.
 * Without this the scan matches the prose in the very comment that explains this
 * invariant, which names the calls it is describing.
 */
function codeOnly(source: string): string {
  return source
    .split('\n')
    .map((line) => {
      const t = line.trim();
      return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') ? ' '.repeat(line.length) : line;
    })
    .join('\n');
}

/** Index of a call's first occurrence in index.ts, or -1. */
function positionOf(source: string, needle: string): number {
  return source.indexOf(needle);
}

describe('startup ordering: notification transports', () => {
  const source = codeOnly(readFileSync(INDEX, 'utf8'));

  const TRANSPORTS = [
    'pushNotificationService.initialize()',
    'apnsService.initialize()',
  ];

  // Everything below can emit a notification (directly, or via a scheduler it
  // starts that runs a check immediately).
  const EMITTERS = [
    'initializePlexAvailabilityService(',
    'scoringJobService.start()',
    'initializeAvailabilityService(',
  ];

  it.each(TRANSPORTS)('%s is called in index.ts', (transport) => {
    expect(positionOf(source, transport)).toBeGreaterThan(-1);
  });

  it.each(EMITTERS)('%s is called in index.ts', (emitter) => {
    expect(positionOf(source, emitter)).toBeGreaterThan(-1);
  });

  it('initializes both transports before any notification emitter starts', () => {
    const lastTransport = Math.max(...TRANSPORTS.map((t) => positionOf(source, t)));
    const firstEmitter = Math.min(...EMITTERS.map((e) => positionOf(source, e)));

    const lineOf = (idx: number) => source.slice(0, idx).split('\n').length;

    expect({
      lastTransportInitLine: lineOf(lastTransport),
      firstEmitterStartLine: lineOf(firstEmitter),
    }).toEqual(
      expect.objectContaining({
        lastTransportInitLine: expect.any(Number),
      })
    );

    // The actual pin. If this fails, a notification produced during the startup
    // window will send its email and silently drop push + APNs.
    expect(lastTransport).toBeLessThan(firstEmitter);
  });
});
