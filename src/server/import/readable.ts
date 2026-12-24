import * as cheerio from "cheerio";

/**
 * Readable-text fallback.
 *
 * Used only as *evidence* for now (there is no AI stage yet): it tells us whether a page
 * that lacks Schema.org data still contains an article we could hand to a model later, and it
 * gives the user a better error than "nothing found". It never fabricates recipe fields.
 */
export type ReadableText = {
  title: string | null;
  text: string;
  truncated: boolean;
};

const DEFAULT_LIMIT = 20_000;
const NOISE_SELECTORS = [
  "script",
  "style",
  "noscript",
  "template",
  "svg",
  "iframe",
  "form",
  "nav",
  "header",
  "footer",
  "aside",
  "[aria-hidden='true']",
  "#comments",
  "#respond",
  ".comments-area",
  ".comment-list",
  ".comment-form",
  "[id^='comment-']",
];

export function extractReadableText(
  html: string,
  limit = DEFAULT_LIMIT,
  scope: "auto" | "body" = "auto",
): ReadableText {
  if (html.trim() === "") return { title: null, text: "", truncated: false };

  const $ = cheerio.load(html);
  const title =
    firstMeta($, "meta[property='og:title']") ??
    firstMeta($, "meta[name='twitter:title']") ??
    textOrNull($("title").first().text()) ??
    textOrNull($("h1").first().text());

  $(NOISE_SELECTORS.join(",")).remove();

  const body = $("body").first();
  const candidate =
    scope === "body"
      ? body
      : $("article").first().length > 0
        ? $("article").first()
        : $("main").first().length > 0
          ? $("main").first()
          : $("[role='main']").first().length > 0
            ? $("[role='main']").first()
            : body;

  const blocks = candidate
    .find("h1, h2, h3, h4, p, li, blockquote, td")
    .map((_index, element) => collapse($(element).text()))
    .get()
    .filter((block) => block.length > 1);

  const raw = blocks.length > 0 ? blocks.join("\n") : collapse(candidate.text());
  const truncated = raw.length > limit;

  return {
    title,
    text: truncated ? raw.slice(0, limit) : raw,
    truncated,
  };
}

function firstMeta($: cheerio.CheerioAPI, selector: string): string | null {
  return textOrNull($(selector).first().attr("content") ?? "");
}

function textOrNull(value: string): string | null {
  const collapsed = collapse(value);
  return collapsed === "" ? null : collapsed;
}

function collapse(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** `<html lang="...">` — used as a fallback when the JSON-LD does not declare a language. */
export function extractHtmlLang(html: string): string | null {
  const match = html.match(/<html[^>]*\blang\s*=\s*["']([^"']+)["']/i);
  return match ? match[1].trim() : null;
}
