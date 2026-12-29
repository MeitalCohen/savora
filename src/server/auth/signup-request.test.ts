import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import { createSignupApprovalRequest } from "./signup-request";

const previousSignupEnabled = process.env.SIGNUP_ENABLED;

beforeEach(async () => {
  process.env.SIGNUP_ENABLED = "false";
  await prisma.issueReport.deleteMany();
  await prisma.activityLog.deleteMany();
  await prisma.user.deleteMany();
});

afterEach(() => {
  if (previousSignupEnabled === undefined) delete process.env.SIGNUP_ENABLED;
  else process.env.SIGNUP_ENABLED = previousSignupEnabled;
});

describe("createSignupApprovalRequest", () => {
  it("creates an admin request containing the visitor's email", async () => {
    const result = await createSignupApprovalRequest({
      email: "  New.User@Example.com ",
      username: "Dana",
      note: "חברה של מיטל",
      userAgent: "test-agent",
    });

    expect(result).toEqual({ ok: true, id: expect.any(String) });
    if (!result.ok) return;

    const report = await prisma.issueReport.findUniqueOrThrow({
      where: { id: result.id },
    });
    expect(report).toMatchObject({
      userId: null,
      category: "OTHER",
      source: "SIGNUP",
      pageUrl: "/signup",
      errorCode: "SIGNUP_DISABLED",
      userAgent: "test-agent",
      status: "OPEN",
    });
    expect(report.subject).toContain("new.user@example.com");
    expect(report.message).toContain("new.user@example.com");
    expect(report.message).toContain("dana");
    expect(report.message).toContain("חברה של מיטל");
  });

  it("reuses an open request for the same email instead of duplicating it", async () => {
    const first = await createSignupApprovalRequest({ email: "dana@example.com" });
    const second = await createSignupApprovalRequest({ email: "DANA@example.com" });

    expect(second).toEqual(first);
    await expect(
      prisma.issueReport.count({ where: { source: "SIGNUP" } }),
    ).resolves.toBe(1);
  });

  it("rejects invalid email, an existing account, and calls while signup is open", async () => {
    await expect(createSignupApprovalRequest({ email: "not-an-email" })).resolves.toEqual({
      ok: false,
      reason: "invalidEmail",
    });

    await prisma.user.create({
      data: {
        username: "existing",
        email: "existing@example.com",
        displayName: "Existing",
        passwordHash: "scrypt$test",
      },
    });
    await expect(
      createSignupApprovalRequest({ email: "existing@example.com" }),
    ).resolves.toEqual({ ok: false, reason: "accountExists" });

    process.env.SIGNUP_ENABLED = "true";
    await expect(
      createSignupApprovalRequest({ email: "new@example.com" }),
    ).resolves.toEqual({ ok: false, reason: "signupOpen" });
  });
});
