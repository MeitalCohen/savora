import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import { GET, POST } from "./route";

const TOKEN = "test-bot-token-0123456789abcdef";
const originalToken = process.env.BOT_API_TOKEN;
const jsonHeaders = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" };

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

function getRequest(path: string): Request {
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

describe("GET /api/bots/folders", () => {
  it("lists folders with counts and searches by name", async () => {
    const ownerId = await createUser();
    const created = await POST(
      new Request("http://localhost/api/bots/folders", {
        method: "POST",
        headers: jsonHeaders,
        body: JSON.stringify({ userId: ownerId, name: "עוגות" }),
      }),
    );
    expect(created.status).toBe(201);
    const parent = (await created.json()) as { folder: { id: string; name: string } };

    const child = await POST(
      new Request("http://localhost/api/bots/folders", {
        method: "POST",
        headers: jsonHeaders,
        body: JSON.stringify({ userId: ownerId, name: "עוגות גבינה", parentId: parent.folder.id }),
      }),
    );
    expect(child.status).toBe(201);

    const list = await GET(getRequest(`/api/bots/folders?userId=${ownerId}`));
    expect(list.status).toBe(200);
    const body = (await list.json()) as {
      folders: Array<{ name: string; parentId: string | null; subfolderCount: number }>;
    };
    expect(body.folders.map((folder) => folder.name)).toEqual(["עוגות", "עוגות גבינה"]);
    expect(body.folders[0]).toMatchObject({ parentId: null, subfolderCount: 1 });
    expect(body.folders[1]).toMatchObject({ parentId: parent.folder.id });

    const search = await GET(
      getRequest(`/api/bots/folders?userId=${ownerId}&q=גבינה`),
    );
    const searchBody = (await search.json()) as { folders: Array<{ name: string }> };
    expect(searchBody.folders.map((folder) => folder.name)).toEqual(["עוגות גבינה"]);
  });

  it("requires an owner scope", async () => {
    expect((await GET(getRequest("/api/bots/folders"))).status).toBe(400);
    expect((await GET(getRequest("/api/bots/folders?userId=missing"))).status).toBe(404);
  });
});

describe("POST /api/bots/folders", () => {
  it("rejects duplicate names and unknown parents", async () => {
    const ownerId = await createUser();

    const first = await POST(
      new Request("http://localhost/api/bots/folders", {
        method: "POST",
        headers: jsonHeaders,
        body: JSON.stringify({ userId: ownerId, name: "מרקים" }),
      }),
    );
    expect(first.status).toBe(201);

    const duplicate = await POST(
      new Request("http://localhost/api/bots/folders", {
        method: "POST",
        headers: jsonHeaders,
        body: JSON.stringify({ userId: ownerId, name: "מרקים" }),
      }),
    );
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({ error: { code: "FOLDER_NAME_TAKEN" } });

    const missingParent = await POST(
      new Request("http://localhost/api/bots/folders", {
        method: "POST",
        headers: jsonHeaders,
        body: JSON.stringify({ userId: ownerId, name: "חדשה", parentId: "missing" }),
      }),
    );
    expect(missingParent.status).toBe(404);
    expect(await missingParent.json()).toMatchObject({ error: { code: "FOLDER_NOT_FOUND" } });
  });
});
