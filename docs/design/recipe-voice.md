# Recipe voice (read aloud) — design

- **Status:** Approved — v1 implemented (browser Web Speech API, ingredients + steps)
- **Date:** 2026-12-31
- **Scope:** reading a recipe's ingredients or cooking steps aloud while cooking
- **Related:** [ADR 0009](../adr/0009-recipe-voice.md) · [`docs/PROJECT_BRIEF_SAVORA.md`](../PROJECT_BRIEF_SAVORA.md)

## 1. Goal

While cooking, hands are often busy or messy. The user should be able to make Savora **read the
recipe aloud** and choose what to hear: the **ingredients** or the **cooking process** (steps).
The feature must be **free to run** and should work on the website, the installable PWA, and the
Expo WebView mobile shell.

## 2. What already exists

No schema or server change is needed. Recipes already carry everything required:

- `Recipe.language` — BCP-47-ish tag (`he`, `en`, …), default `he`.
- `Ingredient` — `name`, `quantity`, `unit`, `originalQuantityText`, `notes`, `isOptional`.
- `InstructionStep` — `text`, `durationMinutes`, `temperatureValue`, `temperatureUnit`, `notes`.
- `formatIngredientAmount()` in `src/lib/quantity.ts` already renders the amount the same way the
  ingredient list does.

The app is a Next.js client/server web app, Hebrew-first and RTL, with a Hebrew copy file
(`src/lib/i18n/he.ts`). The mobile app (`mobile/`) wraps the same website in a WebView, so a web
feature covers all platforms.

## 3. Options

### Option A — Browser built-in voice (Web Speech API) ✅ chosen

`window.speechSynthesis` speaks text with the OS/browser voices already on the device.

| | |
| --- | --- |
| Cost | **Free** — no API key, no server, no quota |
| Privacy | Text never leaves the device |
| Offline | Works with locally installed voices (aligned with the PWA/offline direction) |
| Hebrew | Device-dependent: iOS/macOS has a Hebrew voice (Carmit), Android has Google TTS Hebrew, desktop depends on installed voices |
| Quality | OS voice — acceptable, not studio quality |
| Playback | `SpeechSynthesisUtterance`, language set via `utterance.lang` (`he-IL`) |

Known quirks to design around:

- **Autoplay policy:** speech must start from a user tap (a play button covers this).
- **iOS lock screen:** speech stops when the screen locks; keep the screen on with a wake lock
  while reading.
- **Chrome long utterances:** long utterances can be cut off (~15 s), so read **one item per
  utterance** (one ingredient / one step) and advance on `onend`.
- **Voice discovery is async:** voices arrive via `getVoices()` + the `voiceschanged` event;
  handle devices that expose no matching Hebrew voice with a gentle hint.
- **Cancel/pause races:** `cancel()` fires `onend`/`onerror` for the old utterance; ignore stale
  callbacks with a session generation counter.

### Option B — Cloud TTS with free tiers

Google Cloud TTS and Azure Speech both ship Hebrew (`he-IL`) neural voices; their free tiers
cover a generous monthly character allowance (roughly hundreds of thousands to ~1 M characters a
month depending on provider and voice type). A spoken recipe is only ~1–2 k characters.

- **Pros:** natural, consistent voice on every device; audio played through a normal `<audio>`
  element **keeps playing with the screen locked** and supports lockscreen / Bluetooth controls
  via Media Session; audio can be cached by `hash(text + voice + provider)` so each step is
  synthesized once.
- **Cons:** API key, network dependency, not offline, monthly quota, and recipe text is sent to
  the provider. Beyond the free quota the cost is small but not zero.
- **Verdict:** valuable later if consistent quality and locked-screen playback matter. Not v1.

### Option C — Self-hosted open-source TTS

Piper / XTTS / similar: free forever and private, but Hebrew voice quality is limited and
quality models need a GPU; it adds a whole service to deploy and maintain.

- **Verdict:** not worth the infra for v1.

### Option D — Mix

Start with Option A and keep the client behind a tiny `speak()` seam so a server provider
(Option B) can be added later as a setting — e.g. "device voice" vs "high-quality voice".

## 4. Decision

**v1 uses Option A (client-side `speechSynthesis`)**, with the speech text built on the server
page from existing recipe data and spoken by a self-contained client component. This is the only
option that is genuinely free (no backend, no quota, works offline) and it covers web, PWA and
the WebView shell. ADR 0009 records the decision.

## 5. UX

A **"הקראה בקול" (Read aloud)** card appears on the recipe page (when the recipe has ingredients
or steps):

- **Mode picker:** `מצרכים` (ingredients) / `שלבי הכנה` (cooking steps). Switching while playing
  starts reading the newly selected list from the beginning.
- **Transport controls:** play/pause (toggle), stop, previous item, next item.
- **Voice picker:** voices matching the recipe language (`Recipe.language`), plus a "default"
  option. If the device exposes no matching voice, the picker falls back to the default voice
  and a hint explains why.
- **Speed:** 0.75× / 1× / 1.25× / 1.5×.
- **Now-reading panel:** shows the current item's text and a counter (`שלב 2 מתוך 6`,
  `מצרך 3 מתוך 9`), updating as the voice advances. `aria-live="polite"`.
- **Screen wake lock** while speaking so the phone does not sleep mid-step; released on
  pause/stop/unmount.
- **Persistence:** chosen voice + speed are kept in `localStorage` (guarded), so the user's
  preference sticks.
- **Graceful degradation:** if `speechSynthesis` is unavailable the card is not rendered; if the
  device has no Hebrew voice the card still works with the browser default and shows a hint.

Spoken text (built on the server page, so the client component gets plain strings):

- **Ingredient:** `{amount} {name}` (+ "אופציונלי" when optional, + notes).
- **Step:** the step text, followed by duration / temperature meta and notes when present.
- **Language:** `he` → `he-IL`, `en` → `en-US`, otherwise the tag as-is; voice matching is by
  language prefix.

## 6. Architecture

| File | Role |
| --- | --- |
| `src/lib/recipe-speech.ts` | Pure helpers: build spoken ingredient/step lines, map the recipe language to a speech tag, filter/sort voices by language. Unit-tested in Node. |
| `src/components/recipe-voice.tsx` | `"use client"` component: UI, `speechSynthesis` state machine, voices, rate, wake lock, persistence. |
| `src/app/(app)/recipes/[id]/page.tsx` | Builds the spoken lines from the recipe and renders `<RecipeVoice />`. |
| `src/lib/i18n/he.ts` | Hebrew strings under `he.recipe.voice`. |
| `src/lib/recipe-speech.test.ts` | Tests for the pure helpers. |

State machine: `idle → speaking → paused → speaking → idle`. Only one utterance is scheduled at a
time; `onend` advances to the next item (or returns to idle after the last). A generation counter
guards against stale callbacks after `cancel()`.

## 7. Out of scope for v1 / future work

- **Hands-free voice commands** ("next step", "repeat") via the Web Speech Recognition API —
  free in Chrome/Android but not supported in iOS Safari; large tap controls cover it for now.
- **Server TTS provider** (Option B) for studio-quality Hebrew and locked-screen playback with
  Media Session; cache generated audio by text hash. Swap behind the same `speak` seam.
- **Cooking timer integration** with spoken step durations.
- **Bluetooth / hardware button controls**; Media Session controls come with Option B audio.
- **Background audio on iOS** is not possible with `speechSynthesis` while the screen is locked.

## 8. Testing

- Unit tests for `recipe-speech`: ingredient line composition (amount/optional/notes), step line
  composition (duration/temperature/notes), language tag mapping, voice filtering.
- Manual: in Chrome with a Hebrew voice, on an iPhone Safari (Carmit), and inside the
  Expo WebView; check play/pause/next/prev/stop, mode switching, speed, and screen wake lock.
- No schema changes → no migration tests.
