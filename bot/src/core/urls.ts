/**
 * Extracts candidate links from a free-form chat message.
 *
 * Telegram users often send `www.facebook.com/...` or `facebook.com/...` without a scheme, so
 * bare domains are accepted and normalized to https. Only the bot layer does this: the app's
 * `validateImportUrl` stays strict and is still what decides whether a URL may be fetched.
 */
const URL_PATTERN =
  /(?<![A-Za-z0-9@.-])(?:https?:\/\/[^\s<>"']+|(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}(?::\d{1,5})?(?:[/?#][^\s<>"']*)?)/gi;

const TRAILING_PUNCTUATION = new Set([".", ",", ";", ":", "!", "?", "'", '"']);
const CLOSING_BRACKETS: Array<[string, string]> = [
  [")", "("],
  ["]", "["],
  ["}", "{"],
];

export function extractUrls(text: string): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();

  for (const match of text.matchAll(URL_PATTERN)) {
    const trimmed = trimTrailingPunctuation(match[0]);
    if (trimmed === "") continue;

    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    urls.push(normalized);
  }

  return urls;
}

function trimTrailingPunctuation(raw: string): string {
  let result = raw;

  while (result.length > 0) {
    const last = result[result.length - 1];

    if (TRAILING_PUNCTUATION.has(last)) {
      result = result.slice(0, -1);
      continue;
    }

    const bracket = CLOSING_BRACKETS.find(([close]) => close === last);
    if (bracket) {
      const [close, open] = bracket;
      if (count(result, close) > count(result, open)) {
        result = result.slice(0, -1);
        continue;
      }
    }

    break;
  }

  return result;
}

function count(text: string, character: string): number {
  let total = 0;
  for (const char of text) if (char === character) total += 1;
  return total;
}
