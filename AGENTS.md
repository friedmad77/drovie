# AGENTS.md

**This repo's agent guidance lives in [CLAUDE.md](CLAUDE.md). Read that file — it is the single source of truth, regardless of which agent or tool you are.**

Everything that used to be duplicated here now lives in `CLAUDE.md` and the nested guides it links (`src/CLAUDE.md`, `backend/src/CLAUDE.md`, `configs/CLAUDE.md`, `docs/API.md`). Deployment rules, the availability-flip contract, the config-resolution rules, and the API-client contract are all there.

## Why this file is a pointer and not a copy

It used to be a 591-line near-verbatim copy of `CLAUDE.md`. It drifted, exactly the way duplicated configs in this repo drift:

- It still asserted that root-level `tailwind.config.js` is a "stale leftover" and that "editing them does nothing." That is false and actively harmful — deleting `tailwind.config.js` fails the build outright, and deleting `postcss.config.js` silently ships a 9 KB stylesheet in place of a 134 KB one. See the config-resolution table in `CLAUDE.md`.
- It linked to `configs/AGENTS.md`, `testing/AGENTS.md`, `src/AGENTS.md`, and `backend/src/AGENTS.md`. **None of those files have ever existed.**

Two hand-maintained copies of the same rules mean one of them is wrong and nobody knows which. **Do not re-expand this file.** If guidance needs to change, change `CLAUDE.md`.
