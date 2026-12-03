# Quality Guidelines

> Code quality standards for frontend development.

---

## Overview

`pnpm lint` (`.rules/lint.sh`) is the single quality gate, run locally and in CI (`.github/workflows/ci.yml`). It runs five checks and fails if any fails:

| Check | What it does |
|---|---|
| `tsgo -p tsconfig.check.json` | Type check |
| `biome lint` | Lint (config in `biome.json`) |
| `.rules/check.sh` | Project ast-grep rules in `.rules/*.yml`. **Any output counts as failure**, including warnings on stderr |
| `tailwindcss -i src/index.css` | CSS syntax check |
| `.rules/testBuild.sh` | Smoke build into a temp directory |

---

## Tooling Gotchas

Learned while making the repo work from a fresh clone (task `11-24-repo-hygiene`):

- **Shell scripts under `.rules/` must be committed as executable** (`git update-index --chmod=+x`). They were committed as `100644`, so `pnpm lint` failed with `Permission denied` on every fresh clone.
- **ast-grep is a dev dependency** (`@ast-grep/cli`), not a global tool. pnpm 12 blocks its postinstall by default; it is approved via `allowBuilds` in `pnpm-workspace.yaml`. Without that, ast-grep prints a fallback warning on every run, and `check.sh` treats that output as a lint failure.
- **`package.json` pins `packageManager: pnpm@12.x`**, which CI reads through `pnpm/action-setup`. Changing that field requires re-running `pnpm install` so the lockfile's `packageManagerDependencies` section updates; otherwise `pnpm install --frozen-lockfile` fails in CI.
- **Never hard-code machine-specific paths in scripts.** `testBuild.sh` used to write to `/workspace/.dist`, which only existed in the original generation sandbox.
- **Before removing a dependency, check `src/components/ui/*` and config files too**, not only business code. For example, `next-themes` is used only by `components/ui/sonner.tsx`, and `tailwind.config.js` scanned `node_modules/streamdown`.

---

## Forbidden Patterns

- **No AI prompt text in the frontend.** Prompts, mode instructions and the requirement summary are assembled by the backend (`backend/app/ai/`). Call AI only through `aiChat()` in `src/services/ai.ts`, which sends data (project snapshot, user text, options, catalog hints) to `/api/v1/ai/plan/*`. The backend rejects `messages` / `model` fields with 422. Rules: `.trellis/spec/backend/ai-orchestration.md`.
- **Don't classify API errors by message text alone.** `ApiError` carries `status` and the parsed `body` (`code`, `retryAfter`, `currentVersion`); backend messages are user-facing Chinese and may not contain "429".

---

## Required Patterns

Performance conventions from task `12-01-frontend-perf`. Measure with `pnpm build && pnpm size` (first-load JS/CSS) and `pnpm e2e:images` (image bytes per page).

- **New pages are lazy routes.** Add them in `src/routes.tsx` with `lazyWithRetry(() => import('@/pages/X'))`, never a static import. `Home` is the only static page (it is the landing page). `lazyWithRetry` reloads once when a chunk is missing after a deploy; `docker/nginx.conf` must keep returning 404 (not `index.html`) for missing `/assets/*`, or that detection breaks.
- **Don't import heavy SDKs at the top of `main.tsx` / `App.tsx`.** Everything they import lands in every page's first load. Optional integrations load on demand. Example: Sentry is imported dynamically only when `VITE_SENTRY_DSN` is set, and `AppErrorBoundary` reports through `setErrorReporter`.
- **Fonts:** body text uses the system font stack on `body`. The only web font is `@fontsource-variable/noto-sans-sc` (one woff2 set for all weights), used by `.font-display`. Do not add static `@fontsource/*` weight imports: each one adds about 50 kB gzip of `@font-face` CSS to the render-blocking stylesheet.
- **Images:** pages show webp sized for their slot. Add the source to the manifest in `scripts/optimize-images.mjs`, run it, and commit the outputs; build and CI never run it.
  - Venue sample PNGs (`/images/layout-reference/*.png`) are a cross-layer contract: backend `SAMPLE_VENUES` keys, MinIO seeding via the docker-compose mount, `sceneGen.ts` sample detection, `scene.beforeUrl` in saved projects, and the "下载原图" button. Never rename or delete them.
  - Display them through `sampleImg(url, sizes)` from `src/data/venueSamples.ts`, which returns the webp `src`/`srcSet`; `CompareCanvas` already does this. Pass an accurate `sizes`. With `sizes="33vw"` on a 1440px, 2x screen, the browser picks the 1672w file for a 370px card.

---

## Testing Requirements

Three layers, from cheapest to most realistic (task `11-24-frontend-perf-ux`):

| Layer | Command | Runs in CI | Covers |
|---|---|---|---|
| Unit (vitest, jsdom) | `pnpm test` | yes, frontend job after Lint | Pure modules under `src/services/` (`src/services/__tests__/*.test.ts`) |
| Route smoke (Playwright) | `pnpm e2e:routes` against `pnpm preview` | no | Every lazy route renders, stale-chunk reload then error boundary |
| Full flow (Playwright, Docker) | `pnpm e2e:demo`, `pnpm e2e:conflict` against an isolated stack (`docker compose -p sf-e2e`, port 58080) | no | Create project → chat → scheme → scene image → adjust; version conflict |

- **Pure logic gets a unit test when it is extracted or changed.** Intent classification (`facts.classifyUserIntent`), protocol-line stripping and inspiration-ref parsing (`chatIntent.ts`) are tested with real Chinese phrases, positive and negative.
- **Pin current behaviour, then change it in a separate commit.** When splitting a file, tests assert what the code does today; a behaviour fix comes with its own regression case (example: 「能不能帮我出一张效果图」 was classified as a negation because of the 不 in 能不能).
- **Locally, Playwright uses system Chrome** (`E2E_CHANNEL=chrome`); its bundled browsers are not installed.
- **e2e scripts select buttons by visible text.** Changing button copy means updating `e2e/*.mjs` in the same commit (`grep -rn "<old text>" e2e/`).
- **Demo mode cannot catch model-output → UI bugs.** Demo replies have no blank lines and use Arabic digits, and offline evals stop at the backend. After changing reply parsing, rendering or fact sync (`chatIntent`, `facts`, `factsMerge`, `useAssistantChat`, adjust cards), run the full flow against a **live** isolated stack: `docker compose -p sf-e2e --env-file <repo>/.env -f docker-compose.yml -f e2e/compose.e2e.yml up -d --build`, without `compose.demo.yml`. Check the stored project data, not just the page text. See [ai-output-and-facts.md](./ai-output-and-facts.md).

---

## Code Review Checklist

<!-- What reviewers should check -->

(To be filled by the team)
