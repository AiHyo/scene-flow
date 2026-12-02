# Directory Structure

> How frontend code is organized in this project.

---

## Directory Layout

```
src/
├── pages/                  # One file per route; lazy-loaded via src/routes.tsx (Home is the only static page)
├── components/
│   ├── ui/                 # shadcn/ui primitives (generated; don't put business logic here)
│   ├── common/             # App-wide pieces: RouteFallback, AppErrorBoundary, PageMeta
│   ├── shared/             # Reusable business components shared across pages
│   ├── layout/             # SiteNav
│   ├── auth/ plaza/ preview/ scene/   # Components of one page or feature
│   ├── home/               # Landing page sections (ScrollShowcase)
│   ├── cat/                # Floating AI cat
│   └── workbench/          # Workbench page parts: header, modules panel, plan / scene / budget modules
│       └── assistant/      # AI partner chat UI: header, message list / item, cards, composer
├── hooks/                  # Stateful logic extracted from pages and large components (use*.ts)
├── services/               # Pure logic and API calls; no React imports
│   └── __tests__/          # vitest unit tests for services (pnpm test)
├── lib/                    # Small framework-level helpers (apiClient, lazyWithRetry, utils, aiCatRoutes)
├── contexts/               # React contexts (Auth, AiCat)
├── data/                   # Static content (inspiration wall, cases, showcase copy, venue samples)
└── types/                  # Shared TypeScript types (ProjectData, ChatMessage, ...)
```

---

## Module Organization

When a page or component grows past roughly 600 lines, split it by responsibility (task `11-24-frontend-perf-ux`):

| Kind of code | Goes to | Example |
|---|---|---|
| Pure computation (no state, no refs, no React) | `src/services/<name>.ts` + a unit test | `adjustApply.ts` (`computeAdjust`), `chatIntent.ts`, `facts.ts` |
| State + effects + handlers for one concern | `src/hooks/use<Concern>.ts` | `useProjectPersistence`, `useAssistantChat`, `usePanelWidth` |
| JSX blocks | `src/components/<page>/...` | `WorkbenchHeader`, `ModulesPanel`, `assistant/ChatMessageList` |

The page file keeps routing params, hook composition, page-level UI state and layout. Reference splits: `src/pages/Workbench.tsx` (442 lines) and `src/components/workbench/AiAssistant.tsx` (221 lines).

Rules for a split:

- **Move code, don't rewrite it.** Rewire parameters and return values only. Behaviour fixes go in separate commits with their own regression test.
- **Keep refs as refs.** If a hook needs a ref owned elsewhere, pass the ref object, never `.current` (async handlers and timers read the latest value through it).
- **Copy effect dependency arrays exactly**, and keep the relative order of effects that depend on each other (persistence: load → `dataRef` sync → leave-page flush).
- **Sub-component props reuse the original variable names** (`setBigPreview`, `handleAdjust`) so the moved JSX needs no edits.
- **Verify the move mechanically**: every non-blank original line should exist in some new file, except imports, `export` keywords and rewired returns.
- **Regression**: `pnpm lint`, `pnpm test`, `pnpm e2e:routes`, then `pnpm e2e:demo` and `pnpm e2e:conflict` against the isolated Docker stack.

---

## Naming Conventions

- Components and pages: `PascalCase.tsx`, default export.
- Hooks: `useCamelCase.ts`, named export (older hooks `use-debounce.ts`, `use-go-back.ts` keep their kebab-case names).
- Services: `camelCase.ts`, named exports; tests in `services/__tests__/<name>.test.ts`.
- Rules shared by two places live in one module (example: `lib/aiCatRoutes.ts` decides where the floating cat appears; both `FloatingCat` and the nav toggle use it).
