# Configuration

Build, lint, and database config files. The `package.json` scripts at the project root explicitly point at the files under `configs/build/` (e.g. `vite --config configs/build/vite.config.ts`).

**Not every config lives here.** Tailwind and PostCSS are auto-discovered from the process cwd and must stay at the repo root — see "Configs That Must Stay at the Root" below before moving or deleting anything.

## Layout

```
configs/
├── build/
│   ├── vite.config.ts            # Dev server AND production build (npm run dev/build/preview)
│   ├── vitest.config.ts          # Vitest config (extends vite.config)
│   ├── eslint.config.js          # npm run lint
│   ├── tsconfig.json             # Root TS config (project references)
│   ├── tsconfig.app.json         # App code
│   └── tsconfig.node.json        # Node-side (vite.config.ts, etc.)
├── database/                     # ⚠️ ALL STALE — see below. Nothing loads these.
│   ├── jest.config.js            # DEAD (backend/jest.config.js is the live one)
│   ├── migrate.config.js         # DEAD (runner is backend/run-unified-migrations.js)
│   └── tsconfig.backend.json     # DEAD (backend/tsconfig.json is the live one)
└── indexers/
    └── torrentday-template.json  # Jackett indexer config template
```

### `configs/database/` is dead

Every file in it is unreferenced — `grep -rn "configs/database"` outside this doc returns nothing. `jest.config.js` is a stale duplicate of `backend/jest.config.js` whose `setupFilesAfterEach` still points at `src/test/setup.ts`, a path that moved to `src/shared/test/setup.ts`; it would fail if anyone ran it. The backend's real configs live in `backend/` and are auto-discovered from cwd `backend/`. Treat this directory as pending deletion, not as documentation of where backend config lives.

## ⚠️ Configs That Must Stay at the Root

`configs/build/` is authoritative **only for tools that take a `--config` flag**. Tools that don't are auto-discovered by searching from the **process cwd** — which is the repo root for root-level npm scripts, but `backend/` for anything behind `cd backend &&`. So:

| File | Where | Why |
|---|---|---|
| `tailwind.config.js` | **repo root** | No `--config` is ever passed. Removing it → `npm run build` fails, exit 1. |
| `postcss.config.js` | **repo root** | `vite.config.ts` doesn't set `css.postcss`, so Vite discovers it from the root. Removing it → build **exits 0** but Tailwind stops running and CSS drops ~134 KB → ~9 KB. Silent, and it ships. |
| `jest.config.js`, `eslint.config.mjs`, `tsconfig.json` | **`backend/`** | `backend/package.json` runs bare `jest`, `eslint src`, `tsc`, all with cwd `backend/`. Nothing under `configs/` is involved. |

Both carry a load-bearing header comment. There are deliberately **no** copies of them under `configs/build/`: the ones that lived there were dead, and `tailwind.config.js` had drifted 52 lines behind the root file (missing every keyframe and animation). Editing that copy would have looked correct and changed nothing.

## Root Re-Exports

`eslint.config.js` and `vitest.config.ts` exist at the root as one-line re-exports of their `configs/build/` counterparts. They're kept because editor integrations and a bare `vitest` auto-discover the root and cannot be given `--config`. They must stay re-exports.

Both were previously full duplicates and had silently drifted: the root ESLint config was missing the `.claude/worktrees/` ignore, and the root Vitest config pointed `setupFiles` at the long-dead `./src/test/setup.ts` and lacked the `**/.claude/**` exclusion — so a bare `vitest` globbed into nested worktree checkouts and ran their backend tests.

## Do Not Propagate Fixes Into Duplicates

This is how the Vite host bug survived: three copies of `host: '0.0.0.0'` existed (root `vite.config.ts`, root `vite.config.dev.ts`, `configs/build/vite.config.dev.ts`), none of them the file `npm run dev` loads. All three were deleted rather than updated.

When you find a duplicate config, resolve it — delete it, or turn it into a re-export. Never copy the change into it. Before editing any config, confirm which file is actually loaded by tracing the npm script; if no script names it, the tool is auto-discovering from the root.

## Key Config Notes

### Vite
- Base path: `/plex/` (used for both dev and production)
- Plugins: React + TS + path aliases
- Bundle chunking via manual `rollupOptions` (large vendor split)

### TypeScript
- Strict mode on
- Project references via `configs/build/tsconfig.json`
- Backend uses `backend/tsconfig.json`, auto-discovered by the bare `tsc` in `backend/package.json`. (`configs/database/tsconfig.backend.json` is dead — see above.)

### Tailwind
- Extended `orange-light` / `orange-hover` Plex theme colors
- Custom z-index scale: `z-card-badge`, `z-card-overlay`, `z-card-indicator`, `z-header`, `z-dropdown`
- Animation keyframes: `fadeInUp`, `slideInRight`, `slide-in-right`, `shimmer`, `rainbow-flow`
- Reusable utility classes are defined in `src/index.css` (`.card-hover-effect`, `.icon-button`, `.badge-plex-orange`, etc.) — prefer those over duplicating className strings

### ESLint
- TypeScript-aware
- React + a11y rules
- Run via `npm run lint` (uses `configs/build/eslint.config.js`)

### Jest (backend)
- Config: `configs/database/jest.config.js`
- Backend tests live in `backend/src/**/__tests__/`
- Requires running local Postgres for DB-touching tests (`docker-compose.local.yml`)
