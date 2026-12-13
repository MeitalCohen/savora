import { afterEach, describe, expect, it, vi } from "vitest";

import { ImportFailure } from "./errors";
import { fetchHtml, type FetchLike, type FetchResponseLike } from "./fetcher";

function fakeResponse(
  body: string | ReadableStream<Uint8Array>,
  init: { status?: number; headers?: Record<string, string> } = {},
): FetchResponseLike {
  const headers = new Map(
    Object.entries(init.headers ?? {}).map(([key, value]) => [key.toLowerCase(), value]),
  );

  return {
    status: init.status ?? 200,
    headers: { get: (name: string) => headers.get(name.toLowerCase()) ?? null },
    body:
      typeof body === "string"
        ? (new Response(body).body as ReadableStream<Uint8Array>)
        : body,
  };
}

async function failureOf(promise: Promise<unknown>): Promise<ImportFailure> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ImportFailure);
    return error as ImportFailure;
  }
  throw new Error("expected the fetch to fail");
}

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

const originalMaxBytes = process.env.IMPORT_MAX_BYTES;

afterEach(() => {
  if (originalMaxBytes === undefined) delete process.env.IMPORT_MAX_BYTES;
  else process.env.IMPORT_MAX_BYTES = originalMaxBytes;
});

describe("fetchHtml — success paths", () => {
  it("returns the page with the final URL and size", async () => {
    const page = await fetchHtml("https://example.com/recipe", {
      fetchImpl: async () => fakeResponse("<html>ok</html>", { headers: { "content-type": "text/html" } }),
    });

    expect(page.html).toBe("<html>ok</html>");
    expect(page.finalUrl).toBe("https://example.com/recipe");
    expect(page.status).toBe(200);
    expect(page.bytes).toBeGreaterThan(0);
    expect(page.redirects).toBe(0);
  });

  it("follows redirects one hop at a time and validates each target", async () => {
    const calls: string[] = [];
    const fetchImpl: FetchLike = async (url) => {
      calls.push(url.toString());
      if (calls.length === 1) {
        return fakeResponse("", { status: 302, headers: { location: "/moved/recipe" } });
      }
      return fakeResponse("<html>final</html>", { headers: { "content-type": "text/html" } });
    };

    const page = await fetchHtml("https://example.com/recipe", { fetchImpl });

    expect(calls).toEqual(["https://example.com/recipe", "https://example.com/moved/recipe"]);
    expect(page.finalUrl).toBe("https://example.com/moved/recipe");
    expect(page.redirects).toBe(1);
  });

  it("accepts a response without a content-type", async () => {
    const page = await fetchHtml("https://example.com/recipe", {
      fetchImpl: async () => fakeResponse("<html>ok</html>"),
    });
    expect(page.html).toContain("ok");
  });
});

describe("fetchHtml — refusals", () => {
  it("refuses a private redirect target", async () => {
    const fetchImpl: FetchLike = async () =>
      fakeResponse("", { status: 302, headers: { location: "http://127.0.0.1/admin" } });

    const failure = await failureOf(fetchHtml("https://example.com/recipe", { fetchImpl }));
    expect(failure.code).toBe("BLOCKED_URL");
  });

  it("refuses a private URL before any network call", async () => {
    const fetchImpl = vi.fn<FetchLike>();

    const failure = await failureOf(fetchHtml("http://169.254.169.254/latest", { fetchImpl }));
    expect(failure.code).toBe("BLOCKED_URL");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("stops after too many redirects", async () => {
    const fetchImpl: FetchLike = async () =>
      fakeResponse("", { status: 301, headers: { location: "https://example.com/loop" } });

    const failure = await failureOf(fetchHtml("https://example.com/recipe", { fetchImpl }));
    expect(failure.code).toBe("TOO_MANY_REDIRECTS");
  });

  it("treats a redirect without a location as an error", async () => {
    const failure = await failureOf(
      fetchHtml("https://example.com/recipe", {
        fetchImpl: async () => fakeResponse("", { status: 302 }),
      }),
    );
    expect(failure.code).toBe("HTTP_ERROR");
  });

  it("maps 401/403/451 to a blocked import", async () => {
    for (const status of [401, 403, 451]) {
      const failure = await failureOf(
        fetchHtml("https://example.com/recipe", {
          fetchImpl: async () => fakeResponse("", { status }),
        }),
      );
      expect(failure.code).toBe("BLOCKED_URL");
    }
  });

  it("maps other HTTP errors to HTTP_ERROR", async () => {
    for (const status of [404, 410, 500, 503]) {
      const failure = await failureOf(
        fetchHtml("https://example.com/recipe", {
          fetchImpl: async () => fakeResponse("", { status }),
        }),
      );
      expect(failure.code).toBe("HTTP_ERROR");
    }
  });

  it("rejects non-HTML responses", async () => {
    for (const contentType of ["application/pdf", "image/jpeg", "application/json"]) {
      const failure = await failureOf(
        fetchHtml("https://example.com/recipe", {
          fetchImpl: async () => fakeResponse("%PDF", { headers: { "content-type": contentType } }),
        }),
      );
      expect(failure.code).toBe("NOT_HTML");
    }
  });

  it("rejects a page that declares itself too large", async () => {
    const failure = await failureOf(
      fetchHtml("https://example.com/recipe", {
        fetchImpl: async () =>
          fakeResponse("<html>ok</html>", {
            headers: { "content-type": "text/html", "content-length": "999999999" },
          }),
      }),
    );
    expect(failure.code).toBe("FETCH_TOO_LARGE");
  });

  it("stops while streaming a body that grows past the cap", async () => {
    process.env.IMPORT_MAX_BYTES = "50";

    const failure = await failureOf(
      fetchHtml("https://example.com/recipe", {
        fetchImpl: async () =>
          fakeResponse(streamOf(["a".repeat(40), "b".repeat(40)]), {
            headers: { "content-type": "text/html" },
          }),
      }),
    );
    expect(failure.code).toBe("FETCH_TOO_LARGE");
  });
});

describe("fetchHtml — transport failures", () => {
  it("reports a timeout", async () => {
    const failure = await failureOf(
      fetchHtml("https://example.com/recipe", {
        fetchImpl: async () => {
          throw new DOMException("The operation timed out.", "TimeoutError");
        },
      }),
    );
    expect(failure.code).toBe("FETCH_TIMEOUT");
  });

  it("reports a connection failure", async () => {
    const failure = await failureOf(
      fetchHtml("https://example.com/recipe", {
        fetchImpl: async () => {
          throw new TypeError("fetch failed");
        },
      }),
    );
    expect(failure.code).toBe("FETCH_FAILED");
  });

  it("sends an honest user agent and accepts HTML", async () => {
    let capturedHeaders: Record<string, string> = {};
    await fetchHtml("https://example.com/recipe", {
      fetchImpl: async (_url, init) => {
        capturedHeaders = init.headers;
        return fakeResponse("<html>ok</html>", { headers: { "content-type": "text/html" } });
      },
    });

    expect(capturedHeaders["user-agent"]).toContain("RecipeLibraryBot");
    expect(capturedHeaders.accept).toContain("text/html");
  });
});
