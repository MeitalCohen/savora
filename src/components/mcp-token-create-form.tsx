"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import { copyToClipboard } from "@/lib/clipboard";
import { he } from "@/lib/i18n/he";
import {
  createMcpTokenAction,
  type CreateMcpTokenActionState,
} from "@/server/mcp/actions";

const initialState: CreateMcpTokenActionState = { status: "idle" };

/**
 * Creates a personal MCP token and shows the plaintext once. The token lives only in action state
 * (never in the URL), and the form resets the label after a successful creation.
 */
export function McpTokenCreateForm() {
  const [state, formAction, pending] = useActionState(createMcpTokenAction, initialState);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.status !== "created") return;
    formRef.current?.reset();
  }, [state]);

  useEffect(() => {
    if (copyStatus === "idle") return;
    const timer = window.setTimeout(() => setCopyStatus("idle"), 2500);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);

  async function copy(token: string) {
    const copied = await copyToClipboard(token);
    setCopyStatus(copied ? "copied" : "failed");
  }

  return (
    <div className="flex flex-col gap-3">
      <form
        ref={formRef}
        action={formAction}
        onSubmit={() => setCopyStatus("idle")}
        className="flex flex-wrap items-end gap-3"
      >
        <div className="min-w-52 flex-1">
          <label className="label" htmlFor="mcp-token-label">
            {he.mcp.labelLabel}
          </label>
          <input
            id="mcp-token-label"
            name="label"
            className="field"
            placeholder={he.mcp.labelPlaceholder}
            maxLength={60}
            autoComplete="off"
          />
        </div>
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? he.mcp.creating : he.mcp.createButton}
        </button>
      </form>

      {state.status === "error" ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
          {state.message}
        </p>
      ) : null}

      {state.status === "created" ? (
        <div role="status" className="rounded-2xl border border-line bg-success-soft p-4">
          <p className="text-sm font-semibold text-success">{he.mcp.createdTitle}</p>
          <p className="mt-1 text-xs leading-relaxed text-muted">{he.mcp.createdHint}</p>
          <p
            dir="ltr"
            className="mt-3 select-all break-all rounded-lg bg-surface px-3 py-2 font-mono text-sm text-ink"
          >
            {state.token}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                void copy(state.token);
              }}
            >
              {he.mcp.copyToken}
            </button>
            {copyStatus === "copied" ? (
              <span role="status" className="chip bg-success-soft text-success">
                {he.mcp.copied}
              </span>
            ) : null}
            {copyStatus === "failed" ? (
              <span role="alert" className="chip bg-danger-soft text-danger">
                {he.mcp.copyFailed}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
