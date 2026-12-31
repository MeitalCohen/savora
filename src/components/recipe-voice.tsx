"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";
import {
  speechLanguageTag,
  voicesForLanguage,
  type SpokenRecipeItem,
} from "@/lib/recipe-speech";

type Mode = "ingredients" | "steps";
type Playback = "idle" | "speaking" | "paused";

type ScreenWakeLockSentinel = { release(): Promise<void> };
type WakeLockNavigator = Navigator & {
  wakeLock?: { request(type: "screen"): Promise<ScreenWakeLockSentinel> };
};

const RATES = [0.75, 1, 1.25, 1.5] as const;
const RATE_STORAGE_KEY = "savora.voice.rate";
const VOICE_STORAGE_KEY = "savora.voice.voice";

/**
 * Reads the recipe aloud with the browser's built-in speech synthesis (Web Speech API).
 *
 * Free, on-device and offline when a local voice is installed; the same code works on the
 * website, the PWA and the Expo WebView shell. One ingredient / step is spoken per utterance
 * (Chrome truncates long utterances), and the "next" step is only scheduled from `onend`, so a
 * canceled utterance can never advance the session (guarded by a generation counter).
 *
 * See docs/design/recipe-voice.md and docs/adr/0009-recipe-voice.md.
 */
export function RecipeVoice({
  language,
  ingredients,
  steps,
}: {
  language: string;
  ingredients: SpokenRecipeItem[];
  steps: SpokenRecipeItem[];
}) {
  const [supported, setSupported] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [mode, setMode] = useState<Mode>(() => (ingredients.length > 0 ? "ingredients" : "steps"));
  const [playback, setPlayback] = useState<Playback>("idle");
  const [index, setIndex] = useState(0);
  const [rate, setRate] = useState(1);
  const [voiceURI, setVoiceURI] = useState("");
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generationRef = useRef(0);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const wakeLockRef = useRef<ScreenWakeLockSentinel | null>(null);

  const items = mode === "ingredients" ? ingredients : steps;
  const hasIngredients = ingredients.length > 0;
  const hasSteps = steps.length > 0;

  const matchingVoices = useMemo(() => voicesForLanguage(voices, language), [voices, language]);
  const selectedVoice = matchingVoices.find((voice) => voice.voiceURI === voiceURI) ?? null;

  // Refs mirror the latest values for callbacks that fire outside React's render (utterance
  // onend/onerror) and for preferences that can change mid-session.
  const rateRef = useRef(rate);
  rateRef.current = rate;
  const selectedVoiceRef = useRef<SpeechSynthesisVoice | null>(selectedVoice);
  selectedVoiceRef.current = selectedVoice;

  // Feature detection and voice discovery. `getVoices()` is asynchronous: voices may arrive
  // later through the `voiceschanged` event.
  useEffect(() => {
    const synth =
      typeof window !== "undefined" && "speechSynthesis" in window
        ? window.speechSynthesis
        : null;
    if (!synth) return;
    setSupported(true);

    const loadVoices = () => setVoices(synth.getVoices());
    loadVoices();
    synth.addEventListener("voiceschanged", loadVoices);
    return () => synth.removeEventListener("voiceschanged", loadVoices);
  }, []);

  // Restore the saved voice / speed. Storage can be unavailable (private mode, some WebViews),
  // in which case the defaults are used.
  useEffect(() => {
    try {
      const storedRate = Number(window.localStorage.getItem(RATE_STORAGE_KEY));
      if ((RATES as readonly number[]).includes(storedRate)) setRate(storedRate);
      const storedVoice = window.localStorage.getItem(VOICE_STORAGE_KEY);
      if (storedVoice) setVoiceURI(storedVoice);
    } catch {
      // Preferences are optional; ignore unavailable storage.
    }
    setPreferencesLoaded(true);
  }, []);

  useEffect(() => {
    if (!preferencesLoaded) return;
    try {
      window.localStorage.setItem(RATE_STORAGE_KEY, String(rate));
      window.localStorage.setItem(VOICE_STORAGE_KEY, voiceURI);
    } catch {
      // Preferences are optional; ignore unavailable storage.
    }
  }, [preferencesLoaded, rate, voiceURI]);

  const speakItem = useCallback(
    function speakItemImpl(targetMode: Mode, itemIndex: number) {
      const synth = window.speechSynthesis;
      const list = targetMode === "ingredients" ? ingredients : steps;
      const item = list[itemIndex];
      if (!item) {
        setPlayback("idle");
        return;
      }

      const generation = ++generationRef.current;
      synth.cancel();
      setError(null);
      setIndex(itemIndex);
      setPlayback("speaking");

      const utterance = new SpeechSynthesisUtterance(item.text);
      utterance.lang = speechLanguageTag(language);
      utterance.rate = rateRef.current;
      const voice = selectedVoiceRef.current;
      if (voice) utterance.voice = voice;

      utterance.onend = () => {
        if (generationRef.current !== generation) return;
        if (itemIndex + 1 < list.length) speakItemImpl(targetMode, itemIndex + 1);
        else setPlayback("idle");
      };
      utterance.onerror = (event) => {
        if (generationRef.current !== generation) return;
        // cancel() fires these for the utterance we just stopped — not a real failure.
        if (event.error === "interrupted" || event.error === "canceled") return;
        setError(he.recipe.voice.error);
        setPlayback("idle");
      };

      utteranceRef.current = utterance;
      // Speak on the next tick: some browsers ignore speak() called straight after cancel().
      window.setTimeout(() => {
        if (generationRef.current !== generation) return;
        synth.speak(utterance);
      }, 0);
    },
    [ingredients, steps, language],
  );

  const stopSpeech = useCallback(() => {
    generationRef.current += 1;
    utteranceRef.current = null;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setPlayback("idle");
  }, []);

  // Stop speaking and release the wake lock when the page unmounts.
  useEffect(() => {
    return () => {
      generationRef.current += 1;
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      const sentinel = wakeLockRef.current;
      wakeLockRef.current = null;
      void sentinel?.release().catch(() => undefined);
    };
  }, []);

  // Keep the screen on while reading so the phone does not sleep mid-step.
  useEffect(() => {
    if (playback !== "speaking") {
      const sentinel = wakeLockRef.current;
      wakeLockRef.current = null;
      void sentinel?.release().catch(() => undefined);
      return;
    }
    const wakeLock = (navigator as WakeLockNavigator).wakeLock;
    if (!wakeLock) return;

    let cancelled = false;
    wakeLock
      .request("screen")
      .then((sentinel) => {
        if (cancelled) {
          void sentinel.release().catch(() => undefined);
          return;
        }
        wakeLockRef.current = sentinel;
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      const sentinel = wakeLockRef.current;
      wakeLockRef.current = null;
      void sentinel?.release().catch(() => undefined);
    };
  }, [playback]);

  function handlePlayPause() {
    const synth = window.speechSynthesis;
    if (playback === "speaking") {
      synth.pause();
      setPlayback("paused");
      return;
    }
    if (playback === "paused") {
      synth.resume();
      setPlayback("speaking");
      return;
    }
    if (items.length === 0) return;
    speakItem(mode, 0);
  }

  function handleStop() {
    stopSpeech();
    setIndex(0);
  }

  function handleStep(delta: -1 | 1) {
    if (playback === "idle") return;
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= items.length) return;
    speakItem(mode, nextIndex);
  }

  function handleModeChange(targetMode: Mode) {
    if (targetMode === mode) return;
    const targetItems = targetMode === "ingredients" ? ingredients : steps;
    if (targetItems.length === 0) return;
    setMode(targetMode);
    if (playback !== "idle") {
      // Switching while reading starts the new section from the beginning.
      speakItem(targetMode, 0);
    } else {
      setIndex(0);
    }
  }

  if (!supported) return null;

  const activeItem = items[index];
  const isActive = playback !== "idle";
  const progressLabel =
    mode === "ingredients"
      ? he.recipe.voice.ingredientProgress(index + 1, items.length)
      : he.recipe.voice.stepProgress(index + 1, items.length);
  const playLabel =
    playback === "speaking"
      ? he.recipe.voice.pause
      : playback === "paused"
        ? he.recipe.voice.resume
        : he.recipe.voice.play;

  return (
    <section aria-labelledby="recipe-voice-title" className="card flex flex-col gap-4 p-5">
      <h2 id="recipe-voice-title" className="section-title">
        {he.recipe.voice.title}
      </h2>

      <div className="flex flex-wrap items-end gap-4">
        <div
          role="group"
          aria-label={he.recipe.voice.modeLabel}
          className="inline-flex rounded-xl bg-paper p-1"
        >
          <button
            type="button"
            aria-pressed={mode === "ingredients"}
            disabled={!hasIngredients}
            onClick={() => handleModeChange("ingredients")}
            className={cn(
              "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
              mode === "ingredients"
                ? "bg-surface text-ink shadow-sm"
                : "text-muted hover:text-ink",
              !hasIngredients && "cursor-not-allowed opacity-50",
            )}
          >
            {he.recipe.voice.ingredients}
          </button>
          <button
            type="button"
            aria-pressed={mode === "steps"}
            disabled={!hasSteps}
            onClick={() => handleModeChange("steps")}
            className={cn(
              "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
              mode === "steps" ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink",
              !hasSteps && "cursor-not-allowed opacity-50",
            )}
          >
            {he.recipe.voice.steps}
          </button>
        </div>

        <div>
          <label className="label" htmlFor="recipe-voice-voice">
            {he.recipe.voice.voiceLabel}
          </label>
          <select
            id="recipe-voice-voice"
            className="field"
            dir="ltr"
            value={selectedVoice?.voiceURI ?? ""}
            onChange={(event) => setVoiceURI(event.target.value)}
            disabled={matchingVoices.length === 0}
          >
            <option value="">{he.recipe.voice.defaultVoice}</option>
            {matchingVoices.map((voice) => (
              <option key={voice.voiceURI} value={voice.voiceURI}>
                {voice.name} ({voice.lang})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="label" htmlFor="recipe-voice-rate">
            {he.recipe.voice.speedLabel}
          </label>
          <select
            id="recipe-voice-rate"
            className="field"
            value={rate}
            onChange={(event) => setRate(Number(event.target.value))}
          >
            {RATES.map((value) => (
              <option key={value} value={value}>
                {value}×
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handlePlayPause}
          className="btn-primary gap-2"
          disabled={items.length === 0}
        >
          {playback === "speaking" ? <PauseIcon /> : <PlayIcon />}
          {playLabel}
        </button>
        <button
          type="button"
          onClick={() => handleStep(-1)}
          disabled={playback === "idle" || index === 0}
          className="btn-secondary"
        >
          {he.recipe.voice.previous}
        </button>
        <button
          type="button"
          onClick={() => handleStep(1)}
          disabled={playback === "idle" || index >= items.length - 1}
          className="btn-secondary"
        >
          {he.recipe.voice.next}
        </button>
        <button
          type="button"
          onClick={handleStop}
          disabled={playback === "idle"}
          className="btn-secondary"
        >
          {he.recipe.voice.stop}
        </button>
      </div>

      <div aria-live="polite" className="rounded-xl bg-paper px-4 py-3">
        {isActive && activeItem ? (
          <>
            <p className="text-xs text-muted">{progressLabel}</p>
            <p className="mt-1 text-base leading-relaxed text-ink">{activeItem.text}</p>
            {playback === "paused" ? (
              <p className="mt-1 text-xs text-muted">{he.recipe.voice.pausedHint}</p>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-muted">{he.recipe.voice.idleHint}</p>
        )}
      </div>

      {voices.length > 0 && matchingVoices.length === 0 ? (
        <p className="hint">{he.recipe.voice.noVoiceHint}</p>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </section>
  );
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="size-4">
      <path d="M8 5.5v13l11-6.5z" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="size-4">
      <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />
    </svg>
  );
}
