// Re-export of the canonical config so a bare `vitest` (no --config) and editor
// test integrations resolve the same setup as `npm test`.
//
// Do NOT inline a copy here. This file used to be a full duplicate and had
// silently drifted: it pointed `setupFiles` at the long-dead
// `./src/test/setup.ts` and lacked the `**/.claude/**` exclusion, so a bare
// `vitest` globbed into nested worktrees and ran their backend tests.
export { default } from './configs/build/vitest.config';
