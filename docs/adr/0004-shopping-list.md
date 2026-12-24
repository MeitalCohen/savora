# ADR 0004 — Shopping lists: named lists, snapshotted items, merge-safe exports

- **Status:** Accepted
- **Date:** 2026-12-13
- **Scope:** Library multi-select, named shopping lists, their items, and exports
- **Builds on:** [ADR 0001](0001-initial-architecture.md) (recipe domain, ownership, DTOs)

## Context

The owner wants to tick a few recipes in the library and turn their ingredients into a shopping
list managed on the site: check items off while shopping, add what the recipes do not cover, remove
mistakes, and clear the list when the trip is over. One requirement is explicit: **every ingredient
must say which recipe it is needed for.**

The first iteration had one implicit list per owner. The follow-up requirement is to choose a
destination on export — **create a new list or add to an existing one** — with merging that does
not double items. That makes the list itself a first-class named entity, and makes "merge" a
correctness concern, not just a visual one.

Shopping happens *after* the list is created. Recipe edits, renames, and deletions should not
silently change a list that is already in someone's hand, and an accidental second export should
not duplicate it.

## Decisions

### D1 — An owner has many named `ShoppingList`s; items belong to a list

`ShoppingList` (owner, name, timestamps) owns `ShoppingListItem`s with `ON DELETE CASCADE`. This is
the natural unit the owner asked for ("a new list or an existing one"): a week's shop, a party, a
restock. Lists are created from the library export bar (with a name, or a date-based default) or
from an empty-list form on the index; a list can be renamed and deleted.

Migration note: the implicit list from the first iteration is not lost. The migration creates one
"legacy" list per owner that already had items and attaches those rows to it; owners with no items
get no empty list. Deleting a list never touches the recipes it referenced.

### D2 — Items are snapshots, with `recipeId` + `recipeTitle`

At export time the service copies the ingredient's name, quantity, unit, original wording, notes,
and optional flag, plus the recipe id and title. `recipeId` is a real foreign key with
`ON DELETE SET NULL`; `recipeTitle` is the snapshot.

The UI prefers the **live** recipe title when the relation still exists (so a rename stays in sync)
and falls back to the snapshot when the recipe is gone (so attribution never disappears). This is
the one place where a denormalized title is worth it: "where is this ingredient from?" is the
feature, and losing it on delete would be a correctness failure, not a cosmetic one.

### D3 — Exports choose a target, and merging never doubles a row

The library's sticky bar has a list selector: "new list" (optional name, date-based default) or one
of the owner's existing lists. Choosing an existing list merges the selected recipes into it.

An item's identity inside a list is `(recipe, name, unit, quantity, originalQuantityText)`,
normalized. Merging skips items already present and returns `added` / `skipped` counts, shown on
the destination list (`?added=…&skipped=…&recipes=…`). The same ingredient listed twice with
*different* quantities ("2 כוסות קמח" for the dough, "1 כוס קמח" for the topping) stays two items,
because that is how the recipe was written. Deduplication is scoped to the target list, so the same
recipe can legitimately appear on two different lists.

If an export creates a new list but copies nothing (the recipes had no ingredients, or everything
was already there), the empty list is deleted again and the index explains why, so failed exports
do not leave clutter.

### D4 — No cross-recipe quantity aggregation

Two recipes that both need flour each keep their own line. Summing would have to reconcile units
("2 כוסות" + "300 גרם") and would destroy the recipe attribution this feature is built around.
Grouping by recipe is the primary view; aisle/aggregate views are a possible later read model.

### D5 — The list lives in the app, not in a file download

"Export to a shopping list" means creating rows, not producing a CSV: the owner explicitly asked to
manage the list on the site. The management surface is an index of lists (open, delete), a
per-list page with rename/delete, checking items (optimistic, then revalidated), adding an item
manually (optionally attributed to a recipe), removing one item, "remove bought", and a confirmed
"empty the list". Printed/shared output is a presentation feature that can be added without
touching this model.

### D6 — Ownership is data scoping, not UI

The selection action accepts recipe ids and a list id but the service looks both up with `ownerId`
(recipes additionally with `deletedAt: null`); foreign, trashed, or unknown ids are ignored or
rejected, and an unknown list is a hard error. Every list and item read/write is scoped by
`ownerId`, so a Server Action POST cannot touch someone else's list. The selection is capped at 100
recipes and list names at 80 characters as defensive limits.

## Consequences

- The list is stable and explainable: it reflects the cook's intent at export time, keeps the recipe
  attribution after a recipe is deleted, and still follows renames.
- Re-exporting the same recipes into the same list is idempotent; the UI reports what was merged and
  what was skipped.
- Deleting a recipe never deletes list items; clearing a list or deleting it never deletes recipes.
- A recipe's later quantity edits do not update items already on a list. That is the point; a "sync
  from recipe" action would be a deliberate future feature, not a default.
- The same ingredient from several recipes appears several times, by design, each attributed.
- Lists accumulate until the owner deletes them; there is no archive/completed-trip history yet.
  When that matters, add a status/archived flag or a `completedAt` timestamp rather than changing
  the item shape.
