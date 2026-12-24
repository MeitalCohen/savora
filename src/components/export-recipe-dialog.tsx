"use client";

import { useEffect, useRef, useState } from "react";

import { copyToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";

type Mode = "link" | "content";
type SharePayload = { title?: string; text?: string; url?: string };

/**
 * Export / share popup for a recipe.
 *
 * Two modes:
 * - "link": the recipe's page URL on this site (copy + native share when available);
 * - "content": the full recipe text built server-side (copy, download as .txt, native share).
 *   The content includes recipe notes and every cooking attempt's changes/notes.
 */
export function ExportRecipeDialog({
  recipeId,
  recipeTitle,
  content,
}: {
  recipeId: string;
  recipeTitle: string;
  /** Pre-built plain-text content (includes notes and cooking history changes). */
  content: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        {he.recipeExport.button}
      </button>

      {open ? (
        <ExportDialog
          recipeId={recipeId}
          recipeTitle={recipeTitle}
          content={content}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

function ExportDialog({
  recipeId,
  recipeTitle,
  content,
  onClose,
}: {
  recipeId: string;
  recipeTitle: string;
  content: string;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<Mode>("link");
  const [status, setStatus] = useState<"copied" | "failed" | null>(null);

  // This dialog mounts only after the user opens it (client-side), so window/navigator exist.
  const link = `${window.location.origin}/recipes/${recipeId}`;
  const canShare = typeof navigator.share === "function";

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    if (status === null) return;
    const timer = window.setTimeout(() => setStatus(null), 2500);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function copy(value: string) {
    const copied = await copyToClipboard(value);
    setStatus(copied ? "copied" : "failed");
  }

  async function share(payload: SharePayload) {
    try {
      await navigator.share(payload);
    } catch {
      // The user closed the share sheet — nothing to do.
    }
  }

  function download() {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${safeFileName(recipeTitle)}.txt`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  const titleId = "export-recipe-dialog-title";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-ink/40"
    >
      <div className="flex max-h-[85vh] flex-col gap-3 overflow-y-auto p-5">
        <div className="flex items-start justify-between gap-2">
          <h2 id={titleId} className="text-lg font-semibold text-ink">
            {he.recipeExport.title}
          </h2>
          <button
            type="button"
            className="text-xs font-medium text-muted hover:text-ink"
            onClick={onClose}
          >
            {he.recipeExport.close}
          </button>
        </div>

        <div
          role="group"
          aria-label={he.recipeExport.title}
          className="grid grid-cols-2 gap-1.5 rounded-2xl border border-line bg-paper p-1.5"
        >
          {(["link", "content"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={mode === option}
              onClick={() => {
                setMode(option);
                setStatus(null);
              }}
              className={cn(
                "min-h-11 rounded-xl px-3 text-sm font-medium transition-colors",
                mode === option
                  ? "bg-accent text-on-accent"
                  : "text-muted hover:bg-surface hover:text-ink",
              )}
            >
              {option === "link" ? he.recipeExport.linkTab : he.recipeExport.contentTab}
            </button>
          ))}
        </div>

        {mode === "link" ? (
          <>
            <p className="hint">{he.recipeExport.linkHint}</p>
            <div>
              <label className="label" htmlFor="export-recipe-link">
                {he.recipeExport.linkLabel}
              </label>
              <input
                id="export-recipe-link"
                className="field text-start"
                dir="ltr"
                readOnly
                value={link}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-primary" onClick={() => copy(link)}>
                {he.recipeExport.copyLink}
              </button>
              {canShare ? (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => share({ title: recipeTitle, url: link })}
                >
                  {he.recipeExport.share}
                </button>
              ) : null}
            </div>
          </>
        ) : (
          <>
            <p className="hint">{he.recipeExport.contentHint}</p>
            <div>
              <label className="label" htmlFor="export-recipe-content">
                {he.recipeExport.contentLabel}
              </label>
              <textarea
                id="export-recipe-content"
                className="field max-h-72 min-h-48 text-start"
                dir="auto"
                readOnly
                value={content}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-primary" onClick={() => copy(content)}>
                {he.recipeExport.copyContent}
              </button>
              <button type="button" className="btn-secondary" onClick={download}>
                {he.recipeExport.download}
              </button>
              {canShare ? (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => share({ title: recipeTitle, text: content })}
                >
                  {he.recipeExport.share}
                </button>
              ) : null}
            </div>
          </>
        )}

        {status === "copied" ? (
          <p role="status" className="rounded-xl bg-success-soft px-3 py-2 text-sm text-success">
            {he.recipeExport.copied}
          </p>
        ) : null}
        {status === "failed" ? (
          <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
            {he.recipeExport.copyFailed}
          </p>
        ) : null}
      </div>
    </dialog>
  );
}

function safeFileName(title: string): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return cleaned === "" ? "recipe" : cleaned;
}
