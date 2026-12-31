# ADR 0009 — Read recipes aloud with the browser's built-in voice

- **Status:** Accepted; implemented for v1
- **Date:** 2026-12-31
- **Scope:** reading a recipe's ingredients and cooking steps aloud on the recipe page
- **Related:** [recipe voice design](../design/recipe-voice.md)

## Context

The owner asked for a voice that reads the recipe during cooking, letting the user choose between
the ingredients and the cooking process, and asked whether it can be done for free.

Savora already stores everything needed: `Recipe.language` (BCP-47-ish, default `he`),
`Ingredient` rows and `InstructionStep` rows (text, optional duration/temperature/notes). The app
is a Hebrew-first Next.js web app; the mobile app is an Expo WebView shell around the same site,
so a web implementation covers all platforms.

## Options

1. **Web Speech API (`window.speechSynthesis`)** — free, on-device, works offline with local
   voices. Hebrew voice availability and quality depend on the device; speech stops on iOS when
   the screen locks; long Chrome utterances are truncated unless spoken in chunks.
2. **Cloud TTS free tiers** (Google Cloud TTS / Azure Speech, both with `he-IL` neural voices) —
   better, consistent voice and background/locked-screen playback via `<audio>` + Media Session,
   but needs an API key and network, has a monthly free quota, and sends recipe text to the
   provider. Audio can be cached by text hash.
3. **Self-hosted open-source TTS** (Piper, XTTS, …) — free and private, but weak Hebrew quality
   and extra infrastructure; quality models need a GPU.

## Decision

Use **option 1 (browser speech synthesis)** for v1:

- Recipes are spoken as **one utterance per ingredient / per step**, read from strings composed on
  the server page from the stored recipe data (no schema changes, no new dependencies).
- The recipe language selects the speech language (`he` → `he-IL`) and filters available voices;
  a missing matching voice falls back to the browser default with a hint.
- A single client component provides mode selection (ingredients / steps), play/pause, stop,
  previous/next, speed and voice selection, plus a screen wake lock while speaking.
- The speech calls stay behind a small client-side seam so a server TTS provider can replace
  them later (Option 2) without touching the recipe page or the UI.

## Consequences

- No cost, no backend, no API key; text stays on the device and reading works offline with local
  voices.
- Hebrew voice quality and availability vary by device, and playback stops on iOS when the screen
  locks. Hands-free voice commands and high-quality locked-screen playback remain future work.
- The spoken-text building is pure and unit-testable; the component is manually tested in the
  browser and the WebView shell.
