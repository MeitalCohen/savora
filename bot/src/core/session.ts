import { prisma } from "@/server/db";

/**
 * Opaque per-chat conversation state for multi-step prompts. The URL import flow does not use
 * it; it exists so a future "save this recipe to the shopping list?" button flow can be added
 * without new tables or bot plumbing.
 */
export async function setBotSession(
  chatId: string,
  state: unknown,
  options: { expiresAt?: Date | null } = {},
): Promise<void> {
  const stateJson = JSON.stringify(state) ?? "null";
  await prisma.botSession.upsert({
    where: { chatId },
    update: { stateJson, expiresAt: options.expiresAt ?? null },
    create: { chatId, stateJson, expiresAt: options.expiresAt ?? null },
  });
}

export async function getBotSession<T>(
  chatId: string,
  now: Date = new Date(),
): Promise<T | null> {
  const row = await prisma.botSession.findUnique({ where: { chatId } });
  if (!row) return null;

  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) {
    await prisma.botSession.deleteMany({ where: { chatId } });
    return null;
  }

  try {
    return JSON.parse(row.stateJson) as T;
  } catch {
    return null;
  }
}

export async function clearBotSession(chatId: string): Promise<void> {
  await prisma.botSession.deleteMany({ where: { chatId } });
}
