import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "@/server/db";
import { HEBREW_CAPTION } from "@/server/import/test-fixtures";

import { POST as importRoute } from "./route";

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    // Run `after` tasks inline so URL-import tests can assert on the pipeline call.
    after: (task: () => Promise<void> | void) => {
      void task();
    },
  };
});

vi.mock("@/server/import/pipeline", () => ({
  processImportJob: vi.fn(async () => undefined),
}));

const TOKEN = "test-bot-token-0123456789abcdef";
const originalToken = process.env.BOT_API_TOKEN;
const REEL = "https://www.facebook.com/reel/2235307077343513";

let userId: string;

async function resetDatabase(): Promise<void> {
  await prisma.botImportEvent.deleteMany();
  await prisma.importJob.deleteMany();
  await prisma.ingredient.deleteMany();
  await prisma.instructionStep.deleteMany();
  await prisma.recipeSource.deleteMany();
  await prisma.recipe.deleteMany();
  await prisma.activityLog.deleteMany();
  await prisma.user.deleteMany();
}

function postImport(body: unknown): Request {
  return new Request("http://localhost/api/bots/import", {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(async () => {
  process.env.BOT_API_TOKEN = TOKEN;
  await resetDatabase();
  const user = await prisma.user.create({
    data: {
      username: "meital",
      email: "meital@example.com",
      displayName: "meital",
      passwordHash: "scrypt$test",
    },
    select: { id: true },
  });
  userId = user.id;
});

afterEach(() => {
  if (originalToken === undefined) delete process.env.BOT_API_TOKEN;
  else process.env.BOT_API_TOKEN = originalToken;
});

describe("POST /api/bots/import", () => {
  it("saves a recipe from pasted text synchronously", async () => {
    const response = await importRoute(
      postImport({ userId, text: HEBREW_CAPTION, sourceUrl: REEL }),
    );
    expect(response.status).toBe(201);
    const payload = (await response.json()) as {
      recipeId: string;
      status: string;
      recipe: { title: string; status: string };
      links: { recipe: string };
    };
    expect(payload.status).toBe("completed");
    expect(payload.recipe).toMatchObject({
      title: "מתכון ללחמניות בשר הכי יפות וטעימות בעולם",
      status: "NEEDS_REVIEW",
    });
    expect(payload.links.recipe).toContain(`/recipes/${payload.recipeId}`);

    expect(await prisma.importJob.count()).toBe(0);
    const source = await prisma.recipeSource.findFirstOrThrow({
      where: { recipeId: payload.recipeId },
    });
    expect(source).toMatchObject({ sourceType: "COMMENT", sourceUrl: REEL });
  });

  it("stores an optional dish photo with a text import", async () => {
    const png = await sharp({
      create: { width: 400, height: 300, channels: 3, background: { r: 30, g: 150, b: 80 } },
    })
      .png()
      .toBuffer();
    const response = await importRoute(
      postImport({
        userId,
        text: HEBREW_CAPTION,
        image: `data:image/png;base64,${png.toString("base64")}`,
      }),
    );
    expect(response.status).toBe(201);
    const payload = (await response.json()) as {
      recipeId: string;
      recipe: { imageUrl: string | null };
    };
    expect(payload.recipe.imageUrl).toContain(`/api/recipes/${payload.recipeId}/image`);
    const stored = await prisma.recipe.findUniqueOrThrow({
      where: { id: payload.recipeId },
      select: { imageMimeType: true },
    });
    expect(stored.imageMimeType).toBe("image/jpeg");
  });

  it("requires exactly one of url or text", async () => {
    const both = await importRoute(
      postImport({ userId, url: "https://example.com/recipe", text: HEBREW_CAPTION }),
    );
    expect(both.status).toBe(400);
    expect(await both.json()).toMatchObject({ error: { code: "INVALID_REQUEST" } });

    const neither = await importRoute(postImport({ userId }));
    expect(neither.status).toBe(400);
    expect(await neither.json()).toMatchObject({ error: { code: "INVALID_REQUEST" } });
  });

  it("rejects text that is too short", async () => {
    const response = await importRoute(postImport({ userId, text: "קצר מדי" }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "INVALID_REQUEST" } });
    expect(await prisma.recipe.count()).toBe(0);
  });

  it("still queues a URL import with an import job", async () => {
    const response = await importRoute(
      postImport({ userId, url: "https://www.loveandlemons.com/granola/" }),
    );
    expect(response.status).toBe(202);
    const payload = (await response.json()) as { recipeId: string; status: string };
    expect(payload.status).toBe("queued");
    expect(await prisma.importJob.findUnique({ where: { id: payload.recipeId } })).toMatchObject({
      status: "QUEUED",
      inputChannel: "BOT",
    });
  });
});
