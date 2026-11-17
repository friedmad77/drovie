/** Release channels an image is published on (PLX-365, tools/ci/release-channel.mjs). */
export const RELEASE_CHANNELS = ['stable', 'beta', 'nightly'] as const;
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
