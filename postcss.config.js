// ⚠️ LOAD-BEARING — this file must stay at the repo root.
//
// configs/build/vite.config.ts does not set `css.postcss`, so Vite
// auto-discovers this file from the project root. Deleting it does NOT fail the
// build — it silently stops running Tailwind, and the emitted CSS drops from
// ~134 KB to ~9 KB with an exit code of 0. That failure mode ships.
//
// Exception to the "authoritative configs live under configs/build/" rule in
// configs/CLAUDE.md, for the same reason as tailwind.config.js next to it.
export default {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
};
