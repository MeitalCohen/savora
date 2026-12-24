import { NextResponse } from "next/server";

import {
  apiError,
  botAuthErrorResponse,
  readJsonBody,
  readUserId,
  requireBotOwner,
} from "@/server/bot-api/http";
import {
  botFolderCreateSchema,
  botFolderListQuerySchema,
} from "@/server/bot-api/schemas";
import { createBotFolder, listBotFolders } from "@/server/bot-api/service";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/** GET /api/bots/folders?userId=&q= — the owner's folders (own + shared), with recipe counts. */
export async function GET(request: Request): Promise<NextResponse> {
  const authError = botAuthErrorResponse(request);
  if (authError) return authError;

  const params = Object.fromEntries(new URL(request.url).searchParams);
  const parsed = botFolderListQuerySchema.safeParse(params);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "Invalid folder search.",
    );
  }

  const owner = await requireBotOwner(readUserId(request));
  if (!owner.ok) return owner.response;

  const folders = await listBotFolders(owner.userId, parsed.data.q ?? "");
  return NextResponse.json({ folders }, { status: 200, headers: NO_STORE });
}

/** POST /api/bots/folders — create a folder (body `{ userId, name, parentId? }`). */
export async function POST(request: Request): Promise<NextResponse> {
  const authError = botAuthErrorResponse(request);
  if (authError) return authError;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const owner = await requireBotOwner(readUserId(request, body.value));
  if (!owner.ok) return owner.response;

  const parsed = botFolderCreateSchema.safeParse(body.value);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "Invalid folder.",
    );
  }

  const result = await createBotFolder(
    owner.userId,
    parsed.data.name,
    parsed.data.parentId ?? null,
  );
  if (!result.ok) {
    if (result.reason === "name_taken") {
      return apiError(409, "FOLDER_NAME_TAKEN", "The user already has a folder with this name.");
    }
    return apiError(404, "FOLDER_NOT_FOUND", "No parent folder with this id for this user.");
  }

  return NextResponse.json({ folder: result.folder }, { status: 201, headers: NO_STORE });
}
