# Model Output → UI and Project Data

> How chat replies, user-stated facts and scene-generation inputs become UI and stored project data.
> Source: task `12-02-chat-ui-live-fixes` (live-model walkthrough, 2026-12-02). Every rule below fixed a bug a real user hit; demo mode and offline evals could not catch any of them.

---

## 1. Cleaning a model reply

**Signature**: `sanitizeReply(text: string): string` in `src/services/chatIntent.ts`. It is the only cleanup applied before a reply is stored in `chatLog`.

**Contract**: newlines are structure, not whitespace. Markdown tables and lists, paragraphs, the `建议方向：名称|风格|说明` protocol lines and protocol-line hiding (`chatIntent.ts`) all work line by line.

The backend runs the same cleanup (`chat_events.sanitize_reply`, golden-tested against this function) before it parses cards, so a change here must be mirrored there (see § 1a).

```ts
// Wrong: \s matches \n, so "para\n\n| table |" becomes "para | table |"
text.replace(/\s{2,}/g, ' ')
// Correct: only collapse inline whitespace, cap blank lines
text.replace(/[ \t　]{2,}/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n')
```

Symptom when broken: the reply looks fine while streaming, then breaks the moment the stream ends. A paragraph gets swallowed into a table header, protocol lines show up in the bubble, and three suggested directions merge into one with shifted fields (for example `budgetLevel: "安静动手"`).

**Test**: `__tests__/chatIntent.test.ts` uses paragraph + table + three protocol lines → lines preserved and hidden from display; the backend golden (`chat_events_cases.json`, case `directions_three_lines`) checks the 3 parsed directions.

---

## 1a. Adjustment card and direction cards come from the stream event

Since task `12-03-chat-events` the **backend** parses the finished reply and sends `{"sceneflow": {adjust, directions}}` before `[DONE]` (contract: backend `ai-orchestration.md` § Chat events). The frontend does not parse cards from text any more.

- `aiChat('chat', …)` returns `events: ChatEvents | null`; `toChatEvents` only guards the shape (drops an `adjust` without `change`/`plan`, directions without `id`/`name`/`style`).
- `services/chatEvents.replyFromEvents(text, events, data)` builds the stored message: content (`stripAdjustBlock` only when there is a card), the pending `adjustCard` (`orig` snapshot + `scheduleNotes`), and directions. `useAssistantChat` only writes and toasts.
- No event (stream aborted, no structured content) → no card, even if the text contains a 「调整建议」 block. Display still hides protocol lines and unfinished fences (`stripProtocolLines`).
- Cards are persisted on the message (`adjustCard`), so old chat history is never re-parsed.

## 1b. Schedule checks when an adjustment card is applied

`services/adjustApply.applySchedulePlan(data, plan, retry)` is the single schedule computation for both the card preview (`adjustScheduleNotes`, at card creation) and the write (`computeAdjust`), so the card shows what will be written.

- After remove → patch → add, `scheduleCheck.checkScheduleAfterAdjust(prev, next, target)` sorts by start time (stable; items without a readable time keep their relative order at the end) and returns notes for: a new item without a duration (「新增环节「X」时长待定」), a new item without a readable start time while other items have one (「…开始时间待定，暂排在流程末尾」, merged with the duration note when both are missing), a **new** adjacent overlap (times shown as parsed `HH:mm`) (pairs already overlapping before are not repeated), and a total above the explicit duration.
- The target is `scheduleCheck.explicitDurationTarget(requirements.otherNeeds)`, the same extraction full-scheme generation uses (`fitSchemeDuration`). Nothing is compressed or re-timed here; that is scheme generation's job. Notes never block applying.
- Notes go to `AdjustCard.scheduleNotes` and render in the 「尚需确认」 block together with `pending`. After apply they are replaced by the notes from the actual write (`AdjustResult.notes`, via `adjustApply.nextScheduleNotes`); on a retry of undone fields (card already `applied`) the new notes are merged with the earlier ones, because the earlier write is still in the schedule; `undefined` means the schedule was not processed this time, so the previous notes stay.

---

## 2. User-stated facts → requirements / budget

**Pipeline**: `facts.extractExplicitFacts(text): ExplicitFacts` → `factsMerge.mergeFacts(prev, facts): { requirements, budget?, written }`.

Both the entry page (`PlanStart`) and chat sync (`useChatWriteback.syncConditions`) **must** go through `mergeFacts`. Writing `requirements` fields by hand elsewhere is how the entry page used to drop the city, date and duration.

### Extraction contract (`ExplicitFacts`)

| Field | Notes |
|---|---|
| `headcount` | `"30 人"`. Chinese numerals with 十/百 + 人 are converted (三十个人). Single digits are not (三个人一组). 人数上限30人 is not a budget. |
| `budgetLimit` / `budgetKind` | `hard` (以内/上限/不超过/default) or `reference` (大概/左右/约/3000多). Chinese numerals with 万/千 (一万, 一万五). Connector whitelist between 预算 and the amount (控制在, 压到, 就是, …). Ranges take the upper bound. Thousands commas are kept. |
| `region` / `date` / `duration` | Original wording is kept (下周六, not a computed date). |
| `changes: FactField[]` | Fields extracted from a clause that contains an explicit change verb (改成/调整到/控制在/压到/降到/提高到/…). |

Not a budget, so `budgetLimit` stays null: 再多加2000, 再省2000, 每人100元, 预算砍一半, 千万别超预算, and any clause with 还没定/待定.

### Merge matrix (`mergeFacts`)

| Existing value | Incoming | `changes` has field | Result |
|---|---|---|---|
| none / `ai` / `undecided` | any | – | written |
| `confirmed`, same value | same | – | unchanged (`same`) |
| `confirmed`, different | different | no | **blocked** (a number mentioned in passing does not overwrite a confirmed decision) |
| `confirmed`, different | different | **yes** | written (the user's own change instruction) |

- A hard budget sets `budget.limit` **only when the summary write was not blocked**. Otherwise the summary and the limit drift apart.
- If the summary already has the same value but `budget.limit` is missing or different (older data), the limit is written.
- `0` is a valid hard limit. Use `!= null`, never truthiness.

**Why `changes` exists**: adjust cards cannot change `budget.limit`. Without `changes`, a confirmed budget could never be changed from chat. The model would say "OK, cap is 8,000" while the data stayed at 10,000.

**Tests**: `__tests__/facts.test.ts` (phrase table, positive and negative), `__tests__/factsMerge.test.ts` (matrix above).

---

## 3. Scene-generation style

**Signature**: `resolveSceneStyle(data: ProjectData, override?: string): string` in `src/services/sceneGen.ts`.
Order: `override` → `scene.style` (picked in the panel) → `requirements.style` → `requirements.visualTheme` → `DEFAULT_SCENE_STYLE` ('现代温馨').

All three places use it:
- `submitSceneGeneration`, which sends the result as `options.style`. The backend builds the prompt (see backend `ai-orchestration.md` § Image prompts) and returns it; the frontend has no prompt text.
- The `genTask` / `lastReq` snapshot (`useChatActions`). It stores the backend-returned `prompt`.
- The "这张效果图对应旧布置要求" comparison (`sceneGen.sceneReqChange`, rendered by `workbench/scene/SceneResult`).

Wrong: comparing `lastReq.style` (with the default filled in) against raw `scene.style` (empty). This flagged every freshly generated image as stale whenever the user had not picked a style. An empty legacy `lastReq.style` counts as unknown, not changed.

---

## 4. Generated images

The backend stores every generated image (`backend/app/ai/service.py::_store_generated`, WebP under `generated/`). The frontend writes `q.images[0].url` straight to `scene.afterUrl`. Do not download and re-upload it. The client-side blank/placeholder check stays.
