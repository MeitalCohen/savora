import type { Prisma } from "@/generated/prisma/client";
import type {
  AccessStatus,
  CookingOutcome,
  Difficulty,
  FieldConfidence,
  RecipeStatus,
  SourceType,
} from "@/generated/prisma/enums";

import { prisma } from "@/server/db";
import { ALL_CATEGORIES_FILTER, descendantCategoryIds, UNCATEGORIZED_FILTER } from "@/lib/categories";
import { parseQuantity } from "@/lib/quantity";
import { recipeImageUrl } from "@/lib/recipe-image";
import { purgeCutoff } from "@/lib/trash";
import {
  accessibleCategoryContextForUser,
  categoryAccessibleForUser,
  findOrCreateCategoryId,
  sharedCategoryIdsForUser,
} from "@/server/categories/service";

import type {
  ConfidenceValue,
  CookingAttemptFormValues,
  LibraryQuery,
  RecipeFormValues,
} from "./schema";
import { isHttpUrl } from "./schema";
import { normalizeRecipeImageDataUrl, type NormalizedRecipeImage } from "./image";

/**
 * Recipe domain service.
 *
 * Rules encoded here:
 * - every query is scoped by `ownerId` (ownership boundary from day one);
 * - unknown values stay `null` — nothing is invented to fill a gap;
 * - DTOs are plain, serializable objects (Decimal -> string, Date -> ISO), so they can be
 *   passed to Client Components without leaking Prisma types across the boundary.
 */

export type IngredientDto = {
  id: string;
  position: number;
  name: string;
  quantity: string | null;
  unit: string | null;
  originalQuantityText: string | null;
  notes: string | null;
  isOptional: boolean;
  confidence: FieldConfidence | null;
};

export type StepDto = {
  id: string;
  position: number;
  text: string;
  durationMinutes: number | null;
  temperatureValue: string | null;
  temperatureUnit: string | null;
  notes: string | null;
};

export type SourceDto = {
  id: string;
  platform: string;
  sourceUrl: string;
  /** Platform-specific id (Facebook post/reel id) when known. */
  externalId: string | null;
  sourceType: SourceType;
  accessStatus: AccessStatus;
  sourceTitle: string | null;
  sourceAuthor: string | null;
  retrievedAt: string;
};

export type CookingAttemptDto = {
  id: string;
  cookedAt: string;
  outcome: CookingOutcome;
  rating: number | null;
  notes: string | null;
  changesMade: string | null;
};

export type OutcomeSummary = {
  attemptCount: number;
  latestOutcome: CookingOutcome | null;
  latestCookedAt: string | null;
  lastSuccessfulAt: string | null;
};

export type RecipeCategoryRef = { id: string; name: string };

export type RecipeSummaryDto = OutcomeSummary & {
  id: string;
  title: string;
  /** Author of the recipe (may differ from the viewer for recipes in a shared folder). */
  ownerId: string;
  ownerName: string;
  /** Starred for quick access. */
  isFavorite: boolean;
  /** User-defined folder the recipe is filed in, or null when uncategorized. */
  category: RecipeCategoryRef | null;
  description: string | null;
  status: RecipeStatus;
  difficulty: Difficulty | null;
  prepTimeMinutes: number | null;
  cookTimeMinutes: number | null;
  totalTimeMinutes: number | null;
  servings: string | null;
  servingsText: string | null;
  ingredientCount: number;
  createdAt: string;
  updatedAt: string;
  /** When set, the recipe is in the trash and will be purged after the retention window. */
  deletedAt: string | null;
  /** Primary source URL (the page it was imported from), for the library card. */
  sourceUrl: string | null;
  sourcePlatform: string | null;
  /** Optional dish photo URL (versioned), or null when the recipe has no picture. */
  imageUrl: string | null;
};

export type RecipeDetailDto = RecipeSummaryDto & {
  language: string;
  notes: string | null;
  ingredients: IngredientDto[];
  steps: StepDto[];
  sources: SourceDto[];
  attempts: CookingAttemptDto[];
};

const listSelect = {
  id: true,
  title: true,
  ownerId: true,
  owner: { select: { displayName: true } },
  isFavorite: true,
  category: { select: { id: true, name: true } },
  description: true,
  status: true,
  difficulty: true,
  prepTimeMinutes: true,
  cookTimeMinutes: true,
  totalTimeMinutes: true,
  servings: true,
  servingsText: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
  imageMimeType: true,
  sources: { select: { sourceUrl: true, platform: true }, orderBy: { retrievedAt: "desc" }, take: 1 },
  _count: { select: { ingredients: true } },
  cookingAttempts: {
    select: { outcome: true, cookedAt: true, createdAt: true },
    orderBy: [{ cookedAt: "desc" }, { createdAt: "desc" }],
  },
} satisfies Prisma.RecipeSelect;

/**
 * Lightweight projection for picking the recipes on a library page before loading the full
 * card data. It only carries the sort keys and the latest attempt (plus the attempt count) so a
 * large library never ships the heavy card fields and every cooking attempt to the page.
 */
const libraryCandidateSelect = {
  id: true,
  title: true,
  isFavorite: true,
  createdAt: true,
  _count: { select: { cookingAttempts: true } },
  cookingAttempts: {
    select: { outcome: true, cookedAt: true, createdAt: true },
    orderBy: [{ cookedAt: "desc" }, { createdAt: "desc" }],
    take: 1,
  },
} satisfies Prisma.RecipeSelect;

const detailInclude = {
  owner: { select: { displayName: true } },
  category: { select: { id: true, name: true } },
  ingredients: { orderBy: { position: "asc" } },
  steps: { orderBy: { position: "asc" } },
  sources: { orderBy: { retrievedAt: "desc" } },
  cookingAttempts: {
    orderBy: [{ cookedAt: "desc" }, { createdAt: "desc" }],
  },
} satisfies Prisma.RecipeInclude;

type ListRow = Prisma.RecipeGetPayload<{ select: typeof listSelect }>;
type DetailRow = Prisma.RecipeGetPayload<{
  include: typeof detailInclude;
  omit: { imageData: true };
}>;

type AttemptLike = { outcome: CookingOutcome; cookedAt: Date; createdAt?: Date };

/** Latest-by-cookedAt summary. Never a single stored boolean — derived per read. */
export function summarizeAttempts(attempts: AttemptLike[]): OutcomeSummary {
  if (attempts.length === 0) {
    return { attemptCount: 0, latestOutcome: null, latestCookedAt: null, lastSuccessfulAt: null };
  }

  const sorted = [...attempts].sort(compareAttemptsDesc);
  const latest = sorted[0];
  const lastSuccess = sorted.find((attempt) => attempt.outcome === "SUCCESSFUL");

  return {
    attemptCount: attempts.length,
    latestOutcome: latest.outcome,
    latestCookedAt: latest.cookedAt.toISOString(),
    lastSuccessfulAt: lastSuccess ? lastSuccess.cookedAt.toISOString() : null,
  };
}

function compareAttemptsDesc(a: AttemptLike, b: AttemptLike): number {
  const byCookedAt = b.cookedAt.getTime() - a.cookedAt.getTime();
  if (byCookedAt !== 0) return byCookedAt;
  const aCreated = a.createdAt?.getTime() ?? 0;
  const bCreated = b.createdAt?.getTime() ?? 0;
  return bCreated - aCreated;
}

export function matchesOutcomeFilter(
  summary: Pick<OutcomeSummary, "attemptCount" | "latestOutcome">,
  filter: LibraryQuery["outcome"],
): boolean {
  switch (filter) {
    case "successful":
      return summary.latestOutcome === "SUCCESSFUL";
    case "unsuccessful":
      return summary.latestOutcome === "UNSUCCESSFUL";
    case "notTried":
      return summary.attemptCount === 0;
    case "all":
    default:
      return true;
  }
}

type LibraryAccessContext = Awaited<ReturnType<typeof accessibleCategoryContextForUser>>;

/**
 * Filter conditions shared by the full list and the paginated view. The library shows the
 * viewer's own recipes plus every recipe filed in a folder they can access (their own folders
 * and folders shared with them); selecting a folder includes its accessible nested subfolders.
 */
function buildLibraryConditions(
  ownerId: string,
  query: LibraryQuery,
  access: LibraryAccessContext,
): Prisma.RecipeWhereInput[] {
  const search = query.q.trim();
  const conditions: Prisma.RecipeWhereInput[] = [
    { deletedAt: null, status: { not: "ARCHIVED" } },
    access.ids.size > 0
      ? { OR: [{ ownerId }, { categoryId: { in: [...access.ids] } }] }
      : { ownerId },
  ];

  if (query.category === UNCATEGORIZED_FILTER) {
    conditions.push({ categoryId: null });
  } else if (query.category !== ALL_CATEGORIES_FILTER) {
    if (access.ids.has(query.category)) {
      const allowed = [...descendantCategoryIds(access.rows, query.category)].filter((id) =>
        access.ids.has(id),
      );
      conditions.push({ categoryId: { in: allowed } });
    } else {
      // A folder the viewer cannot access: show nothing rather than leaking another user's data.
      conditions.push({ categoryId: { in: [] } });
    }
  }

  if (search) {
    conditions.push({
      OR: [
        { title: { contains: search } },
        { ingredients: { some: { name: { contains: search } } } },
        { category: { name: { contains: search } } },
      ],
    });
  }

  // Favorites belong to the recipe's owner, so the favorites filter only applies to own recipes.
  if (query.favorites) conditions.push({ ownerId, isFavorite: true });

  return conditions;
}

/** Full sorted list of every matching recipe (used by the bot API and internal callers). */
export async function listRecipes(ownerId: string, query: LibraryQuery): Promise<RecipeSummaryDto[]> {
  const access = await accessibleCategoryContextForUser(ownerId);
  const conditions = buildLibraryConditions(ownerId, query, access);

  const rows = await prisma.recipe.findMany({
    where: { AND: conditions },
    select: listSelect,
  });

  const summaries = rows.map(toSummary);
  const filtered = summaries.filter((recipe) => matchesOutcomeFilter(recipe, query.outcome));

  return sortSummaries(filtered, query.sort);
}

export type RecipeLibraryPage = {
  items: RecipeSummaryDto[];
  page: number;
  pageSize: number;
  total: number;
  pageCount: number;
};

/**
 * Paginated view of the library. The default (newest/favorites, no outcome filter) sorts and
 * slices in SQL so only one page of heavy card data leaves the database. Outcome filtering and
 * the remaining sorts need each recipe's latest attempt, so they pick the page from a
 * lightweight projection and hydrate just the chosen recipes. An out-of-range page clamps to
 * the last page instead of 404ing.
 */
export async function listRecipesPage(
  ownerId: string,
  query: LibraryQuery,
): Promise<RecipeLibraryPage> {
  const access = await accessibleCategoryContextForUser(ownerId);
  const where: Prisma.RecipeWhereInput = {
    AND: buildLibraryConditions(ownerId, query, access),
  };
  const pageSize = query.pageSize;
  const requestedPage = Math.max(1, query.page);
  const requestedStart = (requestedPage - 1) * pageSize;

  if (query.outcome === "all" && (query.sort === "newest" || query.sort === "favorites")) {
    const orderBy: Prisma.RecipeOrderByWithRelationInput[] =
      query.sort === "favorites"
        ? [{ isFavorite: "desc" }, { createdAt: "desc" }, { id: "desc" }]
        : [{ createdAt: "desc" }, { id: "desc" }];

    const [total, requestedRows] = await Promise.all([
      prisma.recipe.count({ where }),
      prisma.recipe.findMany({
        where,
        select: listSelect,
        orderBy,
        skip: requestedStart,
        take: pageSize,
      }),
    ]);

    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requestedPage, pageCount);
    const rows =
      page === requestedPage
        ? requestedRows
        : await prisma.recipe.findMany({
            where,
            select: listSelect,
            orderBy,
            skip: (page - 1) * pageSize,
            take: pageSize,
          });

    return { items: rows.map(toSummary), page, pageSize, total, pageCount };
  }

  const candidates = await prisma.recipe.findMany({
    where,
    select: libraryCandidateSelect,
  });
  const sortable = candidates
    .map((row) => {
      const latest = row.cookingAttempts[0] ?? null;
      return {
        id: row.id,
        title: row.title,
        isFavorite: row.isFavorite,
        createdAt: row.createdAt.toISOString(),
        attemptCount: row._count.cookingAttempts,
        latestOutcome: latest?.outcome ?? null,
        latestCookedAt: latest?.cookedAt.toISOString() ?? null,
      };
    })
    .filter((row) =>
      matchesOutcomeFilter(
        { attemptCount: row.attemptCount, latestOutcome: row.latestOutcome },
        query.outcome,
      ),
    );

  const sorted = sortSummaries(sortable, query.sort);
  const total = sorted.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, pageCount);
  const start = (page - 1) * pageSize;
  const pageKeys = sorted.slice(start, start + pageSize);

  if (pageKeys.length === 0) {
    return { items: [], page, pageSize, total, pageCount };
  }

  const rows = await prisma.recipe.findMany({
    where: { id: { in: pageKeys.map((key) => key.id) } },
    select: listSelect,
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const items = pageKeys.flatMap((key) => {
    const row = byId.get(key.id);
    return row ? [toSummary(row)] : [];
  });

  return { items, page, pageSize, total, pageCount };
}

type SortableSummary = {
  id: string;
  title: string;
  isFavorite: boolean;
  createdAt: string;
  latestCookedAt: string | null;
};

function sortSummaries<T extends SortableSummary>(
  recipes: T[],
  sort: LibraryQuery["sort"],
): T[] {
  const sorted = [...recipes];

  switch (sort) {
    case "favorites":
      sorted.sort((a, b) => {
        if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
        const byDate = Date.parse(b.createdAt) - Date.parse(a.createdAt);
        return byDate !== 0 ? byDate : b.id.localeCompare(a.id);
      });
      break;
    case "title":
      sorted.sort((a, b) => a.title.localeCompare(b.title, "he"));
      break;
    case "recentlyCooked":
      sorted.sort((a, b) => {
        const aTime = a.latestCookedAt ? Date.parse(a.latestCookedAt) : 0;
        const bTime = b.latestCookedAt ? Date.parse(b.latestCookedAt) : 0;
        if (aTime !== bTime) return bTime - aTime;
        return Date.parse(b.createdAt) - Date.parse(a.createdAt);
      });
      break;
    case "newest":
    default:
      sorted.sort((a, b) => {
        const byDate = Date.parse(b.createdAt) - Date.parse(a.createdAt);
        // Tiebreaker: two recipes created in the same millisecond still get a stable order.
        return byDate !== 0 ? byDate : b.id.localeCompare(a.id);
      });
      break;
  }

  return sorted;
}

/**
 * Case-insensitive title matching for bot commands. Normalizes whitespace so a user typing
 * "קציצות  בית" still finds "קציצות בית"
 */
export function normalizeRecipeTitle(value: string): string {
  return value.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Owner-scoped lookup by recipe name. Exact title matches win over partial matches; both exclude
 * trashed and archived recipes so the bot only offers recipes that are in the library.
 */
export async function findRecipesByTitle(
  ownerId: string,
  query: string,
): Promise<RecipeSummaryDto[]> {
  const normalizedQuery = normalizeRecipeTitle(query);
  if (normalizedQuery === "") return [];

  const rows = await prisma.recipe.findMany({
    where: { ownerId, deletedAt: null, status: { not: "ARCHIVED" } },
    select: listSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });

  const summaries = rows.map(toSummary);
  const exact = summaries.filter(
    (recipe) => normalizeRecipeTitle(recipe.title) === normalizedQuery,
  );
  if (exact.length > 0) return exact;

  return summaries.filter((recipe) =>
    normalizeRecipeTitle(recipe.title).includes(normalizedQuery),
  );
}

/**
 * Viewer-scoped read: the owner sees any of their recipes (including trashed ones); a shared
 * user can open live recipes filed in a folder shared with them.
 */
export async function getRecipe(ownerId: string, id: string): Promise<RecipeDetailDto | null> {
  const sharedIds = await sharedCategoryIdsForUser(ownerId);
  const row = await prisma.recipe.findFirst({
    where: {
      id,
      OR: [
        { ownerId },
        ...(sharedIds.size > 0
          ? [
              {
                deletedAt: null,
                status: { not: "ARCHIVED" as const },
                categoryId: { in: [...sharedIds] },
              },
            ]
          : []),
      ],
    },
    include: detailInclude,
    omit: { imageData: true },
  });

  return row ? toDetail(row) : null;
}

/**
 * Full details of every live recipe the viewer can see in the library: their own recipes plus
 * recipes filed in folders shared with them. Trashed and archived recipes are excluded because
 * the offline reader mirrors the library, not the trash. Used to build the device-local snapshot.
 */
export async function listRecipesForOffline(ownerId: string): Promise<RecipeDetailDto[]> {
  const access = await accessibleCategoryContextForUser(ownerId);

  const rows = await prisma.recipe.findMany({
    where: {
      AND: [
        { deletedAt: null, status: { not: "ARCHIVED" } },
        access.ids.size > 0
          ? { OR: [{ ownerId }, { categoryId: { in: [...access.ids] } }] }
          : { ownerId },
      ],
    },
    include: detailInclude,
    omit: { imageData: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });

  return rows.map(toDetail);
}

/**
 * Bot API lookup: recipe by id without an owner, excluding the trash. A disabled owner's recipe
 * is hidden as well, so the shared bot token cannot keep reading an account an admin revoked.
 */
export async function getPublicRecipeById(
  id: string,
): Promise<{ ownerId: string; recipe: RecipeDetailDto } | null> {
  const row = await prisma.recipe.findFirst({
    where: { id, deletedAt: null, owner: { disabledAt: null } },
    include: detailInclude,
    omit: { imageData: true },
  });

  return row ? { ownerId: row.ownerId, recipe: toDetail(row) } : null;
}

/**
 * The stored picture bytes for a viewer who can open the recipe: the owner (including a trashed
 * recipe) or someone granted access to the folder it is filed in.
 */
export async function getRecipeImage(
  ownerId: string,
  id: string,
): Promise<{ data: Uint8Array; mimeType: string } | null> {
  const sharedIds = await sharedCategoryIdsForUser(ownerId);
  const row = await prisma.recipe.findFirst({
    where: {
      id,
      OR: [
        { ownerId },
        ...(sharedIds.size > 0
          ? [
              {
                deletedAt: null,
                status: { not: "ARCHIVED" as const },
                categoryId: { in: [...sharedIds] },
              },
            ]
          : []),
      ],
      imageMimeType: { not: null },
      imageData: { not: null },
    },
    select: { imageData: true, imageMimeType: true },
  });

  if (!row || !row.imageData || !row.imageMimeType) return null;
  return { data: row.imageData, mimeType: row.imageMimeType };
}

/** True when a recipe belongs to the owner and is not in the trash. */
export async function recipeExistsForOwner(ownerId: string, id: string): Promise<boolean> {
  const recipe = await prisma.recipe.findFirst({
    where: { id, ownerId, deletedAt: null },
    select: { id: true },
  });
  return recipe !== null;
}

export async function countRecipes(ownerId: string): Promise<number> {
  return prisma.recipe.count({ where: { ownerId, deletedAt: null, status: { not: "ARCHIVED" } } });
}

export type RecipeChoiceDto = { id: string; title: string; categoryId: string | null };

/** Lightweight list of live recipes for "add existing recipes to this folder" popups. */
export async function listRecipeChoices(ownerId: string): Promise<RecipeChoiceDto[]> {
  const rows = await prisma.recipe.findMany({
    where: { ownerId, deletedAt: null, status: { not: "ARCHIVED" } },
    select: { id: true, title: true, categoryId: true },
  });

  return rows.sort((a, b) => a.title.localeCompare(b.title, "he"));
}

export async function createRecipe(
  ownerId: string,
  values: RecipeFormValues,
  options: { id?: string } = {},
): Promise<string> {
  const categoryId = await resolveCategoryId(ownerId, values);
  const image = await imageForCreate(values);

  const recipe = await prisma.recipe.create({
    data: {
      // Imports pre-allocate the future recipe id as the ImportJob id (the bot API returns that id
      // before the draft exists); manual/pasted recipes keep the default cuid.
      ...(options.id ? { id: options.id } : {}),
      ownerId,
      ...toScalars(values),
      ...(image ? { imageData: image.data, imageMimeType: image.mimeType } : {}),
      categoryId,
      ingredients: { create: values.ingredients.map(toIngredientRow) },
      steps: { create: values.steps.map(toStepRow) },
      ...(values.sourceUrl ? { sources: { create: [toSourceRow(values.sourceUrl)] } } : {}),
    },
    select: { id: true },
  });

  return recipe.id;
}

export async function updateRecipe(
  ownerId: string,
  id: string,
  values: RecipeFormValues,
): Promise<void> {
  const existing = await prisma.recipe.findFirst({
    where: { id, ownerId, deletedAt: null },
    select: { id: true, sources: { select: { sourceUrl: true } } },
  });

  if (!existing) throw new Error("RECIPE_NOT_FOUND");

  const knownUrls = new Set(existing.sources.map((source) => source.sourceUrl));
  const shouldAddSource = values.sourceUrl !== "" && !knownUrls.has(values.sourceUrl);
  const categoryId = await resolveCategoryId(ownerId, values);
  const imageChange = await imageChangeForUpdate(values);

  await prisma.$transaction([
    prisma.recipe.update({
      where: { id },
      data: { ...toScalars(values), categoryId, ...imageChange },
    }),
    prisma.ingredient.deleteMany({ where: { recipeId: id } }),
    prisma.instructionStep.deleteMany({ where: { recipeId: id } }),
    ...(values.ingredients.length > 0
      ? [
          prisma.ingredient.createMany({
            data: values.ingredients.map((ingredient, index) => ({
              recipeId: id,
              ...toIngredientRow(ingredient, index),
            })),
          }),
        ]
      : []),
    ...(values.steps.length > 0
      ? [
          prisma.instructionStep.createMany({
            data: values.steps.map((step, index) => ({
              recipeId: id,
              ...toStepRow(step, index),
            })),
          }),
        ]
      : []),
    ...(shouldAddSource
      ? [prisma.recipeSource.create({ data: { recipeId: id, ...toSourceRow(values.sourceUrl) } })]
      : []),
  ]);
}

/** Star / unstar a recipe. Scoped by owner, so it is a no-op for someone else's recipe. */
export async function setRecipeFavorite(
  ownerId: string,
  id: string,
  isFavorite: boolean,
): Promise<boolean> {
  const result = await prisma.recipe.updateMany({
    where: { id, ownerId, deletedAt: null },
    data: { isFavorite },
  });
  return result.count > 0;
}

/**
 * Confirms a draft: DRAFT/NEEDS_REVIEW -> READY. This is what "saving = I checked it" means.
 * Recipes that are already READY or ARCHIVED are left untouched (returns false).
 */
export async function approveRecipe(ownerId: string, id: string): Promise<boolean> {
  const result = await prisma.recipe.updateMany({
    where: { id, ownerId, deletedAt: null, status: { in: ["DRAFT", "NEEDS_REVIEW"] } },
    data: { status: "READY" },
  });
  return result.count > 0;
}

/** Moves a recipe to the trash. Reversible until the retention window ends. */
export async function trashRecipe(ownerId: string, id: string): Promise<boolean> {
  const result = await prisma.recipe.updateMany({
    where: { id, ownerId, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  return result.count > 0;
}

export async function restoreRecipe(ownerId: string, id: string): Promise<boolean> {
  const result = await prisma.recipe.updateMany({
    where: { id, ownerId, deletedAt: { not: null } },
    data: { deletedAt: null },
  });
  return result.count > 0;
}

/** Permanently deletes a recipe that is already in the trash. */
export async function purgeRecipe(ownerId: string, id: string): Promise<boolean> {
  const result = await prisma.recipe.deleteMany({
    where: { id, ownerId, deletedAt: { not: null } },
  });
  return result.count > 0;
}

/**
 * Deletes every trashed recipe whose retention window has passed. Called by the worker loop and
 * opportunistically when the trash page is opened, so purging happens even without the worker.
 */
export async function purgeExpiredTrash(now: Date = new Date()): Promise<number> {
  const result = await prisma.recipe.deleteMany({
    where: { deletedAt: { not: null, lt: purgeCutoff(now) } },
  });
  return result.count;
}

export async function listTrashedRecipes(ownerId: string): Promise<RecipeSummaryDto[]> {
  const rows = await prisma.recipe.findMany({
    where: { ownerId, deletedAt: { not: null } },
    select: listSelect,
    orderBy: { deletedAt: "desc" },
  });

  return rows.map(toSummary);
}

export async function countTrashedRecipes(ownerId: string): Promise<number> {
  return prisma.recipe.count({ where: { ownerId, deletedAt: { not: null } } });
}

export async function deleteRecipe(ownerId: string, id: string): Promise<boolean> {
  const result = await prisma.recipe.deleteMany({ where: { id, ownerId } });
  return result.count > 0;
}

export async function addCookingAttempt(
  ownerId: string,
  recipeId: string,
  values: CookingAttemptFormValues,
  cookedAt: Date,
): Promise<void> {
  const recipe = await prisma.recipe.findFirst({
    where: { id: recipeId, ownerId, deletedAt: null },
    select: { id: true },
  });

  if (!recipe) throw new Error("RECIPE_NOT_FOUND");

  await prisma.cookingAttempt.create({
    data: {
      recipeId,
      ownerId,
      cookedAt,
      outcome: values.outcome,
      rating: values.rating === "" ? null : Number(values.rating),
      notes: values.notes === "" ? null : values.notes,
      changesMade: values.changesMade === "" ? null : values.changesMade,
    },
  });
}

function toSummary(row: ListRow): RecipeSummaryDto {
  return {
    id: row.id,
    title: row.title,
    ownerId: row.ownerId,
    ownerName: row.owner.displayName,
    isFavorite: row.isFavorite,
    category: row.category ? { id: row.category.id, name: row.category.name } : null,
    description: row.description,
    status: row.status,
    difficulty: row.difficulty,
    prepTimeMinutes: row.prepTimeMinutes,
    cookTimeMinutes: row.cookTimeMinutes,
    totalTimeMinutes: row.totalTimeMinutes,
    servings: row.servings?.toString() ?? null,
    servingsText: row.servingsText,
    ingredientCount: row._count.ingredients,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    sourceUrl: row.sources[0]?.sourceUrl ?? null,
    sourcePlatform: row.sources[0]?.platform ?? null,
    imageUrl: row.imageMimeType ? recipeImageUrl(row.id, row.updatedAt) : null,
    ...summarizeAttempts(row.cookingAttempts),
  };
}

function toDetail(row: DetailRow): RecipeDetailDto {
  return {
    id: row.id,
    title: row.title,
    ownerId: row.ownerId,
    ownerName: row.owner.displayName,
    isFavorite: row.isFavorite,
    category: row.category ? { id: row.category.id, name: row.category.name } : null,
    description: row.description,
    language: row.language,
    status: row.status,
    difficulty: row.difficulty,
    prepTimeMinutes: row.prepTimeMinutes,
    cookTimeMinutes: row.cookTimeMinutes,
    totalTimeMinutes: row.totalTimeMinutes,
    servings: row.servings?.toString() ?? null,
    servingsText: row.servingsText,
    notes: row.notes,
    ingredientCount: row.ingredients.length,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    sourceUrl: row.sources[0]?.sourceUrl ?? null,
    sourcePlatform: row.sources[0]?.platform ?? null,
    imageUrl: row.imageMimeType ? recipeImageUrl(row.id, row.updatedAt) : null,
    ingredients: row.ingredients.map((ingredient) => ({
      id: ingredient.id,
      position: ingredient.position,
      name: ingredient.name,
      quantity: ingredient.quantity?.toString() ?? null,
      unit: ingredient.unit,
      originalQuantityText: ingredient.originalQuantityText,
      notes: ingredient.notes,
      isOptional: ingredient.isOptional,
      confidence: ingredient.confidence,
    })),
    steps: row.steps.map((step) => ({
      id: step.id,
      position: step.position,
      text: step.text,
      durationMinutes: step.durationMinutes,
      temperatureValue: step.temperatureValue?.toString() ?? null,
      temperatureUnit: step.temperatureUnit,
      notes: step.notes,
    })),
    sources: row.sources.map((source) => ({
      id: source.id,
      platform: source.platform,
      sourceUrl: source.sourceUrl,
      externalId: source.externalId,
      sourceType: source.sourceType,
      accessStatus: source.accessStatus,
      sourceTitle: source.sourceTitle,
      sourceAuthor: source.sourceAuthor,
      retrievedAt: source.retrievedAt.toISOString(),
    })),
    attempts: row.cookingAttempts.map((attempt) => ({
      id: attempt.id,
      cookedAt: attempt.cookedAt.toISOString(),
      outcome: attempt.outcome,
      rating: attempt.rating,
      notes: attempt.notes,
      changesMade: attempt.changesMade,
    })),
    ...summarizeAttempts(row.cookingAttempts),
  };
}

/**
 * Turns the form's folder fields into a category id scoped to the owner:
 * - a typed new folder name creates it (or reuses the owner's folder with that name);
 * - an existing id is honored only when it really belongs to the owner;
 * - anything else means "uncategorized" (null), never a dangling foreign key.
 */
async function resolveCategoryId(ownerId: string, values: RecipeFormValues): Promise<string | null> {
  const newName = values.newCategoryName.trim();
  if (newName !== "") return findOrCreateCategoryId(ownerId, newName);

  const categoryId = values.categoryId.trim();
  if (categoryId === "") return null;

  return (await categoryAccessibleForUser(ownerId, categoryId)) ? categoryId : null;
}

type RecipeScalars = {
  title: string;
  description: string | null;
  language: string;
  status: RecipeStatus;
  prepTimeMinutes: number | null;
  cookTimeMinutes: number | null;
  totalTimeMinutes: number | null;
  servings: string | null;
  servingsText: string | null;
  difficulty: Difficulty | null;
  notes: string | null;
};

/** A newly submitted picture for create, normalized; null when the recipe has none. */
async function imageForCreate(values: RecipeFormValues): Promise<NormalizedRecipeImage | null> {
  if (values.imageData.trim() === "") return null;
  return normalizeRecipeImageDataUrl(values.imageData);
}

/**
 * Picture columns changed by an edit: a new upload replaces the image, the explicit remove
 * flag clears it, and an empty field without the flag leaves the existing picture untouched.
 */
async function imageChangeForUpdate(
  values: RecipeFormValues,
): Promise<Partial<Pick<Prisma.RecipeUpdateInput, "imageData" | "imageMimeType">>> {
  if (values.imageData.trim() !== "") {
    const image = await normalizeRecipeImageDataUrl(values.imageData);
    return { imageData: image.data, imageMimeType: image.mimeType };
  }
  if (values.removeImage) {
    return { imageData: null, imageMimeType: null };
  }
  return {};
}

function toScalars(values: RecipeFormValues): RecipeScalars {
  const servings = parseQuantity(values.servings);

  return {
    title: values.title,
    description: values.description === "" ? null : values.description,
    language: values.language === "" ? "he" : values.language,
    status: values.status,
    prepTimeMinutes: toNullableInt(values.prepTime),
    cookTimeMinutes: toNullableInt(values.cookTime),
    totalTimeMinutes: toNullableInt(values.totalTime),
    servings: servings.quantity === null ? null : servings.quantity.toString(),
    servingsText: servings.originalQuantityText,
    difficulty: values.difficulty === "" ? null : values.difficulty,
    notes: values.notes === "" ? null : values.notes,
  };
}

export function toIngredientRow(
  ingredient: RecipeFormValues["ingredients"][number],
  position: number,
): Omit<Prisma.IngredientCreateManyInput, "recipeId"> {
  const quantity = parseQuantity(ingredient.quantity);

  return {
    position,
    name: ingredient.name,
    quantity: quantity.quantity === null ? null : quantity.quantity.toString(),
    unit: ingredient.unit === "" ? null : ingredient.unit,
    originalQuantityText: quantity.originalQuantityText,
    notes: ingredient.notes === "" ? null : ingredient.notes,
    isOptional: ingredient.isOptional,
    confidence: (ingredient.confidence ?? null) as ConfidenceValue | null,
  };
}

export function toStepRow(
  step: RecipeFormValues["steps"][number],
  position: number,
): Omit<Prisma.InstructionStepCreateManyInput, "recipeId"> {
  const temperature = step.temperatureValue.trim();

  return {
    position,
    text: step.text,
    durationMinutes: toNullableInt(step.durationMinutes),
    temperatureValue: temperature === "" ? null : temperature.replace(",", "."),
    temperatureUnit: step.temperatureUnit === "" ? null : step.temperatureUnit,
    notes: step.notes === "" ? null : step.notes,
  };
}

export function toSourceRow(sourceUrl: string): {
  platform: string;
  sourceUrl: string;
  sourceType: SourceType;
  accessStatus: AccessStatus;
} {
  return {
    platform: platformFromUrl(sourceUrl),
    sourceUrl,
    sourceType: "RECIPE_WEBPAGE",
    accessStatus: "SUCCESS",
  };
}

/** `https://www.example.com/a` -> `example.com`. Falls back to `manual`. */
export function platformFromUrl(sourceUrl: string): string {
  if (!isHttpUrl(sourceUrl)) return "manual";
  try {
    const host = new URL(sourceUrl).hostname.toLowerCase();
    return host.startsWith("www.") ? host.slice(4) : host;
  } catch {
    return "manual";
  }
}

export function toNullableInt(value: string): number | null {
  const text = value.trim();
  if (text === "") return null;
  const parsed = Number(text);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}
