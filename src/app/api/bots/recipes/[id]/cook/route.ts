import { NextResponse } from "next/server";

import { parseDateInput } from "@/lib/dates";
import {
  apiError,
  botAuthErrorResponse,
  readOptionalJsonBody,
  readUserId,
  requireBotOwner,
} from "@/server/bot-api/http";
import { botCookingAttemptSchema } from "@/server/bot-api/schemas";
import { cookBotRecipe } from "@/server/bot-api/service";
import type { CookingAttemptFormValues } from "@/server/recipes/schema";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/**
 * POST /api/bots/recipes/:id/cook — record that the user cooked the recipe.
 *
 * Body (all optional except `userId`): outcome (default SUCCESSFUL), rating 1-5,
 * cookedAt (`YYYY-MM-DD` or ISO; defaults to now), notes, changesMade.
 */
export async function POST(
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

  const parsed = botCookingAttemptSchema.safeParse(body.value);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "Invalid cooking attempt.",
    );
  }

  const rating =
    parsed.data.rating === undefined || parsed.data.rating === null
      ? ""
      : String(parsed.data.rating).trim();
  if (rating !== "" && !/^[1-5]$/.test(rating)) {
    return apiError(400, "INVALID_REQUEST", "rating must be an integer from 1 to 5.");
  }

  const cookedAtText = parsed.data.cookedAt?.trim() ?? "";
  let cookedAt = new Date();
  if (cookedAtText !== "") {
    const dateOnly = parseDateInput(cookedAtText);
    const candidate = dateOnly ?? new Date(cookedAtText);
    if (Number.isNaN(candidate.getTime())) {
      return apiError(
        400,
        "INVALID_REQUEST",
        "cookedAt must be YYYY-MM-DD or an ISO date string.",
      );
    }
    cookedAt = candidate;
  }

  const values: CookingAttemptFormValues = {
    outcome: parsed.data.outcome ?? "SUCCESSFUL",
    rating,
    cookedAt: cookedAtText,
    notes: parsed.data.notes ?? "",
    changesMade: parsed.data.changesMade ?? "",
  };

  const result = await cookBotRecipe(owner.userId, recipeId, values, cookedAt);
  if (!result.ok) {
    return apiError(404, "RECIPE_NOT_FOUND", "No recipe with this id for this user.");
  }

  return NextResponse.json(
    {
      recipeId,
      cookedAt: result.cookedAt,
      outcome: result.outcome,
      rating: result.rating,
    },
    { status: 200, headers: NO_STORE },
  );
}
