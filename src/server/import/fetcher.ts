import type { LookupFunction } from "node:net";

import { Agent, fetch as undiciFetch } from "undici";

import { ImportFailure } from "./errors";
import { createSafeLookup, validateImportUrl } from "./url-guard";

/**
 * SSRF-safe HTML fetcher.
 *
 * - Every hop (initial URL *and* each redirect target) goes through `validateImportUrl`.
 * - Connections are made through an undici Agent whose DNS lookup refuses private/
 *   loopback/link-local/metadata addresses, which closes DNS-rebinding (the socket connects
 *   to an address that was already vetted).
 * - Requests carry a deadline, a redirect cap, and a response-size cap; only HTML is accepted.
 */

export type FetchResponseLike = {
  status: number;
  headers: { get(name: string): string | null };
  body: ReadableStream<Uint8Array> | null;
};

export type FetchLike = (
  url: URL,
  init: {
    method: "GET";
    redirect: "manual";
    headers: Record<string, string>;
    signal: AbortSignal;
    dispatcher?: unknown;
  },
) => Promise<FetchResponseLike>;

export type FetchedPage = {
  finalUrl: string;
  status: number;
  contentType: string;
  html: string;
  bytes: number;
  redirects: number;
};

export type FetchedText = {
  finalUrl: string;
  status: number;
  contentType: string;
  text: string;
  bytes: number;
  redirects: number;
};

type FetchTextOptions = {
  fetchImpl?: FetchLike;
  accept: string;
  allowedContentTypes: string[];
};

type FetchResourceOptions = FetchTextOptions & {
  maxBytes?: number;
};

export type FetchedResource = {
  finalUrl: string;
  status: number;
  contentType: string;
  bytes: Uint8Array;
  redirects: number;
};

const MAX_REDIRECTS = 3;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 5_000_000;
const DEFAULT_USER_AGENT =
  "SavoraBot/0.1 (personal recipe archive; single user, one page per request)";

const HTML_CONTENT_TYPES = ["text/html", "application/xhtml+xml"];

export function fetchLimits(): { timeoutMs: number; maxBytes: number; userAgent: string } {
  return {
    timeoutMs: positiveInt(process.env.IMPORT_TIMEOUT_MS, DEFAULT_TIMEOUT_MS),
    maxBytes: positiveInt(process.env.IMPORT_MAX_BYTES, DEFAULT_MAX_BYTES),
    userAgent: process.env.IMPORT_USER_AGENT?.trim() || DEFAULT_USER_AGENT,
  };
}

let cachedDispatcher: Agent | undefined;

function getDispatcher(): Agent {
  if (!cachedDispatcher) {
    cachedDispatcher = new Agent({
      connect: {
        lookup: createSafeLookup() as unknown as LookupFunction,
        timeout: DEFAULT_TIMEOUT_MS,
      },
      headersTimeout: DEFAULT_TIMEOUT_MS + 2_000,
      bodyTimeout: DEFAULT_TIMEOUT_MS + 2_000,
    });
  }
  return cachedDispatcher;
}

const defaultFetch: FetchLike = (url, init) =>
  undiciFetch(url, {
    method: init.method,
    redirect: init.redirect,
    headers: init.headers,
    signal: init.signal,
    dispatcher: getDispatcher(),
  }) as unknown as Promise<FetchResponseLike>;

export async function fetchHtml(
  rawUrl: string,
  options: { fetchImpl?: FetchLike } = {},
): Promise<FetchedPage> {
  return fetchTextResource(rawUrl, {
    fetchImpl: options.fetchImpl,
    accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
    allowedContentTypes: HTML_CONTENT_TYPES,
  });
}

/** Fetch a JSON/text resource through the same SSRF, redirect, size and timeout guards. */
export async function fetchJson(
  rawUrl: string,
  options: { fetchImpl?: FetchLike } = {},
): Promise<FetchedText> {
  const page = await fetchTextResource(rawUrl, {
    fetchImpl: options.fetchImpl,
    accept: "application/json,text/plain;q=0.9,*/*;q=0.1",
    allowedContentTypes: ["application/json", "+json", "text/plain"],
  });
  return {
    finalUrl: page.finalUrl,
    status: page.status,
    contentType: page.contentType,
    text: page.html,
    bytes: page.bytes,
    redirects: page.redirects,
  };
}

/** Fetch an image through the same SSRF, redirect, size and timeout guards as HTML. */
export async function fetchImage(
  rawUrl: string,
  options: { fetchImpl?: FetchLike } = {},
): Promise<FetchedResource> {
  return fetchResource(rawUrl, {
    fetchImpl: options.fetchImpl,
    accept: "image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.1",
    allowedContentTypes: ["image/jpeg", "image/png", "image/webp", "image/gif"],
    maxBytes: 8_000_000,
  });
}

async function fetchTextResource(rawUrl: string, options: FetchTextOptions): Promise<FetchedPage> {
  const resource = await fetchResource(rawUrl, options);
  return {
    finalUrl: resource.finalUrl,
    status: resource.status,
    contentType: resource.contentType,
    html: decode(resource.bytes, resource.contentType),
    bytes: resource.bytes.byteLength,
    redirects: resource.redirects,
  };
}

async function fetchResource(
  rawUrl: string,
  options: FetchResourceOptions,
): Promise<FetchedResource> {
  const { timeoutMs, maxBytes: limitBytes, userAgent } = fetchLimits();
  const maxBytes = options.maxBytes ?? limitBytes;
  const fetchImpl = options.fetchImpl ?? defaultFetch;
  const deadline = Date.now() + timeoutMs;

  let currentUrl = rawUrl;
  let redirects = 0;

  for (;;) {
    const validated = validateImportUrl(currentUrl);
    if (!validated.ok) {
      throw new ImportFailure(validated.code, "FETCH_SOURCE");
    }

    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) throw new ImportFailure("FETCH_TIMEOUT", "FETCH_SOURCE");

    let response: FetchResponseLike;
    try {
      response = await fetchImpl(validated.url, {
        method: "GET",
        redirect: "manual",
        headers: {
          "user-agent": userAgent,
          accept: options.accept,
          "accept-language": "he,en;q=0.8",
        },
        signal: AbortSignal.timeout(remainingMs),
      });
    } catch (error) {
      if (error instanceof ImportFailure) throw error;
      if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
        throw new ImportFailure("FETCH_TIMEOUT", "FETCH_SOURCE");
      }
      throw new ImportFailure("FETCH_FAILED", "FETCH_SOURCE");
    }

    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400) {
      await discardBody(response);
      if (!location) throw new ImportFailure("HTTP_ERROR", "FETCH_SOURCE");
      redirects += 1;
      if (redirects > MAX_REDIRECTS) {
        throw new ImportFailure("TOO_MANY_REDIRECTS", "FETCH_SOURCE");
      }
      currentUrl = resolveRedirect(location, validated.url);
      continue;
    }

    if (response.status === 401 || response.status === 403 || response.status === 451) {
      await discardBody(response);
      throw new ImportFailure("BLOCKED_URL", "FETCH_SOURCE");
    }
    if (response.status >= 400) {
      await discardBody(response);
      throw new ImportFailure("HTTP_ERROR", "FETCH_SOURCE");
    }

    const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
    if (
      contentType !== "" &&
      !options.allowedContentTypes.some((type) => contentType.includes(type))
    ) {
      await discardBody(response);
      throw new ImportFailure("NOT_HTML", "FETCH_SOURCE");
    }

    const declaredLength = Number(response.headers.get("content-length") ?? "");
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      await discardBody(response);
      throw new ImportFailure("FETCH_TOO_LARGE", "FETCH_SOURCE");
    }

    const bytes = await readBody(response, maxBytes);

    return {
      finalUrl: validated.url.toString(),
      status: response.status,
      contentType,
      bytes,
      redirects,
    };
  }
}

function resolveRedirect(location: string, base: URL): string {
  try {
    return new URL(location, base).toString();
  } catch {
    throw new ImportFailure("INVALID_URL", "FETCH_SOURCE");
  }
}

async function discardBody(response: FetchResponseLike): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // Nothing to clean up.
  }
}

async function readBody(
  response: FetchResponseLike,
  maxBytes: number,
): Promise<Uint8Array> {
  if (!response.body) {
    return new Uint8Array();
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new ImportFailure("FETCH_TOO_LARGE", "FETCH_SOURCE");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock?.();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return merged;
}

function decode(bytes: Uint8Array, contentType: string): string {
  const charset = contentType.match(/charset=([^;]+)/i)?.[1]?.trim().replace(/["']/g, "");
  let decoder: TextDecoder;

  try {
    decoder = charset && charset.toLowerCase() !== "utf-8" ? new TextDecoder(charset) : new TextDecoder("utf-8");
  } catch {
    decoder = new TextDecoder("utf-8");
  }

  return decoder.decode(bytes).replace(/^\uFEFF/, "");
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}
