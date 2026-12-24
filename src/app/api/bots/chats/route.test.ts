import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";
import { createLinkCode, TELEGRAM_CHANNEL } from "@/server/bot/links";

import { GET, POST } from "./route";

const TOKEN = "test-bot-token-0123456789abcdef";
const originalToken = process.env.BOT_API_TOKEN;

beforeEach(async () => {
  process.env.BOT_API_TOKEN = TOKEN;
  await prisma.botLinkCode.deleteMany();
  await prisma.botChat.deleteMany();
  await prisma.user.deleteMany();
});

afterEach(() => {
  if (originalToken === undefined) delete process.env.BOT_API_TOKEN;
  else process.env.BOT_API_TOKEN = originalToken;
});

async function createOwner(): Promise<string> {
  const user = await prisma.user.create({
    data: { username: "meital", email: "meital@example.com", displayName: "Meital", passwordHash: "scrypt$test" },
    select: { id: true },
  });
  return user.id;
}

function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { authorization: `Bearer ${TOKEN}`, ...extra };
}

describe("bot API chat linking", () => {
  it("requires the bot API token", async () => {
    const response = await GET(
      new Request("http://localhost/api/bots/chats?externalChatId=123"),
    );
    expect(response.status).toBe(401);
  });

  it("redeems a website link code over HTTP and then resolves the chat", async () => {
    const ownerId = await createOwner();
    const { code } = await createLinkCode(ownerId, TELEGRAM_CHANNEL);

    const linkResponse = await POST(
      new Request("http://localhost/api/bots/chats", {
        method: "POST",
        headers: authHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({
          code,
          externalChatId: "555",
          displayName: "Family group",
          username: "family",
        }),
      }),
    );
    expect(linkResponse.status).toBe(200);
    const linked = (await linkResponse.json()) as {
      ownerId: string;
      chat: { ownerId: string; externalChatId: string; channel: string };
    };
    expect(linked.ownerId).toBe(ownerId);
    expect(linked.chat).toMatchObject({
      ownerId,
      externalChatId: "555",
      channel: TELEGRAM_CHANNEL,
    });

    const lookupResponse = await GET(
      new Request("http://localhost/api/bots/chats?externalChatId=555", {
        headers: authHeaders(),
      }),
    );
    expect(lookupResponse.status).toBe(200);
    const lookedUp = (await lookupResponse.json()) as { ownerId: string };
    expect(lookedUp.ownerId).toBe(ownerId);
  });

  it("stops resolving a chat after its owner is disabled", async () => {
    const ownerId = await createOwner();
    const { code } = await createLinkCode(ownerId, TELEGRAM_CHANNEL);
    const linkResponse = await POST(
      new Request("http://localhost/api/bots/chats", {
        method: "POST",
        headers: authHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({ code, externalChatId: "555" }),
      }),
    );
    expect(linkResponse.status).toBe(200);

    await prisma.user.update({ where: { id: ownerId }, data: { disabledAt: new Date() } });

    const lookup = await GET(
      new Request("http://localhost/api/bots/chats?externalChatId=555", {
        headers: authHeaders(),
      }),
    );
    expect(lookup.status).toBe(404);
    expect(await lookup.json()).toMatchObject({ error: { code: "CHAT_NOT_FOUND" } });
  });

  it("rejects reused and unknown codes and unknown chats", async () => {
    const ownerId = await createOwner();
    const { code } = await createLinkCode(ownerId, TELEGRAM_CHANNEL);
    const body = JSON.stringify({ code, externalChatId: "555" });
    const request = () =>
      new Request("http://localhost/api/bots/chats", {
        method: "POST",
        headers: authHeaders({ "content-type": "application/json" }),
        body,
      });

    expect((await POST(request())).status).toBe(200);
    const reused = await POST(request());
    expect(reused.status).toBe(400);
    expect(await reused.json()).toMatchObject({ error: { code: "LINK_CODE_USED" } });

    const invalid = await POST(
      new Request("http://localhost/api/bots/chats", {
        method: "POST",
        headers: authHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({ code: "nope", externalChatId: "556" }),
      }),
    );
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: { code: "LINK_CODE_INVALID" } });

    const missing = await GET(
      new Request("http://localhost/api/bots/chats?externalChatId=999", {
        headers: authHeaders(),
      }),
    );
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ error: { code: "CHAT_NOT_FOUND" } });
  });
});
