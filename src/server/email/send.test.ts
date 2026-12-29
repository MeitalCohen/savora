import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isEmailDeliveryConfigured, sendEmail } from "./send";

const originalEnv = {
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  EMAIL_FROM: process.env.EMAIL_FROM,
};

function restoreEnv(name: keyof typeof originalEnv): void {
  const value = originalEnv[name];
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

const message = {
  to: "meital@example.com",
  subject: "subject",
  html: "<p>hello</p>",
  text: "hello",
};

beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test_key";
  process.env.EMAIL_FROM = "Savora <no-reply@savora.test>";
});

afterEach(() => {
  vi.unstubAllGlobals();
  restoreEnv("RESEND_API_KEY");
  restoreEnv("EMAIL_FROM");
});

describe("sendEmail", () => {
  it("reports notConfigured when the key or sender is missing", async () => {
    delete process.env.RESEND_API_KEY;
    expect(isEmailDeliveryConfigured()).toBe(false);
    await expect(sendEmail(message)).resolves.toEqual({ ok: false, reason: "notConfigured" });
  });

  it("posts the message to Resend with the API key", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(sendEmail(message)).resolves.toEqual({ ok: true });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer re_test_key");
    expect(JSON.parse(String(init.body))).toEqual({
      from: "Savora <no-reply@savora.test>",
      to: [message.to],
      subject: message.subject,
      html: message.html,
      text: message.text,
    });
  });

  it("reports failed when Resend rejects the message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("{}", { status: 422 })),
    );
    await expect(sendEmail(message)).resolves.toEqual({ ok: false, reason: "failed" });
  });

  it("reports failed without throwing when the request itself errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));
    await expect(sendEmail(message)).resolves.toEqual({ ok: false, reason: "failed" });
  });
});
