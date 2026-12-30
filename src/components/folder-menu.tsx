"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";

import { CategoryAddFlow } from "./category-add-dialog";
import type { AddableRecipeOption } from "./add-recipes-to-category-dialog";
import { CategoryDialogForm } from "./category-dialog";
import { DeleteCategoryDialogForm } from "./delete-category-dialog";
import { MoveCategoryDialogForm } from "./move-category-dialog";
import {
  ShareCategoryDialogForm,
  type CategoryShareView,
} from "./share-category-dialog";

type FolderRef = { id: string; name: string; parentId: string | null };

export type FolderMenuCategory = {
  id: string;
  name: string;
  parentId: string | null;
  recipeCount: number;
  subtreeRecipeCount: number;
  subfolderCount: number;
};

type DialogKind =
  | "rename"
  | "share"
  | "addRecipes"
  | "newSubfolder"
  | "move"
  | "delete"
  | null;

/**
 * The single "⋯" action menu for an owned folder. Replaces the row of repeated icon buttons:
 * every action is labelled, and delete sits apart at the bottom. Each entry opens the same
 * popup that used to be triggered by its own icon.
 */
export function FolderMenu({
  category,
  allCategories,
  recipeChoices,
  shares,
}: {
  category: FolderMenuCategory;
  allCategories: FolderRef[];
  /** Owner recipes that are not already inside this folder's subtree. */
  recipeChoices: AddableRecipeOption[];
  shares: CategoryShareView[];
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const openDialog = (kind: Exclude<DialogKind, null>) => {
    setMenuOpen(false);
    setDialog(kind);
  };
  const closeDialog = () => setDialog(null);
  const menuLabel = he.categories.folderMenuAria(category.name);

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        className="relative z-20 flex size-9 items-center justify-center rounded-lg text-muted transition-colors hover:bg-paper hover:text-ink"
        aria-label={menuLabel}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? menuId : undefined}
        title={he.categories.folderMenu}
        onClick={() => setMenuOpen((value) => !value)}
      >
        <EllipsisIcon className="size-5" />
      </button>

      {menuOpen ? (
        <div
          id={menuId}
          role="menu"
          aria-label={menuLabel}
          className="absolute end-0 top-full z-30 mt-1 w-56 overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-lg shadow-black/10"
        >
          <MenuItem onClick={() => openDialog("rename")}>{he.categories.rename}</MenuItem>
          <MenuItem onClick={() => openDialog("share")}>{he.categories.share}</MenuItem>
          <MenuItem onClick={() => openDialog("addRecipes")}>
            {he.categories.addRecipes}
          </MenuItem>
          <MenuItem onClick={() => openDialog("newSubfolder")}>
            {he.categories.newSubfolder}
          </MenuItem>
          <MenuItem onClick={() => openDialog("move")}>{he.categories.moveFolder}</MenuItem>
          <div className="my-1 h-px bg-line" />
          <MenuItem tone="danger" onClick={() => openDialog("delete")}>
            {he.categories.delete}
          </MenuItem>
        </div>
      ) : null}

      {dialog === "rename" ? (
        <CategoryDialogForm mode="rename" category={category} onClose={closeDialog} />
      ) : null}
      {dialog === "share" ? (
        <ShareCategoryDialogForm
          category={category}
          shares={shares}
          onClose={closeDialog}
        />
      ) : null}
      {dialog === "addRecipes" ? (
        <CategoryAddFlow
          category={category}
          recipes={recipeChoices}
          onClose={closeDialog}
        />
      ) : null}
      {dialog === "newSubfolder" ? (
        <CategoryDialogForm
          mode="create"
          categories={allCategories}
          parentId={category.id}
          onClose={closeDialog}
        />
      ) : null}
      {dialog === "move" ? (
        <MoveCategoryDialogForm
          category={category}
          categories={allCategories}
          onClose={closeDialog}
        />
      ) : null}
      {dialog === "delete" ? (
        <DeleteCategoryDialogForm
          category={category}
          categories={allCategories}
          onClose={closeDialog}
        />
      ) : null}
    </div>
  );
}

function MenuItem({
  children,
  onClick,
  tone = "default",
}: {
  children: ReactNode;
  onClick: () => void;
  tone?: "default" | "danger";
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        "flex min-h-10 w-full items-center rounded-lg px-3 text-start text-sm transition-colors",
        tone === "danger"
          ? "text-danger hover:bg-danger-soft"
          : "text-ink hover:bg-paper",
      )}
    >
      {children}
    </button>
  );
}

function EllipsisIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>
      <circle cx="5" cy="12" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="19" cy="12" r="1.8" />
    </svg>
  );
}
