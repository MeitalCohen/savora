"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import type { ImportStage } from "@/generated/prisma/enums";

import { he } from "@/lib/i18n/he";
import { requestOfflineSyncAfterNavigation } from "@/lib/offline/client";
import {
  getInlineImportStatusAction,
  submitInlineImportAction,
  submitInlinePasteAction,
} from "@/server/import/actions";

import { ImportStageList } from "./import-progress";

const POLL_INTERVAL_MS = 1_500;
const POLL_TIMEOUT_MS = 120_000;

type UrlJob = {
  id: string;
  url: string;
  stage: ImportStage;
};

type Failure = {
  message: string;
  hint: string;
  retryable: boolean;
};

function hintForFailure(status: "FAILED" | "BLOCKED", errorCode: string | null): string {
  if (errorCode === "CAPTION_UNAVAILABLE") return he.import.captionUnavailableHint;
  if (errorCode === "RECIPE_NOT_FOUND") return he.import.recipeNotFoundHint;
  if (status === "BLOCKED") return he.import.blockedHint;
  if (errorCode === "NO_STRUCTURED_RECIPE") return he.import.noStructuredHint;
  return he.import.failedHint;
}

/**
 * Import inside the New Recipe page.
 *
 * A URL import runs in the background, shows its progress inline, and when the draft exists the
 * user lands on `/recipes/[id]/edit` — the same hand-writing form, prefilled — instead of a
 * separate import page. Polling pauses while the user is on the manual mode, so a finished import
 * never navigates them away from text they are typing.
 */
export function RecipeImportPanel({
  active,
  onSwitchToManual,
}: {
  active: boolean;
  onSwitchToManual: () => void;
}) {
  const router = useRouter();

  const [url, setUrl] = useState("");
  const [urlSubmitting, setUrlSubmitting] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [job, setJob] = useState<UrlJob | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);

  const [pasteText, setPasteText] = useState("");
  const [pasteSourceUrl, setPasteSourceUrl] = useState("");
  const [pasteSubmitting, setPasteSubmitting] = useState(false);
  const [pasteError, setPasteError] = useState<string | null>(null);

  useEffect(() => {
    if (!active || !job) return;

    let cancelled = false;
    let navigating = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    // Counts only this active polling session, so time spent on the manual mode never times out.
    const pollingStartedAt = Date.now();

    const stop = () => {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
    };

    const check = async () => {
      if (cancelled || navigating) return;

      if (Date.now() - pollingStartedAt > POLL_TIMEOUT_MS) {
        stop();
        setJob(null);
        setFailure({
          message: he.errors.genericBody,
          hint: he.import.failedHint,
          retryable: true,
        });
        return;
      }

      try {
        const status = await getInlineImportStatusAction(job.id);
        if (cancelled || navigating) return;

        if (status.status === "QUEUED" || status.status === "RUNNING") {
          setJob((current) =>
            current && current.stage !== status.stage ? { ...current, stage: status.stage } : current,
          );
          return;
        }

        stop();

        if (status.status === "COMPLETED") {
          if (status.recipeId) {
            navigating = true;
            requestOfflineSyncAfterNavigation();
            router.push(`/recipes/${status.recipeId}/edit`);
            return;
          }
          setJob(null);
          setFailure({
            message: he.errors.genericBody,
            hint: he.import.failedHint,
            retryable: true,
          });
          return;
        }

        if (status.status === "MISSING") {
          setJob(null);
          setFailure({
            message: he.import.jobNotFound,
            hint: he.import.failedHint,
            retryable: false,
          });
          return;
        }

        setJob(null);
        setFailure({
          message: status.errorMessage ?? he.errors.genericBody,
          hint: hintForFailure(status.status, status.errorCode),
          retryable: true,
        });
      } catch {
        // A transient network error should not end the import; the next tick retries.
      }
    };

    timer = setInterval(() => void check(), POLL_INTERVAL_MS);
    void check();

    return () => {
      cancelled = true;
      stop();
    };
  }, [active, job, router]);

  const startUrlImport = async (rawUrl: string) => {
    if (urlSubmitting) return;

    setUrlError(null);
    setFailure(null);
    setJob(null);
    setUrlSubmitting(true);

    try {
      const result = await submitInlineImportAction(rawUrl);
      if (!result.ok) {
        setUrlError(result.message);
        return;
      }
      setJob({
        id: result.jobId,
        url: rawUrl.trim(),
        stage: "VALIDATE_URL",
      });
    } catch {
      setUrlError(he.errors.genericBody);
    } finally {
      setUrlSubmitting(false);
    }
  };

  const onSubmitUrl = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void startUrlImport(url);
  };

  const onSubmitPaste = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pasteSubmitting) return;

    setPasteError(null);
    setPasteSubmitting(true);

    try {
      const result = await submitInlinePasteAction({ text: pasteText, sourceUrl: pasteSourceUrl });
      if (!result.ok) {
        setPasteError(result.message);
        return;
      }
      requestOfflineSyncAfterNavigation();
      router.push(`/recipes/${result.recipeId}/edit`);
    } catch {
      setPasteError(he.errors.genericBody);
    } finally {
      setPasteSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <section className="card flex flex-col gap-4 p-5">
        <div>
          <h2 className="section-title">{he.import.title}</h2>
          <p className="hint">{he.import.subtitle}</p>
        </div>

        {job ? (
          <div className="flex flex-col gap-3" aria-live="polite">
            <div>
              <h3 className="section-title">{he.import.progressTitle}</h3>
              <p className="hint">{he.import.progressBody}</p>
            </div>
            <p dir="ltr" className="truncate text-start text-xs text-muted">
              {job.url}
            </p>
            <ImportStageList stage={job.stage} />
          </div>
        ) : (
          <form onSubmit={onSubmitUrl} className="flex flex-col gap-4">
            <div>
              <label className="label" htmlFor="inline-import-url">
                {he.import.urlLabel}
              </label>
              <input
                id="inline-import-url"
                name="url"
                type="url"
                dir="ltr"
                className="field text-start"
                placeholder={he.import.urlPlaceholder}
                required
                maxLength={2048}
                value={url}
                onChange={(event) => setUrl(event.target.value)}
              />
              <p className="hint">{he.import.hint}</p>
            </div>

            {urlError ? (
              <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
                {urlError}
              </p>
            ) : null}

            <div>
              <button type="submit" className="btn-primary" disabled={urlSubmitting}>
                {urlSubmitting ? he.import.submitting : he.import.submit}
              </button>
            </div>
          </form>
        )}

        {failure ? (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-xl bg-danger-soft px-3 py-3 text-sm text-danger"
          >
            <p className="font-medium">{he.import.failedTitle}</p>
            <p>{failure.message}</p>
            <p className="leading-relaxed">{failure.hint}</p>
            <div className="flex flex-wrap items-center gap-2">
              {failure.retryable && url.trim() !== "" ? (
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={urlSubmitting}
                  onClick={() => void startUrlImport(url)}
                >
                  {urlSubmitting ? he.import.submitting : he.import.retry}
                </button>
              ) : null}
              <button type="button" className="btn-secondary" onClick={onSwitchToManual}>
                {he.import.manualFallback}
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <section className="card flex flex-col gap-4 p-5">
        <div>
          <h2 className="section-title">{he.import.pasteSectionTitle}</h2>
          <p className="hint">{he.import.pasteSectionHint}</p>
        </div>

        <form onSubmit={onSubmitPaste} className="flex flex-col gap-4">
          <div>
            <label className="label" htmlFor="inline-paste-text">
              {he.import.pasteTextLabel}
            </label>
            <textarea
              id="inline-paste-text"
              name="text"
              className="field min-h-40"
              placeholder={he.import.pasteTextPlaceholder}
              required
              maxLength={20_000}
              value={pasteText}
              onChange={(event) => setPasteText(event.target.value)}
            />
          </div>

          <div>
            <label className="label" htmlFor="inline-paste-url">
              {he.import.pasteUrlLabel}
            </label>
            <input
              id="inline-paste-url"
              name="sourceUrl"
              type="url"
              dir="ltr"
              className="field text-start"
              placeholder={he.import.urlPlaceholder}
              maxLength={2048}
              value={pasteSourceUrl}
              onChange={(event) => setPasteSourceUrl(event.target.value)}
            />
            <p className="hint">{he.import.pasteUrlHint}</p>
          </div>

          {pasteError ? (
            <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
              {pasteError}
            </p>
          ) : null}

          <div>
            <button type="submit" className="btn-primary" disabled={pasteSubmitting}>
              {pasteSubmitting ? he.import.pasteSubmitting : he.import.pasteSubmit}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
