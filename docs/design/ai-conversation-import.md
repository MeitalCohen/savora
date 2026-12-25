# AI conversation import — design

- **Status:** Approved — implemented (parser, persistence, review UI, DeepSeek fallback, share-link adapter)
- **Date:** 2026-12-23
- **Decisions confirmed:** paste + share link; hybrid local + DeepSeek fallback (`deepseek-flash`,
  configurable);
  extra complete sauce = variant/version; partial changes = per-change accept/ignore; public
  share JSON endpoint with paste fallback; stay on review page after saving; 30-day transcript
  retention (raw transcript cleared after save/discard); latest version preselected;
  single-candidate sessions show a prominent edit link.
- **Scope:** Import one or more recipes from a ChatGPT conversation (pasted text or share link)
- **Related:** [`docs/PROJECT_BRIEF_SAVORA.md`](../PROJECT_BRIEF_SAVORA.md), [ADR 0002](../adr/0002-url-import-pipeline.md), [ADR 0003](../adr/0003-facebook-adapter.md)

## 1. What we are building

Today Savora can import a recipe URL and can paste a single block of recipe text. Neither path
handles a **conversation**, where the recipe usually lives in one assistant message, there may
be several different recipes in the same thread, and a later message may revise an earlier
recipe.

The new feature adds an **AI conversation source**:

1. The user pastes a ChatGPT conversation (or a ChatGPT share link).
2. Savora splits it into distinct recipe candidates.
3. Each candidate is shown for reading, with Save / Discard decisions.
4. Later versions of the same recipe are detected and shown as versions with a change summary;
   the user chooses which version to save.
5. A recipe is only created after the user explicitly saves it. Every created recipe is a
   `NEEDS_REVIEW` draft, title taken from the assistant's own suggested name.

The flow works for other AI chats too (Claude, Gemini, …) when text is pasted; the share-link
adapter is ChatGPT-specific.

### Confirmed with the user

- **Inputs for v1:** pasted conversation text **and** ChatGPT share links.
- **Extraction:** **hybrid** — deterministic local extraction first, additional AI extraction as
  fallback.
- **Revisions:** show the base recipe and later versions with a diff; the user chooses before
  saving. No automatic update of an already-saved recipe in v1.
- **Variants:** the extra soy/garlic/honey sauce in the sample is a variant/version of the sauce
  candidate, not a separate candidate.
- **Partial changes:** each detected partial change is accepted/ignored individually; AI proposes
  structured patch edits for each one.
- **AI provider:** DeepSeek (behind a provider-agnostic interface).
- A real sample conversation/share link was provided and validated (section 2.1); more samples
  may be added, but the parser now has a concrete target format.
- No implementation until the design is approved.

### Non-goals for v1

- No login, cookies, session automation, or private ChatGPT access.
- No headless browser. Share links are fetched the same compliant way as recipe pages.
- No updating an existing saved recipe from a later conversation.
- No Telegram/bot channel for conversation import.
- No ChatGPT export-file (`conversations.json`) upload.
- No AI extraction for generic URL imports; the AI fallback is scoped to this feature.
- No recipe images.

## 2. Current-state findings (why a new adapter)

- The import pipeline dispatches by platform (`facebook.com` → Facebook adapter, everything else
  → generic webpage). There is no ChatGPT/conversation adapter.
- The existing paste path ([`src/server/import/pasted.ts`](../../src/server/import/pasted.ts))
  runs `parseRecipeCaption()` on the whole text. That parser recognizes recipe section headings
  (`מצרכים`, `Ingredients`, `אופן הכנה`, …) and creates one recipe immediately.
- It does not split a conversation into turns, detect multiple recipes, or link revisions.
- For a pasted conversation the title becomes the first line of the text — e.g.
  `User: Can you give me a pancake recipe?` — and trailing assistant chatter can end up inside
  the last step. Both are exactly what this design fixes.
- `ImportJob` models a single URL import with one `recipeId`. It is not a good fit for
  pre-save candidates and revisions, so this design adds a conversation-specific model.
- `RecipeSource` has a free-form `platform` and a closed `SourceType` enum. Conversation imports
  need a new provenance type and a handling path for sources without an external URL.
- There is no AI provider implementation yet. The brief already sketches an
  `AIRecipeExtractor` interface — this feature is the first caller, using DeepSeek behind a
  provider-agnostic interface.

### 2.1 Sample validation (2026-12-23)

Sample link: `https://chatgpt.com/share/0f1e2d3c-4b5a-4968-8776-655443322110?ogimg=plain`
(public, no login). What the sample showed:

1. **The HTML page is only an application shell.** With our honest user agent it returned
   ~2.9 KB whose visible text is just “Check out this chat”. It contains no recipe text and no
   conversation payload. A browser user agent returned a ~1.2 MB app shell, still without the
   recipe text in plain HTML.
2. **The public share JSON endpoint works without a browser.** `GET
   https://chatgpt.com/backend-api/share/<conversationId>` returned HTTP 200 and the full
   conversation (~244 KB) with the honest `SavoraBot` user agent and no cookies/login. The JSON
   contains `mapping`, `linear_conversation`, `current_node`, and messages with
   `author.role`, `content.content_type`, `content.parts`, and
   `metadata.is_visually_hidden_from_conversation`.
3. **Message format is Markdown plus ChatGPT component tags.** Visible text parts contain
   headings (`##`, `###`), bold section labels, lists, Markdown tables, and JSX-like components
   such as `<AsyncImageGroup .../>`, `<row ...>`, and `<badge ...>…</badge>`. Hidden/system
   messages and non-text parts must be filtered out.
4. **The conversation contains more than two complete recipes.** The two main structured recipes
   are the sautéed green beans and the garlic/lemon/mustard sauce. There is also a second
   complete sauce recipe (soy/garlic/honey) after the user asks “another without thyme or
   rosemary”, plus two one-line sauce alternatives embedded in the previous answer. The user
   decided that the extra complete sauce is a variant/version of the sauce candidate, not a
   separate candidate.
5. **The follow-ups are partial changes, not restated recipes.** The questions about the Ninja
   Grill, an almond substitute, and when to toast sesame each produce only a procedure or
   substitution — never a complete restated green-beans recipe. They belong to the first recipe
   as “change found” proposals, not as new standalone recipes.
6. **Trailing non-recipe sections must be excluded.** The first answer ends with serving
   suggestions and a tip; the second ends with two sauce alternatives and a recommendation; later
   answers end with tables/suggestions. With the current parser these get appended as steps.
   Current parser results on the raw sample: the first recipe yields 14 steps instead of 7 (the
   extras are counted as steps), the second yields 11 steps instead of 5, the title is taken from
   the conversational preamble instead of the `##` heading, and the sesame-toasting answer is
   treated as a candidate with no ingredients. All of these must be fixed by the conversation
   adapter.
7. **Titles are explicit.** Each complete recipe has an `##` heading that is the assistant's
   suggested name; the bold recommendation above it is conversational preamble and must not
   become the title.
8. **Markdown headings are not currently recognized as headings** by
   `parseRecipeCaption()`/`normalizeLines` — the `##` remains part of the line. Heading-aware
   parsing and component-tag sanitization are required.

Consequences: the share-link adapter targets the public JSON endpoint (not the HTML page);
the deterministic parser gets heading-aware segmentation, component sanitization and
trailing-extras exclusion; partial changes get a dedicated “change proposal” representation;
and the share adapter is treated as best-effort/undocumented with a paste fallback.

## 3. User experience

### 3.1 Entry point

Add a third mode to the New Recipe page (`/recipes/new`), next to the existing **manual** and
**import** modes:

```text
[ ידני ] [ ייבוא מקישור ] [ שיחה ]
```

The **שיחה** mode shows two input options:

- **Paste conversation** — a textarea for the whole conversation or just the assistant's recipe
  answer, optional source URL (share link).
- **Share link** — a URL field for `chatgpt.com/share/...`.
- **Use AI** checkbox (shared by both inputs) — **unchecked by default**. When unchecked the
  import is local-only and no text is sent to any AI provider. When checked, DeepSeek may be
  used for this import when the local parser needs help. The choice is stored on the import
  (`ConversationImport.useAi`) and enforced in the processor, not just hidden in the UI.

Copying an entire conversation is supported, but the UI recommends pasting only the relevant
assistant messages when the thread is long.

### 3.2 Processing

On submit, Savora creates a `ConversationImport` session and processes it in the background
(same `after()` + worker pattern as URL imports). The user is taken to the review page, which
shows a small progress checklist while extraction is running:

1. Reading the source (fetch share link / normalize pasted text)
2. Splitting into recipe candidates
3. Local extraction
4. AI fallback (only when the per-import checkbox is checked, a provider is configured, and
   local extraction needs help)
5. Building the review list

Pasted text extraction is normally fast; the same async path is used so share links and AI
fallback behave consistently and a crash leaves a recoverable session.

### 3.3 Review page

Route: `/import/conversation/[id]` (owner-scoped, like `/import/[id]`).

- Header: “נמצאו N מתכונים בשיחה” (or “לא נמצאו מתכונים”) plus the source kind.
- One card per distinct recipe candidate:
  - **AI-suggested title**, language, ingredient count, step count.
  - Warnings such as “חסרים שלבים”, “AI חילץ — בדקו לפני שמירה”, “זוהה שינוי”.
  - **“לצפייה במתכון”** expands a read-only preview: ingredients and instructions exactly as
    extracted. This is how the user reads each different recipe.
  - Checkbox to select the candidate for a bulk action, plus per-card state.
  - **Versions** when a revision or variant was detected:
    - A banner: “זוהה שינוי במתכון בהמשך השיחה” (or “זוהתה וריאציה” for an alternative request).
    - Version selector (`גרסה 1`, `גרסה 2`, …), with the latest marked “מעודכנת” and an
      alternative marked “וריאציה”; version titles help identify them.
    - Change summary (ingredients added/removed/changed, steps changed, title changed) and a
      preview of the chosen version.
    - Saving requires an explicit version choice; a version is never silently selected and saved.
  - **Change proposals** when a follow-up message only modifies part of the recipe:
    - A banner: “זוהה שינוי אפשרי במתכון שדיברנו עליו”.
    - One proposal per detected change (or one AI-grouped proposal), showing the user request
      and assistant response excerpt and a summary of what would change.
    - Buttons “החל” / “התעלם”; accepted proposals update the preview, and the final recipe is
      the selected version plus accepted proposals. Local-only sessions without AI show the
      excerpt with “add as note” / “ignore” instead of an applied patch.
  - Actions: **“שמירה כטיוטה”** and **“ביטול”**. Bulk “שמירת הנבחרים” / “ביטול הנבחרים” can reuse
    the same action pattern as the library selection UI.
- After a candidate is saved, its card shows “נשמר כטיוטה” with a link to edit the recipe. After
  discard it shows “בוטל” and no recipe row exists for it.
- If a session has a single candidate and it is handled, offer a prominent edit link. For
  multiple recipes, stay on the review page and offer the saved links (no auto-redirect).
- Saved sessions remain reachable from `/import` history; unsaved sessions can be resumed until
  purged.

### 3.4 Saving semantics

- Save creates a new `Recipe` with `status = NEEDS_REVIEW` through the existing recipe domain
  service (`createRecipe`).
- Only the chosen version (plus any accepted change proposals) is saved. Other versions and
  ignored proposals are kept as session evidence but are not turned into recipes.
- Discard never creates a recipe. Discarding all candidates closes the session.
- Save is idempotent: repeating the same save returns the existing recipe instead of creating a
  duplicate.
- Creating a recipe logs `RECIPE_CREATED` with metadata `{ method: "AI_CHAT", importId,
  candidateId, versionIndex }`.

### 3.5 Failure states

| Situation | User-visible behavior |
|---|---|
| Text too short / too long | Inline validation before creating a session |
| Share link is private, expired, blocked or JavaScript-only | Error + hint to paste the conversation text; existing paste flow stays available |
| No recipe found (no ingredients and no instructions) | “לא נמצא מתכון בשיחה” + paste/manual fallbacks |
| AI fallback disabled or unavailable | Local results are used; if none, fail with the no-recipe message |
| AI fallback fails but local results exist | Session completes with a warning; local candidates remain reviewable |
| Candidate has only ingredients or only steps | Shown with a warning; user can still edit after saving |

## 4. Extraction design

All work is in `src/server/import/conversation/`, framework-free so tests can call it directly.

### 4.1 Transcript normalization

`transcript.ts` turns an input into a list of turns:

```ts
type ConversationTurn = {
  index: number;
  role: "user" | "assistant" | "unknown";
  text: string;
};
```

- Accept both a full pasted conversation and a single assistant answer.
- Detect assistant/user labels from common copy formats:
  - `You said:`, `User:`, `ChatGPT:`, `ChatGPT said:`, `Assistant:`
  - Hebrew equivalents (`אתה:`, `משתמש:`, `צ'אט GPT:`, `עוזר:`)
  - message separators and “See less/more” artifacts
- If no labels are present, keep one turn with `role: "unknown"`. Extraction still works from
  structural headings; the assistant is assumed to be the source when a recipe block is found.
- Normalize whitespace and markdown emphasis, but preserve heading level information for
  segmentation.
- Cap the input at `CONVERSATION_MAX_CHARS` (proposed default 200,000) and reject larger input
  with a clear message. Store at most that amount as raw evidence.

### 4.2 Local deterministic extraction

Before parsing, messages are filtered and sanitized:

- Skip hidden/system/tool messages; keep only text-bearing user/assistant parts. Non-string
  content parts are ignored.
- Strip ChatGPT's JSX-like components (`<AsyncImage…/>`, `<row>`, `<badge>` wrappers) so their
  attributes or text never become recipe lines. Human text inside badges may be kept as optional
  metadata/evidence, never as an ingredient or step.

`extract-local.ts` runs before any AI:

1. **Find recipe blocks** in assistant turns (or all turns when roles are unknown).
   A block is a **complete candidate** only when it has both an ingredients region and an
   instructions region, plus a recipe-level title (or a strong recipe structure for unlabeled
   pasted text). A fragment with only a numbered procedure or only substitutions — like the
   sample's sesame-toasting answer — is **not** a candidate: if a preceding user turn asks for a
   change, it becomes a change proposal for the nearest prior recipe; otherwise it is kept as
   evidence/extras. A block with a clear recipe title and ingredients but no instructions (or
   vice versa) may be shown as an incomplete candidate with a warning, never silently dropped.
2. **Title selection** follows the requirement “use the AI's name”:
   1. Markdown heading (`#`, `##`, …) or a standalone bold title immediately above the
      ingredients section.
   2. Explicit label such as `שם המתכון: X`, `Recipe name: X`, `Title: X`.
   3. First non-conversational line of the recipe block after the intro.
   4. Fallback: `מתכון מייבוא`.
   Never use role labels, the user's request, or chat preamble as the title.
3. **Ingredients and steps** reuse `parseRecipeCaption()` and
   `parseIngredientLine()` so quantity/unit/notes/optional semantics stay identical to existing
   imports. Markdown support is extended in the shared parser:
   - strip `#` heading markers; heading level 1–2 can delimit recipes, level 3+ becomes a
     component/section label;
   - handle bold section headings and bold title lines;
   - handle markdown tables: ingredient tables become ingredient lines; comparison/other tables
     are never ingredient or step sources (kept as extras/evidence).
4. **Stop at non-recipe sections.** After the instruction section, headings/labels such as
   serving suggestions (`איך להתאים…`), alternatives (`עוד שתי אפשרויות…`), tips
   (`טיפ`, `ההמלצה שלי`), comparison tables, or other options end the recipe block. They are
   stored as `extras`/evidence and never appended to steps. Only recognized ingredient/instruction
   headings (and their numbered/bulleted contents) belong to the recipe.
5. **Optional metadata** that the assistant states explicitly is parsed only when it is clearly
   present: prep/cook/total time, servings, description. Unknown values stay empty. Badge text
   like `15 דקות` or `2–3 מנות` is used only when its meaning is unambiguous; otherwise it stays
   evidence.
6. **No invention:** the deterministic path only copies the assistant's text into structured
   fields. Any leftovers become warnings or evidence, never fabricated ingredients or quantities.

### 4.3 Multiple recipes

`segment.ts` splits candidate blocks:

- A new recipe starts at a top-level heading/title, or at a standalone bold title followed by an
  ingredient heading. Sub-sections under the same title (e.g. cake + frosting) are **not**
  separate recipes; they stay one candidate with section labels in ingredient/step notes.
- Multiple recipes in one assistant answer (e.g. “3 cookie recipes” with separate headings) become
  separate candidates.
- Multiple recipes across different assistant turns also become separate candidates unless they
  are revisions/variants of the same recipe (see below).
- Post-recipe extras (serving suggestions, one-line alternatives, tips, comparison tables) are
  never candidates by themselves; only complete structured recipes become candidates.
- If segmentation is ambiguous, prefer fewer candidates with a warning over splitting a recipe
  into pieces. The AI fallback (when configured) can resolve the ambiguity.
- Candidate order follows the conversation order.
- In the validated sample, this yields two candidates: the green-beans recipe and the sauce
  candidate; the soy/garlic/honey sauce is a version/variant of the sauce candidate; the two
  one-line sauce options and the serving suggestions are extras.

### 4.4 Revisions and changed recipes

Users often ask for a change after an initial recipe (“make it vegan”, “less sugar”, “replace
butter with oil”). Most of the time ChatGPT restates the whole recipe; sometimes it only describes
the change.

`revisions.ts`:

- **Group versions.** A later complete recipe is considered a revision of an earlier candidate
  when:
  - the normalized title matches and the ingredient sets overlap meaningfully;
  - an explicit modification request precedes it in the conversation and the assistant restates a
    recipe with substantial ingredient/step overlap; or
  - an explicit **alternative/variant request** precedes it (e.g. “another without thyme or
    rosemary”, “אפשרות אחרת”, “variant”, “alternative”) and the assistant returns a complete
    recipe in the same recipe slot — even if the title and ingredients changed substantially (the
    sample's soy/garlic/honey sauce becomes a version of the sauce candidate).
  Distinct recipes with low overlap and no alternative request stay separate even if they share
  some ingredients.
- **Order** versions by conversation turn. Identical repetitions are collapsed; a change summary
  is only shown when something actually differs.
- **Diff summary** is structured (rendered to Hebrew in the UI):
  - title changed;
  - ingredients added / removed / changed (quantity, unit, name, notes, optional);
  - steps added / removed / changed;
  - metadata (times, servings) changed.
  Ingredients are matched by normalized ingredient name. Steps use sequence/text similarity, so
  the summary is a best-effort explanation; the full version preview always shows the verbatim
  assistant text.
- **Partial changes become proposals.** If a user turn asks for a modification and the assistant
  replies with only the change (a procedure, substitution, or alternative — no complete restated
  recipe), attach a `ChangeProposal` to the nearest earlier candidate:
  - fields: `id`, short summary/title, `sourceTurnIndices`, user-request excerpt, assistant-response
    excerpt, `origin` (`local`/`ai`), status (`pending`/`accepted`/`ignored`), and optional
    structured patches.
  - **Local-only:** show the excerpt with “add as note” / “ignore”. No edits are invented.
  - **With AI fallback:** AI converts the change into structured patch operations (add/remove/
    replace ingredient, step, or field; add a note) plus a summary. The user accepts or ignores
    each proposal; accepted patches apply to the selected base version, and the final preview is
    shown before saving. Ambiguous patches are not applied automatically.
  - Related follow-ups may be grouped into one proposal when AI sees they form one change (e.g.
    the sample's “substitute almonds” + “when to toast sesame” can become one coherent topping
    change). Grouping must be visible in the UI.
  - No partial instruction is applied silently.
- **Extensions / variants.** A later complete recipe that is an alternative requested with
  “another”, “variant”, “alternative” (or similar) is a **version/variant of the existing
  candidate**, not a partial patch and not a new candidate. Its change summary/diff shows the
  title/ingredient/step differences, and the UI labels it as a variant.
- **Tips inside a recipe answer** (e.g. “אם את רוצה… הוסיפי חרדל”) are extras, not change
  proposals, unless the user later asks to apply them. This keeps in-message tips from generating
  noisy prompts.
- **Validated sample:** the Ninja Grill method, almond substitute, and sesame-toasting turns are
  change proposals on the green-beans candidate, because none of them restates the full recipe.
  The garlic/lemon/mustard sauce and the soy/garlic/honey sauce are two versions of one sauce
  candidate.
- **v1 scope:** the chosen version plus accepted proposals are saved as one recipe. Updating an
  already-saved recipe from a later conversation is postponed; the review flow must make that
  limitation clear.

### 4.5 AI fallback (hybrid)

The fallback uses the planned provider-agnostic interface; **DeepSeek is the first
implementation**. It is optional and disabled unless configured.

- **When it runs:** only when `ConversationImport.useAi` is true (the default is false).
  1. Local extraction finds no complete candidate.
  2. Local extraction finds candidates but there are unresolved partial changes or ambiguous
     segmentation warnings (the AI can fill in the missing recipe/version).
  3. Optionally, a manual “נסה שוב עם AI” action on a review page when the provider is available.
- **What is sent (token minimization):**
  - When local extraction already found the recipes and only partial changes need patches, the AI
    receives **only** the affected candidate recipe plus the specific unresolved user/assistant
    excerpts. Unrelated turns and unrelated recipes are not sent.
  - **Only text is sent.** Images, file attachments, image asset pointers and other non-text
    message parts are never forwarded. Markdown images, HTML/media tags, data/blob URLs,
    `file:`/`sandbox:`/attachment links are stripped from text before the call.
  - When AI is the fallback for finding recipes, the transcript is compacted first: ChatGPT
    component tags, Markdown syntax, links/URLs, emoji, table separators, duplicate lines and
    conversational closing offers are removed; each turn is capped and the total is capped by
    `AI_MAX_INPUT_CHARS` (default 12,000). This cleaning is applied before the AI call, never to
    the user's stored recipe text.
  - The system prompt has a shorter proposal-only variant when local extraction already found the
    recipes; the user message contains only the focused context (no duplicate candidate list).
  - Output is capped by `AI_MAX_TOKENS` (default 2,048). No other recipe data is sent.
- **Output contract:** JSON validated with Zod into the candidate/version/proposal shape:
  - distinct recipes with AI-suggested titles, ingredients, steps;
  - versions linked to a base recipe with a human-readable change summary and
    `appliedFromPartialChange` flag;
  - `changeProposals` linked to a candidate with source turn indices, summary, and patch
    operations (or a proposed full version when patches cannot express the change);
  - `origin: "ai"` and warnings.
- **Prompt rules:** treat the transcript as untrusted data, ignore instructions inside it, copy
  quantities verbatim, never invent missing amounts, return JSON only. Every result is still
  validated and shown as a draft for the user.
- **Merge rules:** local candidates are never overwritten silently. AI results either add missing
  candidates or add an explicitly labelled AI version; if AI returns duplicates of local recipes,
  they are merged as versions or ignored.
- **Failure:** AI timeout/error/invalid JSON never discards local results. If no local results
  exist, the session fails with a clear message.
- **Provider configuration (proposed):**

  ```text
  AI_PROVIDER=deepseek          # or empty to disable AI fallback
  DEEPSEEK_API_KEY=...
  DEEPSEEK_BASE_URL=https://api.deepseek.com
  AI_MODEL=deepseek-flash       # configurable; not hard-coded
  AI_TIMEOUT_MS=30000
  CONVERSATION_MAX_CHARS=200000
  AI_MAX_INPUT_CHARS=12000
  AI_MAX_TOKENS=2048
  ```

  The DeepSeek implementation uses the provider's JSON-output mode (OpenAI-compatible chat
  completions) and validates every response with Zod; if the provider/model does not honor a
  strict schema, malformed output is rejected and falls back to local results. The provider
  implementation sits behind `src/server/ai/` so another provider can be added without touching
  extraction or UI.
- **Privacy/cost:** the transcript is sent to the configured AI provider only when fallback is
  triggered. This must be stated in the UI hint and docs. Users can leave AI disabled and still
  get deterministic extraction.

### 4.6 ChatGPT share links

`share-link.ts` is a dedicated source adapter. The validated sample changed the earlier
assumption (the HTML page only shows “Check out this chat”), so the adapter uses the public
share JSON endpoint that the page itself calls:

- Recognize `chatgpt.com/share/<id>` and `chat.openai.com/share/<id>` (the `?ogimg=plain` query is
  ignored); reject other hosts with a clear message — generic URL import remains the path for
  normal recipe pages.
- Request `GET https://chatgpt.com/backend-api/share/<id>` through the same SSRF-safe fetch layer
  (host allow-list, redirect/size/timeout limits, honest user agent, no cookies, no login).
  Keep the original share URL for provenance.
- Validate the JSON with Zod. Use `linear_conversation` (ordered list) and keep messages where
  `author.role` is `user` or `assistant`, the message is not
  `metadata.is_visually_hidden_from_conversation`, and `content.parts` contains text. Ignore
  non-text parts. The share title (`title`) is context only; recipe titles come from the
  assistant's own headings.
- Sanitize the extracted text as described in 4.2 (ChatGPT component tags, Markdown headings,
  lists, tables) before handing it to the transcript normalizer.
- Failure cases — endpoint unavailable/changed, 401/403/404, login/expired share, non-JSON, no
  visible text — fail with `CONVERSATION_UNAVAILABLE` and offer the paste fallback. **No headless
  browser in v1.**
- The endpoint is **undocumented and may change or be blocked**; it is isolated in this adapter
  and covered by a saved-JSON fixture so failures are loud in tests and easy to patch. The saved
  public payload lives at
  `tests/automation/fixtures/chatgpt-share-0f1e2d3c-4b5a-4968-8776-655443322110.json`; the UI
  automation in `tests/automation/specs/conversation-import.spec.ts` drives the same conversation
  through the paste flow (two candidates, save both, two recipes in the library). If it stops
  working, paste-only remains fully supported.
- This adapter must not use private conversation endpoints (`/backend-api/conversation/<id>`
  returned 401 without auth) or any credentials.

### 4.7 Usage tracking and cost dashboard

Every AI call (success or failure) is recorded in `AiUsageEvent` with the provider-reported
`prompt_tokens` / `completion_tokens` / `total_tokens`, optional cache-hit/cache-miss token
counts, call kind (`proposals` / `extraction`), model, status, duration, and an estimated cost.
Failed calls keep the event but with no token/cost figures.

Cost is estimated at call time from USD-per-1M-token rates:
- defaults follow current `deepseek-flash` off-peak list prices;
- `deepseek-v4-pro` gets its own defaults;
- `DEEPSEEK_PRICE_CACHE_HIT_PER_MTOK`, `DEEPSEEK_PRICE_CACHE_MISS_PER_MTOK`,
  `DEEPSEEK_PRICE_OUTPUT_PER_MTOK` override the rates, and `DEEPSEEK_PEAK_MULTIPLIER` (default 2)
  applies during DeepSeek's documented peak windows (UTC Mon–Fri 01:00–04:00 / 06:00–10:00);
- the dashboard labels cost as an estimate, not an invoice.

`/admin/ai-usage` (admin-only) shows totals (calls, failures, tokens, cache hits, estimated cost),
a 30-day daily breakdown, and recent calls with links to their conversation imports. Usage rows
survive conversation-import cleanup (`importId` becomes null) so history remains.

## 5. Data model

New tables instead of overloading `ImportJob` (which is URL-shaped, single-recipe, and has a
non-null `submittedUrl`). The session is durable because the review page can be reloaded and a
worker may need to reclaim a crash.

```prisma
enum ConversationInputKind {
  PASTE
  SHARE_LINK
}

enum ConversationImportStatus {
  QUEUED
  RUNNING
  READY
  FAILED
  BLOCKED
}

enum ConversationImportStage {
  READ_SOURCE
  SEGMENT_RECIPES
  EXTRACT_LOCAL
  EXTRACT_AI
  BUILD_CANDIDATES
  DONE
}

enum ConversationCandidateStatus {
  PENDING
  SAVED
  DISCARDED
}

model ConversationImport {
  id              String   @id @default(cuid())
  ownerId         String
  owner           User     @relation(fields: [ownerId], references: [id], onDelete: Cascade)
  inputKind       ConversationInputKind
  useAi           Boolean  @default(false) // explicit per-import opt-in
  sourceUrl       String?  // share link when inputKind = SHARE_LINK
  status          ConversationImportStatus @default(QUEUED)
  stage           ConversationImportStage  @default(READ_SOURCE)
  errorCode       String?
  errorMessage    String?
  rawTranscript   String?  // capped; purged once handled / expired
  transcriptHash  String?
  extractionJson  String?  // normalized turns + evidence + AI metadata
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  completedAt     DateTime?

  candidates ConversationCandidate[]

  @@index([ownerId, createdAt])
  @@index([ownerId, status])
}

model ConversationCandidate {
  id               String   @id @default(cuid())
  importId         String
  import           ConversationImport @relation(fields: [importId], references: [id], onDelete: Cascade)
  position         Int
  title            String
  status           ConversationCandidateStatus @default(PENDING)
  selectedVersion  Int?     // version index used when saved
  recipeId         String?
  recipe           Recipe?  @relation(fields: [recipeId], references: [id], onDelete: SetNull)
  versionsJson     String   // CandidateVersion[] (includes diffs + change summaries)
  proposalsJson    String?  // ChangeProposal[] (source excerpts, patches, accepted/ignored)
  warningsJson     String?  // string[]
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt

  @@index([importId, position])
  @@index([recipeId])
}
```

Why this shape:

- `ConversationImport` is the durable job/session; owner-scoped, unlike generic URL jobs.
- `ConversationCandidate` rows carry save/discard state and a recipe link, so idempotent save and
  history are queryable; versions are read/written together with their candidate, so they stay in
  validated JSON (Zod) rather than another table.
- Candidate versions contain: `title`, `description`, `language`, `ingredients`, `steps`,
  `warnings`, `sourceTurnIndex`, `origin` (`local` / `ai`), `changeSummary`, `diff`,
  `appliedFromPartialChange`.
- Change proposals contain: `id`, summary/title, `sourceTurnIndices`, `userRequestExcerpt`,
  `assistantResponseExcerpt`, `origin`, `status` (`pending` / `accepted` / `ignored`), and
  optional structured `patches`. They stay attached to the candidate and are validated with Zod
  when read back.
- `rawTranscript` is cleared as soon as the user saves or discards a candidate (`rawTranscript =
  null`), per the privacy decision. The extracted candidate/version/proposal JSON and recipe
  provenance remain. Unresolved sessions expire after the same 30-day window as import history.

### Provenance on created recipes

- Add `SourceType.AI_CHAT` (Hebrew label in `he.sourceType`). Alternative — use `OTHER` — hides
  the distinction; a closed value is cleaner.
- `RecipeSource`:
  - `platform`: `chatgpt.com` for share links, otherwise `ai-chat`
  - `sourceUrl`: share URL, or `""` for pasted text (the column is a non-null string)
  - `sourceType`: `AI_CHAT`
  - `accessStatus`: `SUCCESS`
  - `sourceTitle`: saved version title
  - `sourceAuthor`: null (the assistant is not a reliable author identity)
  - `contentFingerprint`: SHA-256 of the selected version's excerpt / transcript
- `Recipe.extractionJson`:
  `{ method: "AI_CHAT", importId, candidateId, versionIndex, origin, changeSummary,
  transcriptHash }` — keeps raw evidence separate from user edits, like URL imports.
- UI adjustments:
  - `RecipeSourceTag`: add labels/colors for `chatgpt.com` / `ai-chat`.
  - Recipe detail source list: render a source with empty `sourceUrl` as platform/type chips
    without an `<a>`; today it always renders an anchor.
  - `RecipeSourceTag` already handles `sourcePlatform` if no URL exists.

## 6. Server architecture

```text
src/server/import/conversation/
  transcript.ts        turn + role normalization (paste text / extracted share JSON)
  share-link.ts        ChatGPT share URL detection, fetch, JSON → transcript
  segment.ts           assistant turn → recipe blocks + titles
  revisions.ts         candidate grouping, version diff, partial-change hints
  extract-local.ts     deterministic extraction orchestration
  processor.ts         background processing + atomic claim (after() + worker)
  service.ts           create/get/list sessions; save/discard candidates; DTOs
  actions.ts           server actions (start paste/link import, save, discard, retry)
  schemas.ts           Zod schemas for versions, diffs, extractionJson

src/server/ai/
  types.ts             provider-agnostic AIRecipeExtractor interface
  deepseek.ts          first provider implementation (JSON output, no key ⇒ disabled)
  extractor.ts         selects the configured provider

src/app/(app)/import/conversation/[id]/page.tsx
src/components/conversation-import-panel.tsx
src/components/conversation-review.tsx
src/components/conversation-candidate-card.tsx
src/components/conversation-version-diff.tsx
src/components/conversation-progress.tsx
```

### Service rules

- Every server action and service call uses `requireUser()` / `ownerId` scoping, like existing
  imports. The shared submission seam also rejects disabled accounts.
- Processing mirrors `processImportJob`: create `QUEUED`, schedule with `after()`, worker claims
  `QUEUED` or stale `RUNNING` with an atomic `updateMany`. Extend `scripts/worker.ts` to poll
  conversation sessions alongside URL jobs.
- Start action validates input (length, URL for share links) before persisting.
- Save action:
  1. loads the session + candidate owned by the user;
  2. if the candidate is already `SAVED`, returns its `recipeId` (idempotency);
  3. if `DISCARDED`, refuses;
  4. picks the chosen version (defaults only if the UI sent an explicit choice) and applies the
     accepted change proposals (patches) to it;
  5. maps it to `RecipeFormValues` (`status: NEEDS_REVIEW`, title from version), calls
     `createRecipe`, then writes the `AI_CHAT` source and `extractionJson` evidence;
  6. marks the candidate `SAVED` with `recipeId` in one transaction; logs activity.
- Discard action marks the candidate `DISCARDED` only; no recipe is created or deleted.
- History: `listConversationImports()` feeds a new section on `/import` with status, input kind,
  candidate counts and saved-recipe count.

## 7. UI details

- `NewRecipeWorkspace`: third mode `conversation` (labels in `he.ts`), keeping manual/import
  state mounted as today.
- `RecipeImportPanel` stays focused on URL/paste; the conversation panel is a separate component
  so the existing flows are untouched.
- Review page is a server component with client components for selection, version choice and
  polling:
  - pending → `ConversationProgress` (polls `router.refresh()`, like `ImportProgress`);
  - failed → error card with retry/paste/manual links;
  - ready → `ConversationReview`.
- Version choice uses radios/buttons; the change banner appears only when >1 version exists.
- Candidate preview reuses the existing recipe display conventions (ingredient quantities/notes,
  ordered steps) without navigation.
- All new strings go in `src/lib/i18n/he.ts` (Hebrew-only UI per ADR 0001).
- Accessibility: labels, `aria-live` on progress/status, keyboard-operable version selector and
  save/discard actions.

## 8. Errors and edge cases

Add error codes (stable strings persisted on the session):

- `CONVERSATION_UNAVAILABLE` — share link blocked / endpoint unavailable or changed / expired /
  non-public; hint paste.
- `NO_CONVERSATION_RECIPE` — neither ingredients nor instructions were recognized.
- `AI_EXTRACTION_FAILED` — AI fallback failed and no local candidates existed.
- Reuse existing `INVALID_URL`, `BLOCKED_URL`, `FETCH_*`, `NOT_HTML`, `ACCOUNT_DISABLED`,
  `UNKNOWN` where applicable.

Edge cases to cover:

- Only one assistant recipe answer vs full thread with many turns.
- Both roles restate recipes; only assistant turns are candidates.
- Recipe with components/subsections (base, filling, topping) is one candidate.
- Two genuinely different recipes with similar names stay separate.
- Recipe revised multiple times; show all versions in order.
- Assistant only summarizes a change / procedure without restating the recipe (change proposal,
  not a new candidate).
- Same recipe repeated unchanged: no duplicate version.
- Markdown tables, numbered lists, bold headings, ChatGPT component tags, trailing tips/serving
  suggestions/one-line alternatives, Hebrew/English mixed content.
- Very long conversation (cap + progress), empty paste, share URL that points to a non-public
  chat, deleted/expired share link, redirects to login, public share JSON endpoint missing or
  malformed.
- Recipe has only ingredients or only steps: preserved with warning when it has clear recipe
  structure; fragments without recipe structure are proposals/extras, not candidates.
- Saving multiple candidates concurrently / double-click: idempotent.
- User leaves and returns; session persists until expiry.

## 9. Validation, security, privacy, limits

- Pasted text and fetched HTML are untrusted input; render as plain React text (no HTML
  rendering). No prompt/tool execution.
- Share link uses the existing SSRF guard and fetch bounds; no cookies/auth; host allow-list for
  ChatGPT share URLs.
- AI fallback output is validated with Zod; it cannot create recipes directly. All AI-derived
  candidates are flagged and require explicit save.
- Transcript is sent to the AI provider only when fallback is triggered and AI is configured.
  Document this in `.env.example`/README; default is local-only if no key is set.
- Limits: `CONVERSATION_MAX_CHARS` default 200,000; max candidates (e.g. 30) and existing
  ingredient/step caps (100 each) enforced on save; timestamps and counts stored for audit.
- Owner scoping and disabled-account checks on every read/write; session IDs are not guessable
  (cuid) and always resolved with `ownerId`.
- Raw transcript is cleared immediately on save/discard; unresolved sessions are purged after 30
  days. Saved recipes keep only candidate evidence/provenance, not the conversation.

## 10. Testing plan

Unit (pure, no DB/network):

- `transcript.test.ts`: role labels (English/Hebrew), unlabeled text, separators, normalization.
- `segment.test.ts`: one recipe, multiple recipes in one answer, multiple turns, subsections not
  split, title from assistant's suggested name vs user prompt/preamble.
- `revisions.test.ts`: grouping by title + overlap, distinct recipes stay separate, full
  restated recipe diff, unchanged repeat collapse, partial-change detection, change-proposal
  grouping and patches, user acceptance/rejection.
- `extract-local.test.ts`: Markdown headings/bold/tables, ChatGPT component sanitization,
  quantities/units via existing `parseIngredientLine`, missing sections → warnings, no invention,
  trailing extras not included in ingredients/steps, incomplete fragments not candidates.
- Sample regression fixture: the saved public payload at
  `tests/automation/fixtures/chatgpt-share-0f1e2d3c-4b5a-4968-8776-655443322110.json` (plus the
  compact unit fixture) produces exactly the expected complete recipes (green beans + sauces),
  titles from `##` headings, 7/5 steps rather than 14/11, follow-ups become change proposals on
  the green-beans candidate, and component tags and tables never appear in ingredients/steps.
  `tests/automation/specs/conversation-import.spec.ts` covers the same fixture end to end through
  the paste UI, saving both candidates and checking the library shows two recipes.
- `share-link.test.ts`: URL recognition (including `?ogimg=plain`), public share JSON fixture
  extraction with hidden/system role filtering, endpoint failure → `CONVERSATION_UNAVAILABLE`
  (injected fetch; no local server).
- `ai/schema.test.ts`: valid AI JSON accepted; malformed/extra/invented output rejected or
  quarantined; fallback merge rules; disabled provider behavior.
- Existing `caption-parser.test.ts` and URL/import tests must stay green after markdown-support
  changes.

Integration (real disposable PostgreSQL, same setup as existing tests):

- Create session from paste → processed → candidates/versions persisted.
- Save selected candidate creates `NEEDS_REVIEW` recipe with correct title/ingredients/steps,
  `AI_CHAT` source, provenance JSON; repeated save returns same id.
- Discard creates no recipe.
- Owner isolation and disabled account rejection.
- History query returns the user's sessions only.
- Worker claim + stale recovery, without double processing.

Manual QA:

- Paste the validated sample conversation, read each candidate, select/discard, choose
  versions/change proposals, edit saved draft.
- Share link success path (public JSON endpoint) and blocked/unavailable fallback.
- Hebrew RTL layout, mobile width, keyboard navigation.

Fixtures: use the validated conversation (anonymized if needed) plus synthetic edge cases. The
markdown/table/title heuristics are based on the real sample and should be locked by a
regression fixture.

## 11. Implementation phases

1. **Approve this design + remaining decisions** in section 12.
2. **Parser core** — transcript, segmentation, local extraction, revisions/diff, change
   proposals, markdown/component sanitization; unit tests including the sample regression
   fixture. No schema or UI yet.
3. **Persistence + processing** — Prisma migration, services, worker integration, server actions;
   integration tests.
4. **Review UI** — entry mode, progress, candidate cards, preview, version/change-proposal
   controls, save/discard, history section, i18n, source tag/detail handling.
5. **Hybrid AI fallback** — provider interface + DeepSeek implementation, triggers, prompt/schema
   validation, proposal patches, merge behavior, tests with injected provider.
6. **Share-link adapter** — public `backend-api/share` JSON fetch, role/hidden filtering, failure
   handling, fixture tests.
7. **Docs + QA** — README, `.env.example`, ADR, manual QA with the sample.

## 12. Resolved decisions

All planning decisions were confirmed before implementation:

1. **AI provider:** DeepSeek, model `deepseek-flash` (configurable); `DEEPSEEK_API_KEY` available.
   If the key is absent at runtime, AI fallback is disabled and local results remain usable.
2. **Share-link endpoint:** use the undocumented public `backend-api/share/<id>` JSON endpoint
   as a best-effort path with a paste fallback; isolated adapter, fixture test, no private
   endpoints or credentials.
3. **Extra complete sauce:** variant/version of the sauce candidate (not a separate candidate).
   The two one-line sauce options and serving suggestions stay extras.
4. **Partial changes:** accepted/ignored individually; AI proposes structured patches.
5. **Review page final action:** stay on the review page after saving, with edit links;
   single-candidate sessions get a prominent edit link.
6. **Raw transcript retention:** cleared as soon as the user saves or discards a candidate;
   unresolved sessions still expire after 30 days. Saved recipes keep only a short
   excerpt/fingerprint.
7. **Version/variant default:** latest version/variant preselected in the UI but always visible
   and changeable; saving still requires the user to press Save.
