import { NextResponse } from "next/server";

import { ALL_CATEGORIES_FILTER, UNCATEGORIZED_FILTER } from "@/lib/categories";
import { LIBRARY_DEFAULT_PAGE_SIZE } from "@/lib/library-pagination";
import { apiError, botAuthErrorResponse, readUserId, requireBotOwner } from "@/server/bot-api/http";
import { botRecipeListQuerySchema } from "@/server/bot-api/schemas";
import { listBotRecipes } from "@/server/bot-api/service";
import type { LibraryQuery } from "@/server/recipes/schema";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/**
 * GET /api/bots/recipes — search/filter the owner's library.
 *
 * Query: userId (required), q (title / ingredient / folder name), folder (folder id, `all`,
 * `none`), favorites=1, outcome=all|successful|unsuccessful|notTried, sort=newest|title|
 * recentlyCooked|favorites, page, pageSize (1..100). Selecting a folder includes its accessible
 * subfolders, exactly like the website library.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const authError = botAuthErrorResponse(request);
  if (authError) return authError;

  const params = Object.fromEntries(new URL(request.url).searchParams);
  const parsed = botRecipeListQuerySchema.safeParse(params);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "Invalid recipe search.",
    );
  }

  const owner = await requireBotOwner(readUserId(request));
  if (!owner.ok) return owner.response;

  const folder = parsed.data.folderId ?? parsed.data.folder ?? ALL_CATEGORIES_FILTER;
  const query: LibraryQuery = {
    q: parsed.data.q ?? "",
    outcome: parsed.data.outcome ?? "all",
    sort: parsed.data.sort ?? "newest",
    favorites: parsed.data.favorites ?? false,
    category:
      folder === "" || folder === ALL_CATEGORIES_FILTER
        ? ALL_CATEGORIES_FILTER
        : folder === UNCATEGORIZED_FILTER
          ? UNCATEGORIZED_FILTER
          : folder,
    page: parsed.data.page ?? 1,
    pageSize: parsed.data.pageSize ?? LIBRARY_DEFAULT_PAGE_SIZE,
  };

  const result = await listBotRecipes(owner.userId, query);
  return NextResponse.json(result, { status: 200, headers: NO_STORE });
}
