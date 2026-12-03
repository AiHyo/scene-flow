# Hook Guidelines

> How hooks are used in this project.

---

## Overview

Custom hooks hold stateful logic extracted from pages and large components. There is no data-fetching library: API calls go through `src/services/api.ts` / `ai.ts` and `src/lib/apiClient.ts`, and hooks own the loading/error state around them.

| Hook | Owns |
|---|---|
| `useProjectPersistence` | Project load, 800 ms debounced save, immediate save for key changes, serial save queue, optimistic-lock conflict handling, leave-page flush |
| `useChatLog` | Append / patch chat messages, welcome message |
| `useChatActions` | Scheme / theme / copies / scene generation triggers, module navigation, task logging |
| `useChatWriteback` | Condition sync, draft apply, adjust-card write-back (wraps `services/adjustApply.computeAdjust`) |
| `useAssistantChat` | AI partner conversation: send / respond / retry, streaming, scroll follow, auto-respond. Cards come from the stream event via `services/chatEvents.replyFromEvents` |
| `useAdjustCardAction` | Adjust card apply / skip / edit |
| `usePanelWidth` | Resizable side panel width |
| `usePlanGeneration` | PlanModule AI flows: directions / theme / full scheme / copies (`doGen*`, `try*`), shared confirm dialog state, supplement dialog + `applySuppAndGen`, pending-confirm restore, `*Signal` effects. Post-generation computation lives in `services/schemeResult.ts` |
| `useRequirementsEditor` | Requirements card and drawer draft, save / cancel, focus first unknown field, budget limit sync |
| `useSceneOptions` | SceneModule layout inputs (density / style / tags / extra) and compare position: local draft, debounced immediate save, flush on unmount |
| `useSceneGeneration` | Scene image submit (via `onGenerate`), polling and result write-back, resume after tab switch / reload, download |
| `useVenueUpload` | Venue upload state machine, upload dialog state, sample venue preview / replace confirm |

---

## Custom Hook Patterns

- **One concern per hook**, returning an object of state and handlers. The page composes hooks; hooks don't call each other's internals.
- **Pure parts go to `services/`.** A hook wraps them with `setState`, persistence and messages. Example: `computeAdjust(data, card)` returns `{ result }` (early exit) or `{ nextData, modules, failed, undoneFields, notes }`; `useChatWriteback.applyAdjust` does the `setData` and `persist`.
- **Values read inside async code or timers are refs** (`dataRef`, `saveTimer`, `dirtyRef`, `adjustInFlightRef`). Pass the ref object across hooks.
- **Hooks that take callbacks from props keep the prop names** (`onChatLogUpdate`, `onAdjust`) so call sites read the same as before extraction.

---

## Naming Conventions

`use` + concern in camelCase, file named after the hook (`useProjectPersistence.ts`). Exported types sit next to the hook (`SaveState`, `ProjectPersistence`).

---

## Common Mistakes

- **Effect order changes when effects move into hooks.** Effects run in declaration order, so calling a hook first moves all its effects ahead of the page's own. This is fine only when the effects are independent; check pairs such as `dataRef` sync before the leave-page flush.
- **Reading state right after `patch` in the same call.** `applySuppAndGen` wrote the supplement-dialog conditions, then called `doGenScheme`. That function still saw the pre-patch render's `data` and memo values, so the summary listed the city it had just written as pending, and the final `patch` wrote the old `budget.limit` back. Pass the just-written values in explicitly (`doGenScheme(…, latestConds)` → `cur = { ...data, ...latestConds }`) and read only through `cur` inside that call.
- **Reading the start-of-task snapshot after an `await`.** Full-scheme generation takes 1–2 minutes and the budget module stays editable. `doGenScheme` used to write back `budget.limit` and compute the summary from `cur` (taken before the request), which reverted a limit the user changed meanwhile (while `requirements.budget` kept the new value) and listed it as pending.
  - After the `await`, read `getLatestData()` from `useProjectPersistence`. Keep `cur` only for what was sent to the model.
  - A ref inside the module is not enough: Radix `TabsContent` unmounts inactive tabs, so switching to 「预算与准备」 freezes that component's ref at unmount time.
  - Repro: delay `/ai/plan/scheme` with `page.route` on the demo stack, edit the limit meanwhile, and check that the limit survives.
- **Partial objects passed to a helper that returns all fields.** `syncColorWords` returns `undefined` for fields it did not receive; assigning its whole result wiped theme, scene and copies when the user restricted the scope. Only take the fields you passed in.
