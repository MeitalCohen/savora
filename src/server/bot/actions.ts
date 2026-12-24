"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { logActivity } from "@/server/activity/service";
import { requireUser } from "@/server/auth/current-user";

import {
  createLinkCode,
  disconnectBotChat,
  findLinkedChatById,
  TELEGRAM_CHANNEL,
} from "./links";

export async function connectTelegramAction(): Promise<void> {
  const user = await requireUser();
  const { code } = await createLinkCode(user.id, TELEGRAM_CHANNEL);
  revalidatePath("/settings/telegram");
  redirect(`/settings/telegram?code=${encodeURIComponent(code)}`);
}

export async function disconnectTelegramAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const chatId = formData.get("id");

  if (typeof chatId === "string" && chatId !== "") {
    const chat = await findLinkedChatById(user.id, chatId);
    const disconnected = await disconnectBotChat(user.id, chatId);
    if (disconnected) {
      await logActivity({
        userId: user.id,
        action: "TELEGRAM_DISCONNECTED",
        targetType: "botChat",
        targetId: chatId,
        targetLabel: chat
          ? (chat.displayName ?? chat.username ?? chat.externalChatId)
          : null,
        metadata: { channel: chat?.channel ?? TELEGRAM_CHANNEL },
      });
    }
  }

  revalidatePath("/settings/telegram");
  redirect("/settings/telegram");
}
