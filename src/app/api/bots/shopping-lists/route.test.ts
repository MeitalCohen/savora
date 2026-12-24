import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import { GET as listShoppingListsRoute, POST as createShoppingListRoute } from "./route";
import {
  DELETE as deleteShoppingListRoute,
  GET as getShoppingListRoute,
  PATCH as renameShoppingListRoute,
} from "./[id]/route";
import { POST as addRecipeRoute } from "./[id]/recipes/route";
import { POST as addItemRoute } from "./[id]/items/route";
import {
  DELETE as deleteItemRoute,
  PATCH as updateItemRoute,
} from "./[id]/items/[itemId]/route";
import { POST as clearListRoute } from "./[id]/clear/route";

const TOKEN = "test-bot-token-0123456789abcdef";
const originalToken = process.env.BOT_API_TOKEN;
const jsonHeaders = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" };

function listContext(id: string) {
  return { params: Promise.resolve({ id }) };
}

function itemContext(id: string, itemId: string) {
  return { params: Promise.resolve({ id, itemId }) };
}

async function resetDatabase(): Promise<void> {
  await prisma.shoppingListItem.deleteMany();
  await prisma.shoppingList.deleteMany();
  await prisma.cookingAttempt.deleteMany();
  await prisma.ingredient.deleteMany();
  await prisma.instructionStep.deleteMany();
  await prisma.recipeSource.deleteMany();
  await prisma.importJob.deleteMany();
  await prisma.categoryShare.deleteMany();
  await prisma.recipe.deleteMany();
  await prisma.recipeCategory.deleteMany();
  await prisma.activityLog.deleteMany();
  await prisma.botLinkCode.deleteMany();
  await prisma.botChat.deleteMany();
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
  ingredients: Array<{ name: string; quantity?: string; unit?: string }>,
): Promise<string> {
  const recipe = await prisma.recipe.create({
    data: {
      ownerId,
      title,
      status: "READY",
      ingredients: {
        create: ingredients.map((ingredient, index) => ({
          position: index,
          name: ingredient.name,
          quantity: ingredient.quantity ?? null,
          unit: ingredient.unit ?? null,
        })),
      },
      steps: { create: [{ position: 0, text: "לערבב" }] },
    },
    select: { id: true },
  });
  return recipe.id;
}

function postJson(path: string, body: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify(body),
  });
}

function getWithAuth(path: string): Request {
  return new Request(`http://localhost${path}`, {
    headers: { authorization: `Bearer ${TOKEN}` },
  });
}

async function createList(ownerId: string, name: string): Promise<string> {
  const response = await createShoppingListRoute(
    postJson("/api/bots/shopping-lists", { userId: ownerId, name }),
  );
  expect(response.status).toBe(201);
  const body = (await response.json()) as { list: { id: string } };
  return body.list.id;
}

beforeEach(async () => {
  process.env.BOT_API_TOKEN = TOKEN;
  await resetDatabase();
});

afterEach(() => {
  if (originalToken === undefined) delete process.env.BOT_API_TOKEN;
  else process.env.BOT_API_TOKEN = originalToken;
});

describe("named shopping lists", () => {
  it("lists, creates, renames, and deletes lists", async () => {
    const ownerId = await createUser();

    const created = await createShoppingListRoute(
      postJson("/api/bots/shopping-lists", { userId: ownerId, name: "שבוע" }),
    );
    expect(created.status).toBe(201);
    const listId = ((await created.json()) as { list: { id: string; name: string } }).list.id;

    const list = await listShoppingListsRoute(
      getWithAuth(`/api/bots/shopping-lists?userId=${ownerId}`),
    );
    expect(list.status).toBe(200);
    expect((await list.json()) as { lists: unknown[] }).toMatchObject({
      lists: [{ id: listId, name: "שבוע" }],
    });

    const renamed = await renameShoppingListRoute(
      new Request(`http://localhost/api/bots/shopping-lists/${listId}`, {
        method: "PATCH",
        headers: jsonHeaders,
        body: JSON.stringify({ userId: ownerId, name: "קניות שבוע" }),
      }),
      listContext(listId),
    );
    expect(renamed.status).toBe(200);
    expect(((await renamed.json()) as { list: { name: string } }).list.name).toBe("קניות שבוע");

    const deleted = await deleteShoppingListRoute(
      getWithAuth(`/api/bots/shopping-lists/${listId}?userId=${ownerId}`),
      listContext(listId),
    );
    expect(deleted.status).toBe(200);
    expect(await prisma.shoppingList.count({ where: { id: listId } })).toBe(0);
  });

  it("adds a recipe to a specific list and dedupes repeated adds", async () => {
    const ownerId = await createUser();
    const recipeId = await createRecipe(ownerId, "עוגה", [
      { name: "קמח", quantity: "2", unit: "כוס" },
      { name: "סוכר", quantity: "1", unit: "כוס" },
    ]);
    const listA = await createList(ownerId, "רשימה א");
    const listB = await createList(ownerId, "רשימה ב");

    const first = await addRecipeRoute(
      postJson(`/api/bots/shopping-lists/${listA}/recipes`, { userId: ownerId, recipeId }),
      listContext(listA),
    );
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ added: 2, skipped: 0 });

    const second = await addRecipeRoute(
      postJson(`/api/bots/shopping-lists/${listA}/recipes`, { userId: ownerId, recipeId }),
      listContext(listA),
    );
    expect(await second.json()).toMatchObject({ added: 0, skipped: 2 });

    const detailA = await getShoppingListRoute(
      getWithAuth(`/api/bots/shopping-lists/${listA}?userId=${ownerId}`),
      listContext(listA),
    );
    const bodyA = (await detailA.json()) as { list: { totalCount: number } };
    expect(bodyA.list.totalCount).toBe(2);

    const detailB = await getShoppingListRoute(
      getWithAuth(`/api/bots/shopping-lists/${listB}?userId=${ownerId}`),
      listContext(listB),
    );
    expect(((await detailB.json()) as { list: { totalCount: number } }).list.totalCount).toBe(0);
  });

  it("adds manual items, checks them, and clears them", async () => {
    const ownerId = await createUser();
    const listId = await createList(ownerId, "רשימה");

    const added = await addItemRoute(
      postJson(`/api/bots/shopping-lists/${listId}/items`, {
        userId: ownerId,
        name: "חלב",
        quantity: "1",
        unit: "ליטר",
      }),
      listContext(listId),
    );
    expect(added.status).toBe(201);
    const itemId = ((await added.json()) as { itemId: string }).itemId;

    const checked = await updateItemRoute(
      new Request(`http://localhost/api/bots/shopping-lists/${listId}/items/${itemId}`, {
        method: "PATCH",
        headers: jsonHeaders,
        body: JSON.stringify({ userId: ownerId, isChecked: true }),
      }),
      itemContext(listId, itemId),
    );
    expect(checked.status).toBe(200);

    const detail = await getShoppingListRoute(
      getWithAuth(`/api/bots/shopping-lists/${listId}?userId=${ownerId}`),
      listContext(listId),
    );
    const listBody = (await detail.json()) as {
      list: { groups: Array<{ items: Array<{ id: string; isChecked: boolean }> }> };
    };
    const item = listBody.list.groups.flatMap((group) => group.items).find((row) => row.id === itemId);
    expect(item?.isChecked).toBe(true);

    const clearChecked = await clearListRoute(
      postJson(`/api/bots/shopping-lists/${listId}/clear`, { userId: ownerId, checkedOnly: true }),
      listContext(listId),
    );
    expect(await clearChecked.json()).toMatchObject({ cleared: 1 });

    // A manual item can also be removed directly.
    const second = await addItemRoute(
      postJson(`/api/bots/shopping-lists/${listId}/items`, { userId: ownerId, name: "לחם" }),
      listContext(listId),
    );
    const secondId = ((await second.json()) as { itemId: string }).itemId;
    const removed = await deleteItemRoute(
      getWithAuth(`/api/bots/shopping-lists/${listId}/items/${secondId}?userId=${ownerId}`),
      itemContext(listId, secondId),
    );
    expect(removed.status).toBe(200);
    expect(await prisma.shoppingListItem.count({ where: { listId } })).toBe(0);
  });

  it("scopes every list and item operation to the owner", async () => {
    const ownerId = await createUser();
    const otherId = await createUser("other");
    const listId = await createList(ownerId, "פרטית");

    const getList = await getShoppingListRoute(
      getWithAuth(`/api/bots/shopping-lists/${listId}?userId=${otherId}`),
      listContext(listId),
    );
    expect(getList.status).toBe(404);

    const addItem = await addItemRoute(
      postJson(`/api/bots/shopping-lists/${listId}/items`, { userId: otherId, name: "מלח" }),
      listContext(listId),
    );
    expect(addItem.status).toBe(404);

    const deleteList = await deleteShoppingListRoute(
      getWithAuth(`/api/bots/shopping-lists/${listId}?userId=${otherId}`),
      listContext(listId),
    );
    expect(deleteList.status).toBe(404);
  });
});
