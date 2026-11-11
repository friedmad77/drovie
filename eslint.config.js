// Re-export of the canonical config so editor ESLint integrations, which
// auto-discover `eslint.config.js` at the repo root and cannot be pointed at
// `--config`, see exactly what `npm run lint` sees.
//
// Do NOT inline a copy here. This file used to be a full duplicate and had
// silently drifted: it was missing the `.claude/worktrees/` ignore, so editors
// linted into nested worktree checkouts.
export { default } from './configs/build/eslint.config.js';
