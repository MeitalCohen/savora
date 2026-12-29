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

import { GET } from "./route";

beforeEach(async () => {
  mocks.user = null;
  await prisma.activityLog.deleteMany();
  await prisma.user.deleteMany();
});

describe("GET /api/offline/snapshot", () => {
  it("requires a signed-in user", async () => {
    const response = await GET();
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "unauthorized" });
  });

  it("refuses to send the snapshot when offline saving is disabled", async () => {
    const id = await prisma.user
      .create({
        data: {
          username: "viewer",
          email: "viewer@example.com",
          displayName: "Viewer",
          passwordHash: "scrypt$test",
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
      offlineEnabled: false,
    };

    const response = await GET();
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "offline-disabled" });
  });

  it("returns the recipe snapshot with no-store caching when enabled", async () => {
    const id = await prisma.user
      .create({
        data: {
          username: "viewer",
          email: "viewer@example.com",
          displayName: "Viewer",
          passwordHash: "scrypt$test",
          offlineEnabled: true,
        },
        select: { id: true },
      })
      .then((user) => user.id);
    const recipe = await prisma.recipe.create({
      data: {
        ownerId: id,
        title: "עוגת שוקולד",
        ingredients: { create: [{ position: 0, name: "קמח" }] },
        steps: { create: [{ position: 0, text: "לאפות" }] },
      },
      select: { id: true },
    });
    mocks.user = {
      id,
      username: "viewer",
      email: "viewer@example.com",
      displayName: "Viewer",
      avatar: null,
      isAdmin: false,
      offlineEnabled: true,
    };

    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as {
      user: { id: string };
      recipes: Array<{ id: string; title: string; ingredients: Array<{ name: string }> }>;
      categories: unknown[];
    };
    expect(body.user.id).toBe(id);
    expect(body.recipes).toHaveLength(1);
    expect(body.recipes[0]).toMatchObject({
      id: recipe.id,
      title: "עוגת שוקולד",
      ingredients: [{ name: "קמח" }],
    });
    expect(body.categories).toEqual([]);
  });
});
