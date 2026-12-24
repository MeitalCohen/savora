import * as cheerio from "cheerio";

import type { AccessStatus, SourceType } from "@/generated/prisma/enums";

import { fetchHtml, type FetchLike } from "../fetcher";
import { decodeHtmlEntities, decodeJsonEscapes } from "../html-text";

import type { SourceComment, SourceContent } from "./types";

/**
 * Facebook source adapter (public content only).
 *
 * What works without any login: for public posts/reels/videos, Facebook serves the page with
 * the caption in its preview metadata and in embedded JSON. Public video pages also embed a few
 * top comments in that JSON; reel pages embed none, but the matching canonical watch/video page
 * does. That is enough to look for a recipe that the video's own author posted in a comment.
 *
 * What does not work without authorization: the full comment thread (only a couple of top
 * comments are server-rendered), comment replies beyond those, private/friends-only posts, and
 * pages that only render behind a login. There is deliberately no credential/session automation
 * here — see ADR 0003.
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

/** Stronger signal than a passing mention of "recipe": an actual sectioned recipe body. */
const RECIPE_STRUCTURE =
  /מצרכים|רכיבים|אופן הכנה|אופן ההכנה|הוראות|ingredients|instructions|method|directions/i;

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

  const shareVideo = path.match(/\/share\/[rv]\/([A-Za-z0-9]+)/);
  if (shareVideo) return { sourceType: "VIDEO", externalId: shareVideo[1] };

  const sharePost = path.match(/\/share\/p\/([A-Za-z0-9]+)/);
  if (sharePost) return { sourceType: "POST", externalId: sharePost[1] };

  const videos = path.match(/\/videos\/(?:[^/]+\/)?(\d+)/);
  if (videos) return { sourceType: "VIDEO", externalId: videos[1] };

  const storyFbid = search.get("story_fbid");
  if (storyFbid) return { sourceType: "POST", externalId: storyFbid };

  const photoFbid = search.get("fbid");
  if (path.startsWith("/photo.php") && photoFbid) {
    return { sourceType: "POST", externalId: photoFbid };
  }

  // /<page>/posts/<id>, /<page>/posts/<slug>/<id> and /<page>/posts/<pfbid…>
  const postId =
    path.match(/\/posts\/(?:[^/]+\/)?(\d+)/) ??
    path.match(/\/posts\/(?:[^/]+\/)?(pfbid[A-Za-z0-9]+)/i) ??
    path.match(/\/permalink\/(\d+)/);
  if (postId) return { sourceType: "POST", externalId: postId[1] };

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
export function extractFacebookCaption(
  html: string,
  options: { excludeTexts?: Iterable<string> } = {},
): FacebookCaption {
  const candidates: string[] = [];
  const excluded = new Set([...(options.excludeTexts ?? [])].map(compareText));
  const meta = new Map<string, string>();

  const pushMeta = (property: string) => {
    const pattern = new RegExp(
      `<meta[^>]+(?:property|name)=["']${property}["'][^>]*content=["']([^"']*)["']`,
      "i",
    );
    const value = html.match(pattern)?.[1];
    if (value) {
      candidates.push(value);
      if (!meta.has(property)) meta.set(property, value);
    }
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
    .filter((candidate) => candidate.length >= 30 && !excluded.has(compareText(candidate)));

  // The page's own Open Graph description is the post text (often truncated). A candidate that
  // starts with it is the actual post caption; other recipe-looking blobs on the page can belong
  // to related posts/reels and must not win just because they are longer.
  const anchor = captionAnchor(meta.get("og:description") ?? meta.get("description") ?? null);

  const best = cleaned
    .map((caption) => ({
      caption,
      anchored:
        anchor !== null && compareText(caption).replace(/\\/g, "").startsWith(anchor) ? 1 : 0,
      recipeish: RECIPE_MARKERS.test(caption) ? 1 : 0,
      length: caption.length,
    }))
    .sort(
      (a, b) =>
        b.anchored - a.anchored || b.recipeish - a.recipeish || b.length - a.length,
    )[0];

  const caption = best?.caption ?? "";
  const author = extractAuthor(caption);

  return {
    caption: stripAuthorSuffix(caption),
    author,
    pageTitle: null,
    candidateCount: cleaned.length,
  };
}

/** The truncated og:description prefix, minus the "… See more" tail, used as a caption anchor. */
function captionAnchor(raw: string | null): string | null {
  if (!raw) return null;
  const text = compareText(cleanCaption(decodeJsonEscapes(decodeHtmlEntities(raw))))
    .replace(/\s*(?:\.\.\.|…)\s*(?:See more|הצג עוד|עוד)?\s*$/i, "")
    .trim()
    // Backslashes survive HTML/JSON round-trips differently ("2\1" vs "2\\1"); they carry no
    // identity value for matching, so ignore them.
    .replace(/\\/g, "");
  if (text.length < 20) return null;

  // A prefix is enough: og:description is truncated, and its punctuation/escaping can differ
  // from the embedded copy later in the text. Cutting by code point keeps emoji intact.
  return Array.from(text).slice(0, 80).join("");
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

function compareText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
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
 * Every owner/account name Facebook embeds for the post. Reels expose the author only in the
 * caption credit; video pages also embeds `"owner":{…,"name":"…"}` and `owner_as_page.name`.
 */
export function extractOwnerNames(html: string): string[] {
  const collect = (patterns: RegExp[]): string[] => {
    const names = new Set<string>();
    for (const pattern of patterns) {
      for (const match of html.matchAll(pattern)) {
        const name = decodeHtmlEntities(decodeJsonEscapes(match[1])).trim();
        if (name !== "") names.add(name);
      }
    }
    return [...names];
  };

  // Strong signals: the owner explicitly flagged as the video's owner, the owner's page identity,
  // and Facebook's "video_owner" field. Plain "owner" blocks also appear on related videos, so
  // they are only a fallback for pages that expose neither strong signal.
  const strong = collect([
    /"owner":\{(?=[^{}]{0,500}?"__isVideoOwner")[^{}]{0,500}?"name":"((?:[^"\\]|\\.){1,120})"/g,
    /"owner_as_page":\{[^{}]{0,200}?"name":"((?:[^"\\]|\\.){1,120})"/g,
    /"video_owner":\{[^{}]{0,400}?"name":"((?:[^"\\]|\\.){1,120})"/g,
  ]);

  // Post pages expose the publishing Page as the title prefix ("Page name - post text").
  const pageName = extractPageNameFromTitle(html);
  if (pageName !== null && !strong.includes(pageName)) strong.push(pageName);

  if (strong.length > 0) return strong;

  return collect([/"owner":\{[^{}]{0,500}?"name":"((?:[^"\\]|\\.){1,120})"/g]);
}

/**
 * "Post" permalinks are titled "<Page name> - <post text>" while the same page's video/reel
 * titles start with the caption. Returns the Page name only when the title clearly starts with
 * the Open Graph title followed by a separator.
 */
function extractPageNameFromTitle(html: string): string | null {
  const ogMatch = html.match(
    /<meta[^>]+(?:property|name)=["']og:title["'][^>]*content=["']([^"']*)["']/i,
  );
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!ogMatch || !titleMatch) return null;

  const ogTitle = cleanText(decodeHtmlEntities(ogMatch[1]));
  const title = cleanText(decodeHtmlEntities(titleMatch[1]));
  if (ogTitle === "" || /^facebook$/i.test(ogTitle)) return null;

  if (title === ogTitle) return ogTitle;
  const rest = title.slice(ogTitle.length);
  if (title.startsWith(ogTitle) && /^[\s]*[-|–—:]/.test(rest)) return ogTitle;
  return null;
}

function cleanText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/**
 * The page embeds the post owner as JSON, e.g. `"owner":{"__typename":"User","id":"…","name":"…"}`.
 * For reels this is the only place the real author name appears (the URL has no handle).
 */
export function extractOwnerName(html: string): string | null {
  return extractOwnerNames(html)[0] ?? null;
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

export type FacebookComment = {
  id: string | null;
  author: string;
  authorId: string | null;
  authorUrl: string | null;
  text: string;
  isReply: boolean;
};

/**
 * Reads the comments Facebook server-renders into the page JSON.
 *
 * The public payload contains a handful of top comments (and any replies included with them) —
 * not the full thread. Reels contain none; their canonical watch/video page does. Comments are
 * found by walking the embedded JSON rather than by regex so that nested replies and renamed
 * GraphQL fields are handled consistently.
 */
export function extractFacebookComments(html: string): FacebookComment[] {
  if (!html.includes('"__typename":"Comment"')) return [];

  const $ = cheerio.load(html);
  const comments: FacebookComment[] = [];
  const seenIds = new Set<string>();
  const seenText = new Set<string>();
  const visited = new Set<unknown>();

  const visit = (value: unknown, depth: number): void => {
    if (depth > 80 || value === null || typeof value !== "object" || visited.has(value)) return;
    visited.add(value);

    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }

    const object = value as Record<string, unknown>;

    if (object.__typename === "Comment") {
      const comment = readComment(object);
      if (comment) {
        // The same comment appears in several payloads (edges, parent shells); keep one copy.
        const textKey = `${comment.author}\u0000${comment.text}`;
        if (!(comment.id && seenIds.has(comment.id)) && !seenText.has(textKey)) {
          if (comment.id) seenIds.add(comment.id);
          seenText.add(textKey);
          comments.push(comment);
        }
      }
    }

    for (const key of Object.keys(object)) visit(object[key], depth + 1);
  };

  for (const element of $("script").toArray()) {
    const raw = $(element).html() ?? "";
    if (!raw.includes('"__typename":"Comment"')) continue;
    try {
      visit(JSON.parse(raw), 0);
    } catch {
      // Not a JSON payload (e.g. a JS module) — skip it.
    }
  }

  return comments;
}

function readComment(object: Record<string, unknown>): FacebookComment | null {
  const author = object.author as Record<string, unknown> | undefined;
  if (!author || typeof author.name !== "string") return null;

  const text = readCommentText(object);
  if (text === "") return null;

  const depth = typeof object.depth === "number" ? object.depth : 0;

  return {
    id: typeof object.id === "string" ? object.id : null,
    author: decodeHtmlEntities(author.name).trim(),
    authorId: typeof author.id === "string" ? author.id : null,
    authorUrl: typeof author.url === "string" ? author.url : null,
    text,
    isReply: depth > 0 || Boolean(object.comment_direct_parent),
  };
}

function readCommentText(comment: Record<string, unknown>): string {
  for (const key of ["preferred_body", "body", "message"]) {
    const value = comment[key] as unknown;
    const text =
      typeof value === "string"
        ? value
        : value && typeof value === "object" && typeof (value as { text?: unknown }).text === "string"
          ? ((value as { text: string }).text)
          : "";
    if (text.trim() !== "") return decodeHtmlEntities(text).replace(/\r/g, "").trim();
  }
  return "";
}

/**
 * Aliases the post is published under. A caption credit is only used when no owner name is
 * exposed: a sponsored caption may credit a brand, which is not the account that published it.
 */
export function buildAuthorAliases(input: {
  captionAuthor?: string | null;
  ownerNames?: string[];
  handle?: string | null;
}): string[] {
  const names = [...(input.ownerNames ?? [])];
  if (names.length === 0 && input.captionAuthor) names.push(input.captionAuthor);

  const aliases = new Set<string>();
  const add = (value: string) => {
    const trimmed = value.trim();
    if (trimmed.length >= 2) aliases.add(trimmed);
  };

  for (const name of names) {
    add(name);
    // "רובי מיכאל - Rubi Michael" is one account exposed under two spellings.
    for (const part of name.split(/\s[-|/]\s/)) add(part);
  }
  if (input.handle) add(input.handle);

  return [...aliases];
}

/**
 * Comments written by the post's own author, ranked as recipe candidates (recipe-looking text
 * first, then comments carrying links, then longest). Both top-level comments and nested replies
 * are eligible — the recipe is often the author's reply to someone.
 */
export function extractFacebookAuthorComments(
  html: string,
  aliases: string[],
): { comments: SourceComment[]; visibleCount: number } {
  const visible = extractFacebookComments(html);
  const matched = visible
    .filter((comment) => matchesAuthor(comment, aliases))
    .map<SourceComment>((comment) => ({
      id: comment.id,
      text: comment.text,
      author: comment.author,
      authorUrl: comment.authorUrl,
      isReply: comment.isReply,
      links: extractCaptionLinks(comment.text),
    }));

  return {
    comments: rankComments(matched),
    visibleCount: visible.length,
  };
}

function rankComments(comments: SourceComment[]): SourceComment[] {
  const score = (comment: SourceComment): number =>
    RECIPE_STRUCTURE.test(comment.text) ? 2 : RECIPE_MARKERS.test(comment.text) ? 1 : 0;

  return [...comments].sort(
    (a, b) =>
      score(b) - score(a) ||
      Number(b.links.length > 0) - Number(a.links.length > 0) ||
      b.text.length - a.text.length,
  );
}

function matchesAuthor(comment: FacebookComment, aliases: string[]): boolean {
  const names = [comment.author, profileSlug(comment.authorUrl)].filter(
    (value): value is string => typeof value === "string" && value !== "",
  );

  for (const candidate of names) {
    const normalizedCandidate = normalizeAlias(candidate);
    if (normalizedCandidate.length < 3) continue;

    for (const alias of aliases) {
      const normalizedAlias = normalizeAlias(alias);
      if (normalizedAlias.length < 3) continue;
      if (normalizedCandidate === normalizedAlias) return true;
      if (
        normalizedCandidate.length >= 6 &&
        normalizedAlias.length >= 6 &&
        (normalizedCandidate.includes(normalizedAlias) ||
          normalizedAlias.includes(normalizedCandidate))
      ) {
        return true;
      }
    }
  }

  return false;
}

function profileSlug(authorUrl: string | null): string | null {
  if (!authorUrl) return null;
  try {
    const url = new URL(authorUrl);
    const id = url.searchParams.get("id");
    if (url.pathname.includes("profile.php") && id) return id;
    const parts = url.pathname.split("/").filter(Boolean);
    // /people/<name>/<id> — the id is the stable part, the name is display text.
    if (parts[0] === "people" && parts.length > 1) return parts[parts.length - 1] ?? null;
    return parts[0] ?? null;
  } catch {
    return null;
  }
}

function normalizeAlias(value: string): string {
  return value
    .toLocaleLowerCase()
    .replace(new RegExp("[^\\p{L}\\p{N}]+", "gu"), "");
}

/**
 * Fetches a page with a fuller comment surface (a video's canonical watch page) and returns the
 * post author's visible comments. Owner names on that page are merged into the alias list, so a
 * reel whose caption carried no name can still recognise its author.
 */
export async function fetchFacebookAuthorComments(options: {
  url: string;
  aliases: string[];
  fetchImpl?: FetchLike;
}): Promise<{ comments: SourceComment[]; visibleCount: number; aliases: string[] }> {
  const page = await fetchHtml(options.url, { fetchImpl: options.fetchImpl });

  const extraAliases = buildAuthorAliases({
    ownerNames: extractOwnerNames(page.html),
    handle: accountHandleFromUrl(page.finalUrl),
  });
  const aliases = [...new Set([...options.aliases, ...extraAliases])];
  const { comments, visibleCount } = extractFacebookAuthorComments(page.html, aliases);

  return { comments, visibleCount, aliases };
}

export async function fetchFacebookSource(
  rawUrl: string,
  deps: { fetchImpl?: FetchLike; baseUrl?: string } = {},
): Promise<SourceContent> {
  const page = await fetchHtml(rawUrl, { fetchImpl: deps.fetchImpl });
  const finalUrl = page.finalUrl;
  const parsedUrl = new URL(finalUrl);

  const { sourceType, externalId } = classifyFacebookUrl(parsedUrl);
  // Comments first: their bodies also appear as `"text":"…"` blobs, and the caption extractor
  // must not mistake an author's comment for the caption.
  const visible = extractFacebookComments(page.html);
  const extracted = extractFacebookCaption(page.html, {
    excludeTexts: visible.map((comment) => comment.text),
  });
  const caption = extracted.caption;
  const ownerNames = extractOwnerNames(page.html);
  const handle = accountHandleFromUrl(finalUrl);
  // Prefer the author credit in the caption, then the post owner from the page JSON, then the
  // handle in the URL (reels have none).
  const author = extracted.author ?? ownerNames[0] ?? handle;

  const aliases = buildAuthorAliases({
    captionAuthor: extracted.author,
    ownerNames,
    handle,
  });
  const authorComments = rankComments(
    visible
      .filter((comment) => matchesAuthor(comment, aliases))
      .map<SourceComment>((comment) => ({
        id: comment.id,
        text: comment.text,
        author: comment.author,
        authorUrl: comment.authorUrl,
        isReply: comment.isReply,
        links: extractCaptionLinks(comment.text),
      })),
  );

  // Reel pages carry no comments; the canonical video page does. Only offered when the current
  // page exposed nothing, so a video/post page is never fetched twice for the same comments.
  const commentPage =
    sourceType === "VIDEO" && externalId && /^\d+$/.test(externalId) && visible.length === 0
      ? `https://www.facebook.com/watch/?v=${externalId}`
      : null;

  const accessStatus: AccessStatus =
    caption.length >= 30 || visible.length > 0 || ownerNames.length > 0 ? "SUCCESS" : "PARTIAL";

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
    authorComments,
    commentsUrl: commentPage,
    authorAliases: aliases,
    visibleCommentCount: visible.length,
  };
}
