"use client";

import { useState } from "react";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";

import { ConversationImportPanel } from "./conversation-import-panel";
import { RecipeForm, type CategoryOption } from "./recipe-form";
import { RecipeImportPanel } from "./recipe-import-panel";

type Mode = "manual" | "import" | "conversation";

/**
 * The New Recipe page picks between the hand-writing form, URL import and AI conversation import
 * in place. All modes stay mounted, so a mode switch never discards text the user already typed.
 */
export function NewRecipeWorkspace({
  categories,
  initialCategoryId,
}: {
  categories: CategoryOption[];
  initialCategoryId?: string;
}) {
  const [mode, setMode] = useState<Mode>("manual");

  return (
    <div className="flex flex-col gap-4">
      <div
        role="group"
        aria-label={he.form.modeLabel}
        className="mx-auto grid w-full max-w-md grid-cols-3 gap-1 rounded-2xl border border-line bg-surface p-1.5"
      >
        {(["manual", "import", "conversation"] as const).map((option) => {
          const active = mode === option;

          return (
            <button
              key={option}
              type="button"
              aria-pressed={active}
              onClick={() => setMode(option)}
              className={cn(
                "min-h-11 rounded-xl px-3 text-sm font-medium transition-colors",
                active ? "bg-accent text-on-accent" : "text-muted hover:bg-paper hover:text-ink",
              )}
            >
              {option === "manual"
                ? he.form.modeManual
                : option === "import"
                  ? he.form.modeImport
                  : he.form.modeConversation}
            </button>
          );
        })}
      </div>

      <div hidden={mode !== "manual"}>
        <RecipeForm categories={categories} initialCategoryId={initialCategoryId} />
      </div>

      <div hidden={mode !== "import"}>
        <RecipeImportPanel active={mode === "import"} onSwitchToManual={() => setMode("manual")} />
      </div>

      <div hidden={mode !== "conversation"}>
        <ConversationImportPanel />
      </div>
    </div>
  );
}
