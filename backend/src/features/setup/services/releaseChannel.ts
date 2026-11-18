/**
 * Release channels an image is published on (PLX-365, PLX-382, tools/ci/release-channel.mjs).
 * Stable and beta come from tags; nightly is built from main once a day; edge
 * on every green merge, for testing Drovie itself.
 */
export const RELEASE_CHANNELS = ['stable', 'beta', 'nightly', 'edge'] as const;
export type ReleaseChannel = (typeof RELEASE_CHANNELS)[number] | 'dev';

/**
 * The channel this build was cut for, baked in as DROVIE_CHANNEL. A stable
 * release is also published on beta, so this says where the build came from,
 * not which channel the owner follows. Anything unrecognised reads as "dev".
 */
export function releaseChannel(): ReleaseChannel {
  const raw = process.env.DROVIE_CHANNEL?.trim().toLowerCase();
  return (RELEASE_CHANNELS as readonly string[]).includes(raw ?? '') ? (raw as ReleaseChannel) : 'dev';
}
