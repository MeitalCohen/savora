import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import { ALL_CATEGORIES_FILTER, UNCATEGORIZED_FILTER } from "@/lib/categories";
import { parseDateInput } from "@/lib/dates";
import { LIBRARY_DEFAULT_PAGE_SIZE } from "@/lib/library-pagination";
import {
  botCookingAttemptSchema,
  botRecipeUpdateSchema,
} from "@/server/bot-api/schemas";
import {
  approveBotRecipe,
  cookBotRecipe,
  getBotImportState,
  getBotRecipe,
  listBotRecipes,
  restoreBotRecipe,
  trashBotRecipe,
  updateBotRecipe,
  type BotImportState,
  type BotRecipeResponse,
} from "@/server/bot-api/service";
import { importPastedRecipe } from "@/server/import/pasted";
import { processImportJob } from "@/server/import/pipeline";
import { submitImport } from "@/server/import/service";
import { maintenanceStaleAfterMs } from "@/server/maintenance/service";
import {
  OUTCOME_FILTERS,
  SORT_OPTIONS,
  recipeImageDataUrlSchema,
  type CookingAttemptFormValues,
  type LibraryQuery,
} from "@/server/recipes/schema";

/**
 * Recipe tools exposed over MCP.
 *
 * Every tool wraps the same owner-scoped bot-api operations the HTTP bot API uses, so folder
 * terminology, validation, trash/restore semantics, and activity logging stay identical. The
 * calling user comes from the server's `MCP_USER_ID` configuration rather than a tool argument;
 * MCP requests do not carry a chat identity to resolve.
 */

/** How long `import_recipe` waits for the background import before returning a pending status. */
export const DEFAULT_IMPORT_WAIT_SECONDS = 20;
export const MAX_IMPORT_WAIT_SECONDS = 60;
const IMPORT_POLL_INTERVAL_MS = 1_000;

export type McpServerDeps = {
  /** Savora user whose library every tool is scoped to. */
  userId: string;
  /** Public site base URL used for recipe links (`APP_BASE_URL`, or the request origin). */
  baseUrl: string;
  /**
   * Schedules background work after the HTTP response (Next's `after`). Injectable so unit
   * tests outside a Next.js request scope can run the task directly.
   */
  scheduleBackground: (task: () => Promise<void>) => void;
};

function jsonResult(payload: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(payload) }] };
}

function errorResult(
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
): CallToolResult {
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify({ error: { code, message, ...extra } }) }],
  };
}

const recipeIdField = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .describe("The recipe id returned by search_recipes or import_recipe.");

const searchRecipesInput = z.object({
  query: z
    .string()
    .trim()
    .max(200)
    .optional()
    .describe(
      "Free-text search across recipe titles, ingredient names, and folder names. Omit to list all recipes.",
    ),
  folder: z
    .string()
    .trim()
    .max(100)
    .optional()
    .describe(
      "Folder id, 'all' (default), or 'none' for recipes not in a folder. A folder includes its accessible subfolders.",
    ),
  favorites: z.boolean().optional().describe("Only favorites when true."),
  outcome: z
    .enum(OUTCOME_FILTERS)
    .optional()
    .describe("Filter by cooking outcome: all, successful, unsuccessful, or notTried."),
  sort: z
    .enum(SORT_OPTIONS)
    .optional()
    .describe("Sort order: newest (default), recentlyCooked, title, or favorites."),
  page: z.coerce.number().int().min(1).optional().describe("1-based page number."),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe("Results per page (1-100, default 24)."),
});

const importRecipeInput = z.object({
  url: z
    .string()
    .trim()
    .min(1)
    .max(2048)
    .optional()
    .describe(
      "Public http(s) URL of a recipe page or social media post/reel to import. Send exactly one of `url` or `text`.",
    ),
  text: z
    .string()
    .trim()
    .min(1)
    .max(20_000)
    .optional()
    .describe(
      "Full recipe text (ingredients and steps) to save without fetching anything. Use when the user pastes or dictates a recipe instead of giving a link. Send exactly one of `url` or `text`; the text must be at least 20 characters and is parsed with the same deterministic parser as the website's paste box.",
    ),
  sourceUrl: z
    .string()
    .trim()
    .max(2048)
    .optional()
    .describe(
      "Optional public http(s) URL where the pasted text came from. Recorded as the recipe's source for `text` imports; ignored for `url` imports, where the URL itself is the source.",
    ),
  image: recipeImageDataUrlSchema
    .nullable()
    .optional()
    .describe(
      "Optional dish photo for `text` imports, as a base64 data URL (data:image/jpeg;base64,…). It is resized to JPEG before saving. Only valid with `text`; `url` imports use the page's own photo when available.",
    ),
  waitSeconds: z.coerce
    .number()
    .int()
    .min(0)
    .max(MAX_IMPORT_WAIT_SECONDS)
    .optional()
    .describe(
      `Optional time to wait for the import to finish (0-${MAX_IMPORT_WAIT_SECONDS}, default ${DEFAULT_IMPORT_WAIT_SECONDS}). If the import is still running after this window, the tool returns the recipeId and status; call get_recipe to check again. Use 0 to return immediately.`,
    ),
});

// Recipe update and cooking-attempt inputs reuse the bot API's validation/transformation schemas
// verbatim, extending them with the recipe id. The tool descriptions explain the available fields.
const updateRecipeInput = botRecipeUpdateSchema.extend({ recipeId: recipeIdField });
const recordCookInput = botCookingAttemptSchema.extend({ recipeId: recipeIdField });

function folderFilter(folder: string | undefined): string {
  const value = (folder ?? ALL_CATEGORIES_FILTER).trim();
  if (value === "" || value === ALL_CATEGORIES_FILTER) return ALL_CATEGORIES_FILTER;
  if (value === UNCATEGORIZED_FILTER) return UNCATEGORIZED_FILTER;
  return value;
}

export type ImportWaitOutcome =
  | { kind: "completed"; recipe: BotRecipeResponse }
  | { kind: "pending"; state: "queued" | "running" }
  | {
      kind: "failed";
      state: "failed" | "blocked";
      errorCode: string | null;
      errorMessage: string | null;
    }
  | { kind: "missing" };

/**
 * Polls a just-submitted import until the recipe is saved, the import fails, or the wait window
 * expires. Pure enough to unit test without a database by injecting the two readers.
 */
export async function waitForImportCompletion(params: {
  readRecipe: () => Promise<BotRecipeResponse | null>;
  readState: () => Promise<BotImportState | null>;
  timeoutMs: number;
  intervalMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<ImportWaitOutcome> {
  const now = params.now ?? Date.now;
  const intervalMs = params.intervalMs ?? IMPORT_POLL_INTERVAL_MS;
  const sleep =
    params.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const deadline = now() + Math.max(0, params.timeoutMs);

  for (;;) {
    const recipe = await params.readRecipe();
    if (recipe) return { kind: "completed", recipe };

    const state = await params.readState();
    if (state === null) return { kind: "missing" };
    if ("errorCode" in state) {
      return {
        kind: "failed",
        state: state.status,
        errorCode: state.errorCode,
        errorMessage: state.errorMessage,
      };
    }

    const remaining = deadline - now();
    if (remaining <= 0) return { kind: "pending", state: state.status };
    await sleep(Math.min(intervalMs, remaining));
  }
}

async function processImportSafely(recipeId: string): Promise<void> {
  try {
    await processImportJob(recipeId);
  } catch (error) {
    console.error(`[mcp] import job ${recipeId} failed outside the pipeline handler`, error);
  }
}

/**
 * Recovery path for a poll: unlike a fresh import, it may reclaim a RUNNING job whose handler
 * died. The pipeline's stale check keeps this from racing a live handler.
 */
async function recoverImportSafely(recipeId: string): Promise<void> {
  try {
    await processImportJob(recipeId, { allowStaleMs: maintenanceStaleAfterMs() });
  } catch (error) {
    console.error(`[mcp] import job ${recipeId} recovery failed`, error);
  }
}

type CookParseResult =
  | { ok: true; values: CookingAttemptFormValues; cookedAt: Date }
  | { ok: false; message: string };

function parseCookInput(input: z.infer<typeof botCookingAttemptSchema>): CookParseResult {
  const rating =
    input.rating === undefined || input.rating === null
      ? ""
      : String(input.rating).trim();
  if (rating !== "" && !/^[1-5]$/.test(rating)) {
    return { ok: false, message: "rating must be an integer from 1 to 5." };
  }

  const cookedAtText = input.cookedAt?.trim() ?? "";
  let cookedAt = new Date();
  if (cookedAtText !== "") {
    const dateOnly = parseDateInput(cookedAtText);
    const candidate = dateOnly ?? new Date(cookedAtText);
    if (Number.isNaN(candidate.getTime())) {
      return { ok: false, message: "cookedAt must be YYYY-MM-DD or an ISO date string." };
    }
    cookedAt = candidate;
  }

  return {
    ok: true,
    cookedAt,
    values: {
      outcome: input.outcome ?? "SUCCESSFUL",
      rating,
      cookedAt: cookedAtText,
      notes: input.notes ?? "",
      changesMade: input.changesMade ?? "",
    },
  };
}

export function registerRecipeTools(server: McpServer, deps: McpServerDeps): void {
  const { userId, baseUrl } = deps;

  server.registerTool(
    "search_recipes",
    {
      title: "Search recipes",
      description:
        "Search the user's Savora recipe library by title, ingredient, or folder name, or list all recipes. Returns matching recipe summaries (id, title, folder, status, favorite flag, times, servings, and a recipeUrl). Use this before get_recipe when the user refers to a recipe by name or ingredient.",
      inputSchema: searchRecipesInput,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (input) => {
      const query: LibraryQuery = {
        q: input.query ?? "",
        outcome: input.outcome ?? "all",
        sort: input.sort ?? "newest",
        favorites: input.favorites ?? false,
        category: folderFilter(input.folder),
        page: input.page ?? 1,
        pageSize: input.pageSize ?? LIBRARY_DEFAULT_PAGE_SIZE,
      };
      const result = await listBotRecipes(userId, query);
      return jsonResult({
        ...result,
        items: result.items.map((item) => ({
          ...item,
          recipeUrl: `${baseUrl}/recipes/${item.id}`,
        })),
      });
    },
  );

  server.registerTool(
    "get_recipe",
    {
      title: "Get recipe",
      description:
        "Return the full recipe (ingredients, steps, sources, times, notes, and source/site links) for a recipe id. If the id belongs to an import that is still running, returns the current status instead; call it again shortly. A failed import returns an IMPORT_FAILED error with details.",
      inputSchema: z.object({ recipeId: recipeIdField }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ recipeId }) => {
      const found = await getBotRecipe(recipeId, baseUrl, userId);
      if (found) return jsonResult(found);

      const state = await getBotImportState(recipeId, userId);
      if (state && (state.status === "queued" || state.status === "running")) {
        // Let a polling client also wake a job whose original background handler died.
        deps.scheduleBackground(() => recoverImportSafely(recipeId));
        return jsonResult({
          recipeId,
          status: state.status,
          message: "The import is still running. Call get_recipe again in a few seconds.",
        });
      }
      if (state && "errorCode" in state) {
        return errorResult("IMPORT_FAILED", "The import for this id did not produce a recipe.", {
          recipeId,
          status: state.status,
          errorCode: state.errorCode,
          errorMessage: state.errorMessage,
        });
      }

      return errorResult("RECIPE_NOT_FOUND", "No recipe with this id.");
    },
  );

  server.registerTool(
    "import_recipe",
    {
      title: "Import recipe from URL or text",
      description:
        "Add a recipe to the user's Savora library, either from a public http(s) URL (recipe webpage, Facebook reel/post, etc.) or from recipe text the user pasted or dictated. Send exactly one of `url` or `text`. For a URL: returns the pre-allocated recipeId, status, and recipeUrl, optionally waiting up to waitSeconds for the import to complete; otherwise call get_recipe with the recipeId to check progress. For text: saves the recipe immediately as a NEEDS_REVIEW draft and returns { status: \"completed\", recipe, links } with no polling needed; optional sourceUrl records where the text came from. Use text when the user gives the recipe in words (ingredients and steps) rather than a link.",
      inputSchema: importRecipeInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (input) => {
      const url = (input.url ?? "").trim();
      const text = (input.text ?? "").trim();
      if (url !== "" && text !== "") {
        return errorResult("INVALID_REQUEST", "Send exactly one of url or text, not both.");
      }
      if (url === "" && text === "") {
        return errorResult("INVALID_REQUEST", "Send one of url or text.");
      }
      if (url !== "" && input.image) {
        return errorResult("INVALID_REQUEST", "image is only supported with text imports.");
      }

      if (text !== "") {
        const result = await importPastedRecipe({
          ownerId: userId,
          text,
          sourceUrl: input.sourceUrl ?? "",
          image: input.image ?? "",
        });
        if (!result.ok) return errorResult("INVALID_REQUEST", result.message);

        const recipe = await getBotRecipe(result.recipeId, baseUrl, userId);
        if (!recipe) {
          return errorResult("RECIPE_NOT_FOUND", "The recipe was saved but could not be loaded.", {
            recipeId: result.recipeId,
          });
        }
        return jsonResult({ status: "completed", ...recipe });
      }

      const submitted = await submitImport({
        ownerId: userId,
        url,
        inputChannel: "BOT",
      });
      if (!submitted.ok) return errorResult(submitted.code, submitted.message);

      const recipeId = submitted.jobId;
      const recipeUrl = `${baseUrl}/recipes/${recipeId}`;
      const waitSeconds = input.waitSeconds ?? DEFAULT_IMPORT_WAIT_SECONDS;

      if (waitSeconds === 0) {
        deps.scheduleBackground(() => processImportSafely(recipeId));
        return jsonResult({
          recipeId,
          status: "queued",
          recipeUrl,
          message:
            "Import started. Call get_recipe with this recipeId to check when it is ready.",
        });
      }

      // Start the pipeline immediately so it can finish inside the wait window, and keep it alive
      // after the response if the window expires first (the worker still recovers the job).
      const processing = processImportSafely(recipeId);
      deps.scheduleBackground(() => processing);

      const outcome = await waitForImportCompletion({
        readRecipe: () => getBotRecipe(recipeId, baseUrl, userId),
        readState: () => getBotImportState(recipeId, userId),
        timeoutMs: waitSeconds * 1_000,
      });

      if (outcome.kind === "completed") {
        return jsonResult({ status: "completed", ...outcome.recipe });
      }
      if (outcome.kind === "failed") {
        return errorResult("IMPORT_FAILED", "The import did not produce a recipe.", {
          recipeId,
          status: outcome.state,
          errorCode: outcome.errorCode,
          errorMessage: outcome.errorMessage,
        });
      }
      if (outcome.kind === "missing") {
        return errorResult("IMPORT_NOT_FOUND", "The import could not be found.", { recipeId });
      }
      return jsonResult({
        recipeId,
        status: outcome.state,
        recipeUrl,
        message:
          "The import is still running. Call get_recipe with this recipeId to check again.",
      });
    },
  );

  server.registerTool(
    "update_recipe",
    {
      title: "Update recipe",
      description:
        "Partially edit an existing recipe. Only fields you send change; sending ingredients or steps replaces that whole array. Fields: title, description, status (DRAFT|NEEDS_REVIEW|READY|ARCHIVED), language, prepTimeMinutes, cookTimeMinutes, totalTimeMinutes, servings, difficulty (EASY|MEDIUM|HARD), notes, sourceUrl, image (base64 image data URL; null or empty removes the picture, omit to keep it), folderId (null unfiles), folderName (create/reuse a folder; wins over folderId), favorite (boolean), ingredients [{name, quantity?, unit?, notes?, isOptional?, confidence?}], steps [{text, durationMinutes?, temperatureValue?, temperatureUnit?, notes?}]. Call get_recipe first if you need the current arrays before replacing them.",
      inputSchema: updateRecipeInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (input) => {
      const { recipeId, ...patch } = input;
      const result = await updateBotRecipe(userId, recipeId, patch, baseUrl);
      if (!result.ok) {
        if (result.reason === "not_found") {
          return errorResult("RECIPE_NOT_FOUND", "No recipe with this id.");
        }
        return errorResult(
          "INVALID_REQUEST",
          result.issues[0]?.message ?? "Invalid recipe update.",
          { issues: result.issues },
        );
      }
      return jsonResult(result.recipe);
    },
  );

  server.registerTool(
    "approve_recipe",
    {
      title: "Approve recipe",
      description: "Confirm a draft or needs-review recipe as ready. Idempotent when already ready.",
      inputSchema: z.object({ recipeId: recipeIdField }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ recipeId }) => {
      const result = await approveBotRecipe(userId, recipeId);
      if (!result.ok) return errorResult("RECIPE_NOT_FOUND", "No recipe with this id.");
      return jsonResult({ recipeId, status: "ready" });
    },
  );

  server.registerTool(
    "record_cook",
    {
      title: "Record cooking a recipe",
      description:
        "Record that the user cooked a recipe (a cooking attempt). Optionally include outcome (SUCCESSFUL|UNSUCCESSFUL|MIXED|NOT_RATED, default SUCCESSFUL), rating (1-5), cookedAt (YYYY-MM-DD or ISO date, default now), notes, and changesMade.",
      inputSchema: recordCookInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (input) => {
      const { recipeId, ...attempt } = input;
      const parsed = parseCookInput(attempt);
      if (!parsed.ok) return errorResult("INVALID_REQUEST", parsed.message);

      const result = await cookBotRecipe(userId, recipeId, parsed.values, parsed.cookedAt);
      if (!result.ok) return errorResult("RECIPE_NOT_FOUND", "No recipe with this id.");
      return jsonResult({
        recipeId,
        cookedAt: result.cookedAt,
        outcome: result.outcome,
        rating: result.rating,
      });
    },
  );

  server.registerTool(
    "trash_recipe",
    {
      title: "Move recipe to trash",
      description:
        "Move a recipe to the trash. This is reversible with restore_recipe and is never a permanent delete. Idempotent when already trashed.",
      inputSchema: z.object({ recipeId: recipeIdField }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ recipeId }) => {
      const result = await trashBotRecipe(userId, recipeId);
      if (!result.ok) return errorResult("RECIPE_NOT_FOUND", "No recipe with this id.");
      return jsonResult({ recipeId, status: "trashed" });
    },
  );

  server.registerTool(
    "restore_recipe",
    {
      title: "Restore recipe from trash",
      description: "Restore a trashed recipe. Idempotent when the recipe is already live.",
      inputSchema: z.object({ recipeId: recipeIdField }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ recipeId }) => {
      const result = await restoreBotRecipe(userId, recipeId);
      if (!result.ok) return errorResult("RECIPE_NOT_FOUND", "No recipe with this id.");
      return jsonResult({ recipeId, status: "restored" });
    },
  );
}
