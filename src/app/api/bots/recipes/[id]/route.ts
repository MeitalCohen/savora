import { after, NextResponse } from "next/server";

import {
  apiError,
  appBaseUrl,
  botAuthErrorResponse,
  readJsonBody,
  readOptionalJsonBody,
  readUserId,
  requireBotOwner,
} from "@/server/bot-api/http";
import { botRecipeUpdateSchema } from "@/server/bot-api/schemas";
import {
  getBotImportState,
  getBotRecipe,
  trashBotRecipe,
  updateBotRecipe,
} from "@/server/bot-api/service";
import { recoverPendingImportJob } from "@/server/maintenance/service";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/**
 * GET /api/bots/recipes/:id — the whole recipe plus its origin link and site link.
 *
 * `userId` is required (query or body) so the shared token can only read the named owner's data.
 * Returns 202 while the import that owns this id is still queued/running, and 404 when the id
 * does not correspond to a recipe (including a failed import).
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const authError = botAuthErrorResponse(request);
  if (authError) return authError;

  const { id } = await context.params;
  const recipeId = id.trim();
  if (recipeId === "") return apiError(400, "INVALID_REQUEST", "recipeId is required.");

  const owner = await requireBotOwner(readUserId(request));
  if (!owner.ok) return owner.response;

  const found = await getBotRecipe(recipeId, appBaseUrl(request), owner.userId);
  if (found) {
    return NextResponse.json(found, { status: 200, headers: NO_STORE });
  }

  const state = await getBotImportState(recipeId, owner.userId);
  if (state && (state.status === "queued" || state.status === "running")) {
    // Polling clients also wake a job whose original background handler died.
    after(() => recoverPendingImportJob(recipeId));
    return NextResponse.json(
      { recipeId, status: state.status },
      { status: 202, headers: NO_STORE },
    );
  }

  if (state && "errorCode" in state) {
    return apiError(404, "RECIPE_NOT_FOUND", "The import for this id did not produce a recipe.", {
      status: state.status,
      errorCode: state.errorCode,
      errorMessage: state.errorMessage,
    });
  }

  return apiError(404, "RECIPE_NOT_FOUND", "No recipe with this id.");
}

/**
 * PATCH /api/bots/recipes/:id — partial edit.
 *
 * Only the fields present in the body change. `ingredients`/`steps`, when present, replace the
 * whole array. `folderId` moves the recipe to an existing folder (null unfiles it); `folderName`
 * creates or reuses a folder by name and wins over `folderId`. `favorite` toggles the star.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const authError = botAuthErrorResponse(request);
  if (authError) return authError;

  const { id } = await context.params;
  const recipeId = id.trim();
  if (recipeId === "") return apiError(400, "INVALID_REQUEST", "recipeId is required.");

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const owner = await requireBotOwner(readUserId(request, body.value));
  if (!owner.ok) return owner.response;

  const parsed = botRecipeUpdateSchema.safeParse(body.value);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "Invalid recipe update.",
      {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
    );
  }

  const result = await updateBotRecipe(
    owner.userId,
    recipeId,
    parsed.data,
    appBaseUrl(request),
  );
  if (!result.ok) {
    if (result.reason === "not_found") {
      return apiError(404, "RECIPE_NOT_FOUND", "No recipe with this id for this user.");
    }
    return apiError(400, "INVALID_REQUEST", result.issues[0]?.message ?? "Invalid recipe update.", {
      issues: result.issues,
    });
  }

  return NextResponse.json(result.recipe, { status: 200, headers: NO_STORE });
}

/** DELETE /api/bots/recipes/:id — move the recipe to the trash (reversible; never a hard delete). */
export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const authError = botAuthErrorResponse(request);
  if (authError) return authError;

  const { id } = await context.params;
  const recipeId = id.trim();
  if (recipeId === "") return apiError(400, "INVALID_REQUEST", "recipeId is required.");

  const body = await readOptionalJsonBody(request);
  if (!body.ok) return body.response;

  const owner = await requireBotOwner(readUserId(request, body.value));
  if (!owner.ok) return owner.response;

  const result = await trashBotRecipe(owner.userId, recipeId);
  if (!result.ok) {
    return apiError(404, "RECIPE_NOT_FOUND", "No recipe with this id for this user.");
  }

  return NextResponse.json(
    { recipeId, status: "trashed" },
    { status: 200, headers: NO_STORE },
  );
}
