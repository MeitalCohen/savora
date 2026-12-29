import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { signSessionToken } from "@/server/auth/session-token";

import { proxy } from "./proxy";

describe("proxy auth gate", () => {
  it("lets /login through even when the cookie carries a valid-looking token", async () => {
    const token = await signSessionToken("user_123", 5);
    const request = new NextRequest("http://localhost/login?next=%2Frecipes%2F1", {
      headers: { cookie: `rl_session=${token}` },
    });

    const response = await proxy(request);
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("lets the signup page through without a session", async () => {
    const request = new NextRequest("http://localhost/signup?next=%2Frecipes%2F1");
    const response = await proxy(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("lets the forgot-password page through without a session", async () => {
    const request = new NextRequest("http://localhost/forgot-password");
    const response = await proxy(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("lets the password-reset link through without a session", async () => {
    const request = new NextRequest("http://localhost/reset-password?token=abc");
    const response = await proxy(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("lets the public offline reader shell through without a session", async () => {
    const request = new NextRequest("http://localhost/offline?path=%2Frecipes%2Fabc");
    const response = await proxy(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("redirects a protected page without a session to /login with the deep link", async () => {
    const request = new NextRequest("http://localhost/recipes/abc?x=1");
    const response = await proxy(request);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost/login?next=%2Frecipes%2Fabc%3Fx%3D1",
    );
  });

  it("allows a protected page through when the token is signed and unexpired", async () => {
    const token = await signSessionToken("user_123", 0);
    const request = new NextRequest("http://localhost/recipes/abc", {
      headers: { cookie: `rl_session=${token}` },
    });

    const response = await proxy(request);
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });
});
