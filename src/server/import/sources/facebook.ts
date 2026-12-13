import type { AccessStatus, SourceType } from "@/generated/prisma/enums";

import { fetchHtml, type FetchLike } from "../fetcher";
import { decodeHtmlEntities, decodeJsonEscapes } from "../html-text";

import type { SourceContent } from "./types";

/**
 * Facebook source adapter (public content only).
 *
 * What works without any login: for public posts/reels/videos, Facebook serves the page with
 * the caption in its preview metadata and in embedded JSON. That is the same HTML a link
 * preview sees, and it is enough to import a recipe that lives in the caption.
 *
 * What does not work without authorization: comments, private/friends-only posts, and pages
 * that only render behind a login. Those surface as `PARTIAL` and the user is asked to paste
 * the text instead. There is deliberately no credential/session automation here — see
 * ADR 0003.
 */

const FACEBOOK_HOSTS = new Set([
  "facebook.com",
  "www.facebook.com",
  "m.facebook.com",
  "web.facebook.com",
  "mbasic.facebook.com",
  "fb.com",
  "fb.watch",
  "l.facebook.com",
]);

const RECIPE_MARKERS =
  /מצרכים|רכיבים|אופן הכנה|אופן ההכנה|הוראות|מתכון|רכים|ingredients|instructions|method|recipe|directions/i;

export function isFacebookUrl(url: URL): boolean {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  return FACEBOOK_HOSTS.has(host) || FACEBOOK_HOSTS.has(url.hostname.toLowerCase());
}

/** Video vs post, plus the platform id, from the URL alone. */
export function classifyFacebookUrl(url: URL): {
  sourceType: SourceType;
  externalId: string | null;
} {
  const path = url.pathname;
  const search = url.searchParams;

  const reel = path.match(/\/reel\/(\d+)/);
  if (reel) return { sourceType: "VIDEO", externalId: reel[1] };

  const watchId = search.get("v");
  if (path.startsWith("/watch") && watchId) {
    return { sourceType: "VIDEO", externalId: watchId };
  }

  const share = path.match(/\/share\/[rv]\/([A-Za-z0-9]+)/);
  if (share) return { sourceType: "VIDEO", externalId: share[1] };

  const videos = path.match(/\/videos\/(?:[^/]+\/)?(\d+)/);
  if (videos) return { sourceType: "VIDEO", externalId: videos[1] };

  const storyFbid = search.get("story_fbid");
  if (storyFbid) return { sourceType: "POST", externalId: storyFbid };

  const post = path.match(/\/posts\/(\d+)/) ?? path.match(/\/permalink\/(\d+)/);
  if (post) return { sourceType: "POST", externalId: post[1] };

  const groupPost = path.match(/\/groups\/[^/]+\/posts\/(\d+)/);
  if (groupPost) return { sourceType: "POST", externalId: groupPost[1] };

  return { sourceType: "POST", externalId: null };
}

export type FacebookCaption = {
  caption: string;
  author: string | null;
  pageTitle: string | null;
  candidateCount: number;
};

/**
 * Picks the best caption from everything the public page exposes.
 *
 * `og:description` is truncated (~200 chars) while `og:title` and embedded JSON often hold the
 * whole caption, so all candidates are decoded, cleaned, and ranked — recipe-looking first,
 * then longest. This ordering matters: a page can embed captions of *related* posts too.
 */
export function extractFacebookCaption(html: string): FacebookCaption {
  const candidates: string[] = [];

  const pushMeta = (property: string) => {
    const pattern = new RegExp(
      `<meta[^>]+(?:property|name)=["']${property}["'][^>]*content=["']([^"']*)["']`,
      "i",
    );
    const value = html.match(pattern)?.[1];
    if (value) candidates.push(value);
  };

  for (const property of ["og:title", "og:description", "description", "twitter:description"]) {
    pushMeta(property);
  }

  for (const match of html.matchAll(/"text":"((?:[^"\\]|\\.){30,})"/g)) {
    candidates.push(match[1]);
  }

  const cleaned = candidates
    // Decode per candidate: decoding the whole document first could inject quotes and break
    // the surrounding JSON.
    .map((candidate) => cleanCaption(decodeJsonEscapes(decodeHtmlEntities(candidate))))
    .filter((candidate) => candidate.length >= 30);

  const best = cleaned
    .map((caption) => ({
      caption,
      recipeish: RECIPE_MARKERS.test(caption) ? 1 : 0,
      length: caption.length,
    }))
    .sort((a, b) => b.recipeish - a.recipeish || b.length - a.length)[0];

  const caption = best?.caption ?? "";
  const author = extractAuthor(caption);

  return {
    caption: stripAuthorSuffix(caption),
    author,
    pageTitle: null,
    candidateCount: cleaned.length,
  };
}

/** Drops the "‏93K צפיות · ‏1.1K רגשות | " style prefix that Facebook prepends. */
function cleanCaption(value: string): string {
  let text = value.replace(/\r/g, "").replace(/\u00a0/g, " ").trim();

  const pipeIndex = text.indexOf("|");
  if (pipeIndex > 0 && pipeIndex <= 160) {
    const prefix = text.slice(0, pipeIndex);
    if (/צפיות|רגשות|views|reactions|likes|תגובות|comments/i.test(prefix)) {
      text = text.slice(pipeIndex + 1).trim();
    }
  }

  // Drop leading zero-width/bidi marks that Facebook wraps titles in.
  return text.replace(/^[\u200b-\u200f\u202a-\u202e]+/, "").trim();
}

/** A trailing " | Author Name" is an author credit, not part of the caption. */
function stripAuthorSuffix(caption: string): string {
  const match = caption.match(/\s\|\s([^|\n]{2,60})\s*$/);
  if (!match) return caption;
  const suffix = match[1].trim();
  if (RECIPE_MARKERS.test(suffix)) return caption;
  return caption.slice(0, caption.length - match[0].length).trim();
}

/** A trailing " | Author Name" credit inside the caption, if present. */
function extractAuthor(caption: string): string | null {
  const suffix = caption.match(/\s\|\s([^|\n]{2,60})\s*$/);
  if (suffix && !RECIPE_MARKERS.test(suffix[1])) return suffix[1].trim();
  return null;
}

/**
 * The page embeds the post owner as JSON, e.g. `"owner":{"__typename":"User","id":"…","name":"…"}`.
 * For reels this is the only place the real author name appears (the URL has no handle).
 */
export function extractOwnerName(html: string): string | null {
  const match = html.match(/"owner":\{[^{}]{0,300}?"name":"((?:[^"\\]|\\.){1,80})"/);
  if (!match) return null;

  const name = decodeJsonEscapes(decodeHtmlEntities(match[1])).trim();
  return name === "" ? null : name;
}

/** /<page>/videos/… and /<page>/posts/… carry the account handle. */
export function accountHandleFromUrl(sourceUrl: string): string | null {
  try {
    const match = new URL(sourceUrl).pathname.match(/^\/([A-Za-z0-9._-]{2,50})\/(?:videos|posts|photos)\//);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

/** External links inside the caption, for the link-discovery stage. */
export function extractCaptionLinks(caption: string): string[] {
  const found = new Set<string>();

  for (const match of caption.matchAll(/https?:\/\/[^\s"'<>)\]]+/g)) {
    const url = match[0].replace(/[.,;:!?]+$/, "");
    try {
      const parsed = new URL(url);
      if (isFacebookUrl(parsed)) continue;
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
      found.add(url);
    } catch {
      // ignore malformed URLs
    }
    if (found.size >= 5) break;
  }

  return [...found];
}

export async function fetchFacebookSource(
  rawUrl: string,
  deps: { fetchImpl?: FetchLike; baseUrl?: string } = {},
): Promise<SourceContent> {
  const page = await fetchHtml(rawUrl, { fetchImpl: deps.fetchImpl });
  const finalUrl = page.finalUrl;
  const parsedUrl = new URL(finalUrl);

  const { sourceType, externalId } = classifyFacebookUrl(parsedUrl);
  const extracted = extractFacebookCaption(page.html);
  const caption = extracted.caption;
  // Prefer the author credit in the caption, then the post owner from the page JSON, then the
  // handle in the URL (reels have none).
  const author = extracted.author ?? extractOwnerName(page.html) ?? accountHandleFromUrl(finalUrl);

  const accessStatus: AccessStatus = caption.length >= 30 ? "SUCCESS" : "PARTIAL";

  return {
    platform: "facebook.com",
    sourceUrl: rawUrl,
    finalUrl,
    sourceType,
    externalId,
    accessStatus,
    pageTitle: null,
    text: caption,
    author,
    links: extractCaptionLinks(caption),
  };
}
