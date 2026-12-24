/**
 * Emoji avatars. Kept in a small shared module so the profile picker (client) and the server
 * validation use exactly the same list. `null` means "show initials instead".
 */
export const AVATAR_OPTIONS = [
  "👩‍🍳",
  "👨‍🍳",
  "🧑‍🍳",
  "🍳",
  "🥘",
  "🍲",
  "🥗",
  "🍝",
  "🍜",
  "🍰",
  "🍪",
  "🍞",
  "🍕",
  "🌶️",
  "🌸",
  "🌟",
  "🐱",
  "🐶",
] as const;

export type AvatarOption = (typeof AVATAR_OPTIONS)[number];

export function isAllowedAvatar(value: unknown): value is AvatarOption {
  return typeof value === "string" && (AVATAR_OPTIONS as readonly string[]).includes(value);
}

/** First visible character of the display name, falling back to the username, then "?". */
export function avatarInitial(displayName: string, username: string): string {
  const source = displayName.trim() || username.trim();
  const first = [...source][0];
  return first ? first.toUpperCase() : "?";
}
