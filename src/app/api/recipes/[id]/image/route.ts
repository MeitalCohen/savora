import { NextResponse } from "next/server";

import { getCurrentUser } from "@/server/auth/current-user";
import { getRecipeImage } from "@/server/recipes/service";

export const dynamic = "force-dynamic";

/**
 * GET /api/recipes/:id/image — the recipe's optional dish photo.
 *
 * The same access rule as the recipe page applies: the owner (including while it is in the
 * trash) and users with access to the folder it is filed in. `?v=<updatedAt>` versions the URL,
 * so the response can be cached aggressively without ever serving a stale picture after an edit.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const image = await getRecipeImage(user.id, id);
  if (!image) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(image.data), {
    status: 200,
    headers: {
      "content-type": image.mimeType,
      "content-length": String(image.data.byteLength),
      "cache-control": "private, max-age=31536000, immutable",
      "content-disposition": "inline",
    },
  });
}
