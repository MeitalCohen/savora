import { beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "@/server/db";

const mocks = vi.hoisted(() => ({
  user: null as null | {
    id: string;
    username: string;
    email: string;
    displayName: string;
    avatar: string | null;
    isAdmin: boolean;
    offlineEnabled: boolean;
  },
}));

vi.mock("@/server/auth/current-user", () => ({
  getCurrentUser: async () => mocks.user,
}));

import { POST } from "./route";

function request(body?: unknown): Request {
  return new Request("http://localhost/api/offline/snapshot", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function createViewer(offlineEnabled: boolean): Promise<string> {
  const id = await prisma.user
    .create({
      data: {
        username: "viewer",
        email: "viewer@example.com",
        displayName: "Viewer",
        passwordHash: "scrypt$test",
        offlineEnabled,
      },
      select: { id: true },
    })
    .then((user) => user.id);
  mocks.user = {
    id,
    username: "viewer",
    email: "viewer@example.com",
    displayName: "Viewer",
    avatar: null,
    isAdmin: false,
    offlineEnabled,
  };
  return id;
}

beforeEach(async () => {
  mocks.user = null;
  await prisma.activityLog.deleteMany();
  await prisma.user.deleteMany();
});

describe("POST /api/offline/snapshot", () => {
  it("requires a signed-in user", async () => {
    const response = await POST(request());
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "unauthorized" });
  });

  it("refuses to send the snapshot when offline saving is disabled", async () => {
    await createViewer(false);

    const response = await POST(request());
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "offline-disabled" });
  });

  it("returns the recipe snapshot with no-store caching when enabled", async () => {
    const id = await createViewer(true);
    const recipe = await prisma.recipe.create({
      data: {
        ownerId: id,
        title: "עוגת שוקולד",
        ingredients: { create: [{ position: 0, name: "קמח" }] },
        steps: { create: [{ position: 0, text: "לאפות" }] },
      },
      select: { id: true },
    });

    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as {
      full: boolean;
      user: { id: string };
      recipes: Array<{ id: string; title: string; version: string; ingredients: Array<{ name: string }> }>;
      removedRecipeIds: string[];
      categories: unknown[];
    };
    expect(body.full).toBe(true);
    expect(body.user.id).toBe(id);
    expect(body.recipes).toHaveLength(1);
    expect(body.recipes[0]).toMatchObject({
      id: recipe.id,
      title: "עוגת שוקולד",
      ingredients: [{ name: "קמח" }],
    });
    expect(typeof body.recipes[0].version).toBe("string");
    expect(body.removedRecipeIds).toEqual([]);
    expect(body.categories).toEqual([]);
  });

  it("returns only changed recipes and removed ids for an incremental sync", async () => {
    const id = await createViewer(true);
    const recipe = await prisma.recipe.create({
      data: { ownerId: id, title: "עוגה" },
      select: { id: true },
    });

    const full = (await (await POST(request())).json()) as {
      recipes: Array<{ id: string; version: string }>;
    };
    const versions = Object.fromEntries(
      full.recipes.map((item) => [item.id, item.version]),
    );

    const unchanged = (await (
      await POST(request({ userId: id, versions, incremental: true }))
    ).json()) as {
      full: boolean;
      recipes: unknown[];
      removedRecipeIds: string[];
    };
    expect(unchanged.full).toBe(false);
    expect(unchanged.recipes).toEqual([]);
    expect(unchanged.removedRecipeIds).toEqual([]);

    await prisma.recipe.update({ where: { id: recipe.id }, data: { title: "עוגה חדשה" } });
    const changed = (await (
      await POST(request({ userId: id, versions, incremental: true }))
    ).json()) as {
      recipes: Array<{ id: string; title: string; version: string }>;
      removedRecipeIds: string[];
    };
    expect(changed.recipes.map((item) => item.id)).toEqual([recipe.id]);
    expect(changed.recipes[0].title).toBe("עוגה חדשה");
    expect(changed.recipes[0].version).not.toBe(versions[recipe.id]);
    expect(changed.removedRecipeIds).toEqual([]);

    await prisma.recipe.update({ where: { id: recipe.id }, data: { deletedAt: new Date() } });
    const removed = (await (
      await POST(request({ userId: id, versions, incremental: true }))
    ).json()) as { recipes: unknown[]; removedRecipeIds: string[] };
    expect(removed.recipes).toEqual([]);
    expect(removed.removedRecipeIds).toEqual([recipe.id]);
  });
});
