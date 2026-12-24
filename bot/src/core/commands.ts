import { MAX_INCOMING_TEXT_LENGTH, sanitizePlainText } from "./validation";

export type ParsedCommand = {
  /** Lower-case command name without the leading slash, e.g. `start`. */
  name: string;
  /** Everything after the command, trimmed; empty when no arguments were given. */
  args: string;
  /** Lower-case bot username from `/command@Bot`, or null when the command was unaddressed. */
  mention: string | null;
};

/**
 * Telegram command names/usernames are 1-32 of A-Z, a-z, 0-9, or `_`. Anything outside that is
 * not treated as a command.
 */
const COMMAND_PATTERN =
  /^\/([A-Za-z0-9_]{1,32})(?:@([A-Za-z0-9_]{1,32}))?(?:\s+([\s\S]*))?$/;

/**
 * Parses `/command`, `/command@BotName` and `/command args`. Returns null for any non-command
 * text, including a bare `/`, over-long commands, and text containing only invisible characters.
 */
export function parseCommand(text: string): ParsedCommand | null {
  if (text.length > MAX_INCOMING_TEXT_LENGTH) return null;

  const normalized = sanitizePlainText(text).trim();
  const match = normalized.match(COMMAND_PATTERN);
  if (!match) return null;

  return {
    name: match[1].toLowerCase(),
    args: (match[3] ?? "").trim(),
    mention: match[2] ? match[2].toLowerCase() : null,
  };
}

/**
 * In groups Telegram can deliver `/command@OtherBot`. Only commands addressed to this bot (or
 * unaddressed commands) may run; when the deployment has no configured username, addressed
 * commands fail closed instead of guessing.
 */
export function isCommandAddressedToBot(
  mention: string | null,
  botUsername: string | undefined,
): boolean {
  if (mention === null) return true;
  const own = (botUsername ?? "").trim().replace(/^@/, "").toLowerCase();
  return own !== "" && own === mention.toLowerCase();
}
