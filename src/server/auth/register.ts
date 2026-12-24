import { logActivity } from "@/server/activity/service";
import { prisma } from "@/server/db";

import { hashPassword } from "./password";
import { signupSchema } from "./schema";

export type RegisterFailure = "invalid" | "emailTaken" | "usernameTaken";

export type RegisterResult =
  | { ok: true; userId: string }
  | { ok: false; reason: RegisterFailure };

/**
 * Creates a new account. Email is the sign-in identifier and is only format-checked — there
 * is no verification mail. Both email and username are unique.
 */
export async function registerUser(input: {
  email: string;
  username: string;
  password: string;
}): Promise<RegisterResult> {
  const parsed = signupSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "invalid" };

  const { email, username, password } = parsed.data;

  const existing = await prisma.user.findFirst({
    where: { OR: [{ email }, { username }] },
    select: { email: true },
  });
  if (existing) {
    return { ok: false, reason: existing.email === email ? "emailTaken" : "usernameTaken" };
  }

  const passwordHash = await hashPassword(password);

  try {
    const user = await prisma.user.create({
      data: { email, username, displayName: username, passwordHash },
      select: { id: true },
    });

    await logActivity({
      userId: user.id,
      action: "USER_SIGNED_UP",
      targetType: "user",
      targetId: user.id,
      targetLabel: username,
    });

    return { ok: true, userId: user.id };
  } catch (error) {
    // A concurrent signup can sneak between the check above and the insert. The unique
    // constraint is the real guard; translate it back into the same user-facing reason.
    if ((error as { code?: unknown }).code === "P2002") {
      const conflict = await prisma.user.findFirst({
        where: { OR: [{ email }, { username }] },
        select: { email: true },
      });
      return { ok: false, reason: conflict?.email === email ? "emailTaken" : "usernameTaken" };
    }
    throw error;
  }
}
