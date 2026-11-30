---
"@trace-kit/core": patch
"@trace-kit/renderers": patch
"@trace-kit/vue": patch
"@trace-kit/react": patch
---

Harden npm packaging, Node16 `exports` resolution, tarball whitelists, and ESM tree-shaking verification gates (Step 12: `package-exports-and-treeshaking-gates`):

- **Nested Node16 `exports` across all 11 entrypoints**: Upgraded `exports` in `@trace-kit/core` (`.`, `./worker`, `./node`), `@trace-kit/renderers` (`.`, `./font`, `./svg`, `./webgl2`, `./controller`, `./fixtures`), `@trace-kit/vue` (`.`), and `@trace-kit/react` (`.`) to nested `{ "import": { "types": "...d.ts", "default": "...js" }, "require": { "types": "...d.cts", "default": "...cjs" } }` conditions, eliminating `FalseESM` under TypeScript `moduleResolution: "node16"` / `"nodenext"` while retaining top-level `main`/`module`/`types` fallbacks.
- **Lean `"files"` tarball whitelists, licenses, and public npm metadata**: Added uniform `"files": ["dist", "LICENSE"]`, per-package MIT `LICENSE` files, standardized `publishConfig.access: "public"` / `repository` / `homepage` / `bugs` / `author` / `keywords`, and `.changeset/config.json` `"access": "public"`. Configured `@trace-kit/renderers` `tsup` `onSuccess` to copy `src/font/LICENSE-Inter.txt` into `dist/font/LICENSE-Inter.txt` so SIL OFL 1.1 attribution ships with zero `src/` leakage.
- **Complete `.d.ts.map` emission, React `"use client"`, and zero bare ESM chunk imports**: Expanded `packages/core/tsconfig.dts.json` and `packages/renderers/tsconfig.svg-dts.json` so all `11/11` entrypoints emit `.d.ts.map`; set `splitting: false` on `@trace-kit/renderers` to eliminate bare relative chunk imports and downstream `esbuild` `[ignored-bare-import]` warnings; added byte-0 `"use client";` banner to `@trace-kit/react` (`dist/index.js` and `dist/index.cjs`) while preserving `/*#__PURE__*/ forwardRef`; completed `50/50` bidirectional `packages/renderers/SIDE-EFFECTS.md` audit.
- **Blocking `publint`, `attw`, consumer smoke, and `esbuild` tree-shaking CI gates**: Added `pnpm run verify:exports` (`publint --strict`, `@arethetypeswrong/core` `node16` profile, tarball hygiene, and isolated ESM/CJS/`tsc`/zero-DOM SSR smoke) and `pnpm run verify:treeshaking` (11 consumer slices, zero warnings, positive liveness, strict DCE isolation, and gzipped byte ceilings) to `.github/workflows/ci.yml` and the `DEP0169`-only deprecation scan.
