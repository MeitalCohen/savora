import { timingSafeEqual } from "node:crypto";
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from "node:http";

/**
 * Small HTTP helpers shared by the per-channel webhook/health servers. They contain no channel
 * specifics: Telegram checks a secret header, WhatsApp will verify an HMAC signature over the raw
 * body and answer a GET challenge — both build on these primitives.
 */

export const MAX_WEBHOOK_BODY_BYTES = 1_048_576;

/** Thrown by `readBody` once a request exceeds the configured byte cap. */
export class BodyTooLargeError extends Error {
  constructor() {
    super("request body too large");
    this.name = "BodyTooLargeError";
  }
}

export async function readBody(req: IncomingMessage, maxBytes: number): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += buffer.length;
    if (total > maxBytes) throw new BodyTooLargeError();
    chunks.push(buffer);
  }

  return Buffer.concat(chunks).toString("utf8");
}

/** First value of a possibly repeated request header, or null when absent. */
export function headerValue(
  value: string | string[] | undefined,
): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/** Header lookup by lower-case name. */
export function headerFrom(
  headers: IncomingHttpHeaders,
  name: string,
): string | null {
  return headerValue(headers[name.toLowerCase()]);
}

/** Constant-time string comparison for shared secrets and signatures. */
export function secretsEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/** Request URL resolved against the Host header (for routing by pathname). */
export function requestUrl(req: IncomingMessage): URL {
  return new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
}

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

/** Plain-text response, used for webhook verification challenges (e.g. Meta's hub.challenge). */
export function sendText(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, {
    "content-type": "text/plain; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}
