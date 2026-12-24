import { z } from "zod";

/**
 * Boundary schemas for account creation and the profile page.
 *
 * Email is the sign-in identifier, but it is only ever format-checked: there is no
 * verification email or token flow. Emails are stored trimmed and lowercase so two
 * spellings of the same address cannot create two accounts.
 */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email());

/** Usernames are the public handle; letters, digits, dot, dash and underscore. */
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2)
  .max(30)
  .regex(/^[\p{L}\p{N}._-]+$/u);

export const displayNameSchema = z.string().trim().min(1).max(60);

export const passwordSchema = z.string().min(8).max(200);

export const signupSchema = z.object({
  email: emailSchema,
  username: usernameSchema,
  password: passwordSchema,
});

export const profileDetailsSchema = z.object({
  username: usernameSchema,
  displayName: displayNameSchema,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: passwordSchema,
});
