import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";
import { createCategory } from "@/server/categories/service";
import { getRecipe } from "@/server/recipes/service";

import { GET as listRecipesRoute } from "./route";
import {
  DELETE as deleteRecipeRoute,
  GET as getRecipeRoute,
  PATCH as patchRecipeRoute,
} from "./[id]/route";
import { POST as approveRecipeRoute } from "./[id]/approve/route";
import { POST as restoreRecipeRoute } from "./[id]/restore/route";
import { POST as cookRecipeRoute } from "./[id]/cook/route";

const TOKEN = "test-bot-token-0123456789abcdef";
const originalToken = process.env.BOT_API_TOKEN;

const jsonHeaders = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" };

function routeContext(id: string) {
  return { params: Promise.resolve({ id }) };
}

async function resetDatabase(): Promise<void> {
  await prisma.botImportEvent.deleteMany();
  await prisma.botImportRequest.deleteMany();
  await prisma.botSession.deleteMany();
  await prisma.botLinkCode.deleteMany();
  await prisma.botChat.deleteMany();
  await prisma.shoppingListItem.deleteMany();
  await prisma.shoppingList.deleteMany();
  await prisma.cookingAttempt.deleteMany();
  await prisma.ingredient.deleteMany();
  await prisma.instructionStep.deleteMany();
  await prisma.recipeSource.deleteMany();
  await prisma.conversationCandidate.deleteMany();
  await prisma.conversationImport.deleteMany();
  await prisma.aiUsageEvent.deleteMany();
  await prisma.importJob.deleteMany();
  await prisma.categoryShare.deleteMany();
  await prisma.recipe.deleteMany();
  await prisma.recipeCategory.deleteMany();
  await prisma.activityLog.deleteMany();
  await prisma.user.deleteMany();
}

async function createUser(username = "meital"): Promise<string> {
  const user = await prisma.user.create({
    data: {
      username,
      email: `${username}@example.com`,
      displayName: username,
      passwordHash: "scrypt$test",
    },
    select: { id: true },
  });
  return user.id;
}

async function createRecipe(
  ownerId: string,
  title: string,
  options: {
    status?: "DRAFT" | "NEEDS_REVIEW" | "READY" | "ARCHIVED";
    categoryId?: string | null;
    ingredients?: Array<{ name: string; quantity?: string; unit?: string }>;
    steps?: string[];
    deletedAt?: Date | null;
  } = {},
): Promise<string> {
  const recipe = await prisma.recipe.create({
    data: {
      ownerId,
      title,
      status: options.status ?? "READY",
      categoryId: options.categoryId ?? null,
      deletedAt: options.deletedAt ?? null,
      ingredients: {
        create: (options.ingredients ?? [{ name: "קמח" }]).map((ingredient, index) => ({
          position: index,
          name: ingredient.name,
          quantity: ingredient.quantity ?? null,
          unit: ingredient.unit ?? null,
        })),
      },
      steps: {
        create: (options.steps ?? ["לערבב ולאפות"]).map((text, index) => ({
          position: index,
          text,
        })),
      },
    },
    select: { id: true },
  });
  return recipe.id;
}

function getList(path: string): Request {
  return new Request(`http://localhost${path}`, {
    headers: { authorization: `Bearer ${TOKEN}` },
  });
}

beforeEach(async () => {
  process.env.BOT_API_TOKEN = TOKEN;
  await resetDatabase();
});

afterEach(() => {
  if (originalToken === undefined) delete process.env.BOT_API_TOKEN;
  else process.env.BOT_API_TOKEN = originalToken;
});

describe("GET /api/bots/recipes", () => {
  it("requires a token and an owner id", async () => {
    const unauthenticated = await listRecipesRoute(
      new Request("http://localhost/api/bots/recipes"),
    );
    expect(unauthenticated.status).toBe(401);

    const noUser = await listRecipesRoute(getList("/api/bots/recipes"));
    expect(noUser.status).toBe(400);

    const unknown = await listRecipesRoute(getList("/api/bots/recipes?userId=missing"));
    expect(unknown.status).toBe(404);
  });

  it("searches and filters by folder, including nested folders", async () => {
    const ownerId = await createUser();
    const cakes = await createCategory(ownerId, "עוגות");
    const nested = await createCategory(ownerId, "עוגות גבינה", cakes.id);

    const cakeId = await createRecipe(ownerId, "עוגת שוקולד", {
      categoryId: cakes.id,
      ingredients: [{ name: "קמח" }, { name: "שוקולד" }],
    });
    const nestedId = await createRecipe(ownerId, "עוגת גבינה", {
      categoryId: nested.id,
      ingredients: [{ name: "גבינה" }],
    });
    const soupId = await createRecipe(ownerId, "מרק ירקות", {
      ingredients: [{ name: "גזר" }],
    });

    const search = await listRecipesRoute(
      getList(`/api/bots/recipes?userId=${ownerId}&q=שוקולד`),
    );
    expect(search.status).toBe(200);
    const searchBody = (await search.json()) as {
      items: Array<Record<string, unknown>>;
      total: number;
    };
    expect(searchBody.items.map((item) => item.id)).toEqual([cakeId]);
    expect(searchBody.items[0]).toHaveProperty("folder");
    expect(searchBody.items[0]).not.toHaveProperty("category");

    const folderView = await listRecipesRoute(
      getList(`/api/bots/recipes?userId=${ownerId}&folder=${cakes.id}`),
    );
    const folderBody = (await folderView.json()) as { items: Array<{ id: string }> };
    expect(folderBody.items.map((item) => item.id).sort()).toEqual([cakeId, nestedId].sort());

    const unfiled = await listRecipesRoute(
      getList(`/api/bots/recipes?userId=${ownerId}&folder=none`),
    );
    const unfiledBody = (await unfiled.json()) as { items: Array<{ id: string }> };
    expect(unfiledBody.items.map((item) => item.id)).toEqual([soupId]);
  });
});

describe("GET /api/bots/recipes/:id", () => {
  it("requires the owner scope", async () => {
    const ownerId = await createUser();
    const recipeId = await createRecipe(ownerId, "עוגה");

    const missingUser = await getRecipeRoute(
      new Request(`http://localhost/api/bots/recipes/${recipeId}`, {
        headers: { authorization: `Bearer ${TOKEN}` },
      }),
      routeContext(recipeId),
    );
    expect(missingUser.status).toBe(400);

    const ok = await getRecipeRoute(
      getList(`/api/bots/recipes/${recipeId}?userId=${ownerId}`),
      routeContext(recipeId),
    );
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { recipe: Record<string, unknown> };
    expect(body.recipe).toHaveProperty("folder");
    expect(body.recipe).not.toHaveProperty("category");
  });
});

describe("PATCH /api/bots/recipes/:id", () => {
  it("applies a partial edit and keeps omitted fields", async () => {
    const ownerId = await createUser();
    const recipeId = await createRecipe(ownerId, "עוגה", {
      status: "NEEDS_REVIEW",
      ingredients: [{ name: "קמח", quantity: "2", unit: "כוס" }],
      steps: ["לערבב"],
    });

    const response = await patchRecipeRoute(
      new Request(`http://localhost/api/bots/recipes/${recipeId}`, {
        method: "PATCH",
        headers: jsonHeaders,
        body: JSON.stringify({
          userId: ownerId,
          title: "עוגת תפוזים",
          prepTimeMinutes: 15,
          servings: 4,
          favorite: true,
          folderName: "קינוחים",
          ingredients: [
            { name: "קמח", quantity: 3, unit: "כוס" },
            { name: "תפוז", quantity: 1 },
          ],
          steps: [{ text: "לאפות", durationMinutes: 30, temperatureValue: 180, temperatureUnit: "C" }],
        }),
      }),
      routeContext(recipeId),
    );
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      recipe: {
        title: string;
        prepTimeMinutes: number;
        servings: string;
        isFavorite: boolean;
        status: string;
        folder: { name: string } | null;
        ingredients: Array<{ name: string; quantity: string | null }>;
        steps: Array<{ text: string; durationMinutes: number | null }>;
      };
    };
    expect(body.recipe.title).toBe("עוגת תפוזים");
    expect(body.recipe.prepTimeMinutes).toBe(15);
    expect(body.recipe.servings).toBe("4");
    expect(body.recipe.isFavorite).toBe(true);
    expect(body.recipe.status).toBe("NEEDS_REVIEW");
    expect(body.recipe.folder?.name).toBe("קינוחים");
    expect(body.recipe.ingredients).toHaveLength(2);
    expect(body.recipe.ingredients[0]).toMatchObject({ name: "קמח", quantity: "3" });
    expect(body.recipe.steps[0]).toMatchObject({ text: "לאפות", durationMinutes: 30 });
  });

  it("sets and clears the optional dish photo", async () => {
    const ownerId = await createUser();
    const recipeId = await createRecipe(ownerId, "עוגה");
    const png = await sharp({
      create: { width: 800, height: 600, channels: 3, background: { r: 200, g: 100, b: 50 } },
    })
      .png()
      .toBuffer();
    const image = `data:image/png;base64,${png.toString("base64")}`;

    const set = await patchRecipeRoute(
      new Request(`http://localhost/api/bots/recipes/${recipeId}`, {
        method: "PATCH",
        headers: jsonHeaders,
        body: JSON.stringify({ userId: ownerId, image }),
      }),
      routeContext(recipeId),
    );
    expect(set.status).toBe(200);
    const setBody = (await set.json()) as { recipe: { imageUrl: string | null } };
    expect(setBody.recipe.imageUrl).toContain(`/api/recipes/${recipeId}/image`);
    const stored = await prisma.recipe.findUniqueOrThrow({
      where: { id: recipeId },
      select: { imageMimeType: true, imageData: true },
    });
    expect(stored.imageMimeType).toBe("image/jpeg");
    expect(stored.imageData?.byteLength ?? 0).toBeGreaterThan(0);

    // Omitting the field keeps the picture; null removes it.
    const untouched = await patchRecipeRoute(
      new Request(`http://localhost/api/bots/recipes/${recipeId}`, {
        method: "PATCH",
        headers: jsonHeaders,
        body: JSON.stringify({ userId: ownerId, title: "עוגה חדשה" }),
      }),
      routeContext(recipeId),
    );
    expect(((await untouched.json()) as { recipe: { imageUrl: string | null } }).recipe.imageUrl).not.toBeNull();

    const cleared = await patchRecipeRoute(
      new Request(`http://localhost/api/bots/recipes/${recipeId}`, {
        method: "PATCH",
        headers: jsonHeaders,
        body: JSON.stringify({ userId: ownerId, image: null }),
      }),
      routeContext(recipeId),
    );
    expect(cleared.status).toBe(200);
    expect(((await cleared.json()) as { recipe: { imageUrl: string | null } }).recipe.imageUrl).toBeNull();
  });

  it("moves a recipe to an existing folder and unfiles with null", async () => {
    const ownerId = await createUser();
    const folder = await createCategory(ownerId, "מרקים");
    const recipeId = await createRecipe(ownerId, "מרק");

    const moved = await patchRecipeRoute(
      new Request(`http://localhost/api/bots/recipes/${recipeId}`, {
        method: "PATCH",
        headers: jsonHeaders,
        body: JSON.stringify({ userId: ownerId, folderId: folder.id }),
      }),
      routeContext(recipeId),
    );
    expect(moved.status).toBe(200);
    expect(((await moved.json()) as { recipe: { folder: { id: string } } }).recipe.folder.id).toBe(
      folder.id,
    );

    const unfiled = await patchRecipeRoute(
      new Request(`http://localhost/api/bots/recipes/${recipeId}`, {
        method: "PATCH",
        headers: jsonHeaders,
        body: JSON.stringify({ userId: ownerId, folderId: null }),
      }),
      routeContext(recipeId),
    );
    expect(unfiled.status).toBe(200);
    expect(((await unfiled.json()) as { recipe: { folder: null } }).recipe.folder).toBeNull();
  });

  it("rejects invalid values and other owners' recipes", async () => {
    const ownerId = await createUser();
    const otherId = await createUser("other");
    const recipeId = await createRecipe(ownerId, "עוגה");

    const invalid = await patchRecipeRoute(
      new Request(`http://localhost/api/bots/recipes/${recipeId}`, {
        method: "PATCH",
        headers: jsonHeaders,
        body: JSON.stringify({ userId: ownerId, prepTimeMinutes: "abc" }),
      }),
      routeContext(recipeId),
    );
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: { code: "INVALID_REQUEST" } });

    const foreign = await patchRecipeRoute(
      new Request(`http://localhost/api/bots/recipes/${recipeId}`, {
        method: "PATCH",
        headers: jsonHeaders,
        body: JSON.stringify({ userId: otherId, title: "גנוב" }),
      }),
      routeContext(recipeId),
    );
    expect(foreign.status).toBe(404);
  });
});

describe("recipe lifecycle endpoints", () => {
  it("approves, trashes, restores, and records cooking", async () => {
    const ownerId = await createUser();
    const recipeId = await createRecipe(ownerId, "עוגה", { status: "NEEDS_REVIEW" });

    const approved = await approveRecipeRoute(
      new Request(`http://localhost/api/bots/recipes/${recipeId}/approve?userId=${ownerId}`, {
        method: "POST",
        headers: { authorization: `Bearer ${TOKEN}` },
      }),
      routeContext(recipeId),
    );
    expect(approved.status).toBe(200);
    expect((await getRecipe(ownerId, recipeId))?.status).toBe("READY");

    const trashed = await deleteRecipeRoute(
      getList(`/api/bots/recipes/${recipeId}?userId=${ownerId}`),
      routeContext(recipeId),
    );
    expect(trashed.status).toBe(200);
    expect((await getRecipe(ownerId, recipeId))?.deletedAt).not.toBeNull();

    const hidden = await getRecipeRoute(
      getList(`/api/bots/recipes/${recipeId}?userId=${ownerId}`),
      routeContext(recipeId),
    );
    expect(hidden.status).toBe(404);

    const restored = await restoreRecipeRoute(
      new Request(`http://localhost/api/bots/recipes/${recipeId}/restore?userId=${ownerId}`, {
        method: "POST",
        headers: { authorization: `Bearer ${TOKEN}` },
      }),
      routeContext(recipeId),
    );
    expect(restored.status).toBe(200);
    expect((await getRecipe(ownerId, recipeId))?.deletedAt).toBeNull();

    const cooked = await cookRecipeRoute(
      new Request(`http://localhost/api/bots/recipes/${recipeId}/cook`, {
        method: "POST",
        headers: jsonHeaders,
        body: JSON.stringify({ userId: ownerId, rating: 5, outcome: "SUCCESSFUL" }),
      }),
      routeContext(recipeId),
    );
    expect(cooked.status).toBe(200);
    expect(await cooked.json()).toMatchObject({ recipeId, outcome: "SUCCESSFUL", rating: 5 });

    const attempts = await prisma.cookingAttempt.findMany({ where: { recipeId } });
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ outcome: "SUCCESSFUL", rating: 5 });
  });

  it("refuses another owner's recipe", async () => {
    const ownerId = await createUser();
    const otherId = await createUser("other");
    const recipeId = await createRecipe(ownerId, "עוגה");

    const approve = await approveRecipeRoute(
      new Request(`http://localhost/api/bots/recipes/${recipeId}/approve?userId=${otherId}`, {
        method: "POST",
        headers: { authorization: `Bearer ${TOKEN}` },
      }),
      routeContext(recipeId),
    );
    expect(approve.status).toBe(404);

    const trash = await deleteRecipeRoute(
      getList(`/api/bots/recipes/${recipeId}?userId=${otherId}`),
      routeContext(recipeId),
    );
    expect(trash.status).toBe(404);
  });
});
