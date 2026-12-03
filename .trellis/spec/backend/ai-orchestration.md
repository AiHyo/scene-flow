# AI Orchestration Conventions

Established in task `11-24-ai-orchestration`. Rationale: that task's `design.md`.

## Ownership

- **The backend owns every prompt, chat and image alike.** Templates live in `backend/app/ai/prompts/` (`system.md`, `role.md`, `modes/*.md`, `fragments.toml` with `${name}` placeholders, plus `image.toml`, see below). The frontend sends data only: project snapshot, user text, options, and catalog hints as structured fields.
- Request models for AI endpoints use `extra="forbid"`: a client sending `messages`, `system` or `model` gets 422. Never add a field that lets the client inject instructions or pick a model.
- Assembly (`app/ai/assemble.py`) works on the raw snapshot dicts and reproduces JavaScript semantics (`undefined`, truthiness, `Math.round`, number printing). Keep that when editing; `tests/test_assemble_golden.py` compares against 45 captured cases from the original frontend. A deliberate behaviour change goes into `INTENTIONAL_CHANGES` with a reason, never by re-capturing the golden file. A change that touches many cases gets a narrow, documented transform in the test instead (example: `_with_schedule_durations`, which edits only the 流程 line).
- 【方案实况】 must give the model everything it needs to compute against. The schedule line renders each item as `名称#id（14:00，1 小时）`, or `（时长 1 小时）` when there is no start time. Before 12-03 it showed start times only. The model then could not tell where an item ends: it left `scheduleAdd[].duration` empty, or placed a new item on top of its neighbour, and no prompt rule fixed that. When a rule asks the model to reason about a field, check that the field is actually in the snapshot.

## Image prompts (vision, scene generation)

From task `12-02-image-prompts-backend`. Until then the frontend built both prompts and the backend forwarded any `prompt` / `question` to paid models.

- **Contract.**
  - `POST /ai/vision/request {url}`: the question is fixed on the server.
  - `POST /ai/scene/submit {project, options: {style, density, tags, extra}, image_list, resolution, aspect_ratio}` returns `{task_id, task_status, prompt}`.
  - Both request models use `extra="forbid"`, including the nested `options`, so the old fields return 422.
  - `options.style` arrives already resolved: the frontend `resolveSceneStyle` also drives the "requirements changed" banner, so the rule is not duplicated in Python.
- **Wording lives in `app/ai/prompts/image.toml`. Assembly lives in `app/ai/scene_prompt.py`** (`build_scene_prompt`, `vision_question`).
  - `image.toml` is deliberately **not** in `template_files()`, so editing it does not change the chat `PROMPT_VERSION` and does not require a chat live eval.
  - It is locked instead by `tests/test_scene_prompt_golden.py`: 26 cases captured from the original TS at `b4a1534`.
  - Wording changes still need a real image run against CPA (user rule), not just the golden test.
- **Project values are clipped while the prompt is built**, while `options` is length-validated with 422.
  - Limits: 100 characters for headcount, region, budget, visual theme and material name/qty; 300 for `otherNeeds` / `avoid`; at most 30 ready materials.
  - Without clipping, the 256 KB snapshot limit was the only bound, and a client could paste a replacement prompt into `requirements.avoid`.
  - The project fields are not rejected because `otherNeeds` legitimately grows over a chat.
- The scene snapshot leaves out `chatLog` / `ui` / `pendingConfirm`; long chats would otherwise hit 413.

## Chat events (adjustment card, direction cards)

From task `12-03-chat-events`. Until then the frontend parsed the reply text with regexes and the eval had its own cruder parser.

- **Contract.** `POST /ai/plan/chat` stays `text/event-stream` with untouched OpenAI chunks. When the upstream reaches `data: [DONE]`, at most one extra frame is inserted right before it:

  ```
  data: {"sceneflow":{"adjust":{change,affects,keep,pending,manualWarn,plan,sourceText?}|null,"directions":[{id,name,style,highlights,difficulty?,budgetLevel?,note}]}}
  ```

  - `adjust` has the shape of the frontend `Omit<AdjustCard,'status'>`; `sourceText` is the request's `userText` (trimmed, omitted when empty), used for scope checks when the card is applied.
  - Direction `id` is generated on the server (`uuid4().hex[:8]`).
  - Not sent when both are empty, and **never** when the upstream fails or ends without `[DONE]` (no card from a truncated reply). A parser exception is logged and the event skipped; the text stream is unaffected.
  - The wrapper (`stream_with_events`) re-chunks at line boundaries but forwards the upstream bytes unchanged. Only an incomplete trailing line is held; complete lines go out with the chunk that finished them (no added latency). Mock and real providers both go through `open_plan_chat`, so demo mode emits the same event.
  - Above `MAX_BUFFERED` (1 MiB of pending line or accumulated text) it gives up on the event and degrades to plain passthrough, so a broken upstream cannot make it buffer without bound.
  - Its `finally` closes the upstream iterator: Starlette does not `aclose` the body iterator on client disconnect, so without this the upstream HTTP response stayed open until GC.
- **Parser.** `app/ai/chat_events.py` is a 1:1 port of the original TS (`sanitizeReply`, `parseAdjustCard` + `sanitizeAdjustPlan`, `parseSuggestedDirections` + `sanitizeDirection`, incl. the 「方向一：」 natural-list fallback). Locked by `tests/test_chat_events_golden.py`: 39 cases captured from the original TS at `c0e891a`.
  - JavaScript semantics it reproduces: UTF-16 `length` / `slice` / regex counts (work happens on a surrogate-expanded string; a slice may leave a lone surrogate, which the SSE frame escapes as `\udXXX`), ECMAScript `\s` / `trim()` whitespace set, `JSON.parse` rejecting NaN/Infinity and reading numbers as doubles, `Number()` / `String()` / truthiness, JSON.stringify turning non-finite numbers into `null`.
  - Changing a rule: change Python and the expected golden output together and say why in the test; the TS originals were deleted (only `sanitizeDirection` remains in the frontend for `/plan/directions`).
- **Eval.** `evals/assertions.py::_check_adjust_card` checks the card as the user gets it (`sanitize_reply` + `parse_adjust_card`): keys the sanitizer drops count as missing. `ADJUST_BLOCK` there only distinguishes "no block" from "unparseable block".

## Changing prompts (user rule: CI never calls models)

1. Edit the templates, assembly or `backend/evals/cases.json`.
2. Bump `backend/app/ai/prompts/VERSION` (`<yyyy-mm-dd.n> <sha256>`); `test_version_matches_template_content` prints the new hash.
3. Run the live evaluation with the real model from `.env`: `cd backend && uv run python -m evals.run --live` (or `--only <ids>`).
4. Commit `docs/evals/` together with the change.

CI replays `docs/evals/recordings.json`: every case's messages hash must match the current assembly, and the checks must reproduce the recorded results. A stale recording fails with the exact case ids to re-run.

## Structured output

- Each generation mode has a Pydantic model in `app/ai/schemas.py`; field names match what the frontend reads, so no adapter exists.
- Send `strict_json_schema(model)`: structure only (fields, types, enums). Counts and lengths are validated locally; OpenAI strict mode rejects `minItems`/`maxLength`.
- Path: `structured_completion()` in `app/ai/plan.py` — strict schema → validate → one repair retry with the validation errors → `StructuredOutputInvalid` (502, `structured_output_invalid`). The API and the evaluation both call it.
- `LLM_STRUCTURED_OUTPUT=prompt` for providers without JSON-schema support.

## Providers

- `app/ai/providers/`: `LLMProvider` (`stream_chat`, `complete_json`), `VisionProvider`, sync / async image generation. Implementations: OpenAI-compatible, Kling, Mock.
- Providers never see user URLs. The service layer resolves image references through `ai.image_refs` and passes bytes (`ResolvedImage`); async providers that fetch images themselves (Kling) receive only public URLs of validated keys.
- Generated images (sync, async and mock) are all stored through `service._store_generated`. It re-encodes them to WebP (`ai.image_codec`, quality 82, longest side 2048; runs in a thread) and stores the original bytes only if decoding fails. This is safe because a generated image is never sent back to a model: scene generation always references the venue photo. Frontend downloads take the file extension from the response MIME type (`imageExt`), never a hard-coded `.jpg`.
- Provider selection: `AI_PROVIDER=auto` uses real models when `LLM_API_KEY` is set and demo mode otherwise; an explicit `openai` without a key is a 503, never a silent fallback.

## Demo mode

- Demo output must be honest: replies carry the demo tag, the UI shows 「演示模式」, and image generation works only for sample venues (user photos are refused, never replaced by a sample image).
- Scripted chat replies (`mock_chat.py`) must use the same protocol lines as real replies (建议方向 / 建议主题 / ```调整建议```). `tests/test_ai_providers.py` parses them with the frontend's patterns.
- Mock structured fixtures live in `providers/mock_fixtures/` and must pass the same Pydantic validation (tested).

## Tests stay hermetic

- `conftest.py` sets `SCENEFLOW_IGNORE_DOTENV=1` and clears key variables before importing the app, so tests never read a developer's `.env` or real keys.
- Real-model checks are manual and happen when the change is made (live eval, or the Docker stack with `.env`), not in CI.
