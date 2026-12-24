import { beforeEach, describe, expect, it } from "vitest";

import { hashPassword } from "@/server/auth/password";
import { prisma } from "@/server/db";

import {
  addIssueReportMessage,
  countIssueReports,
  countOpenIssueReports,
  createIssueReport,
  getIssueReport,
  getUserIssueReport,
  listIssueReports,
  listUserIssueReports,
  saveIssueReportNote,
  updateIssueReportStatus,
} from "./service";

async function resetDatabase(): Promise<void> {
  await prisma.issueReport.deleteMany();
  await prisma.activityLog.deleteMany();
  await prisma.user.deleteMany();
}

async function createUser(
  username: string,
  options: { isAdmin?: boolean } = {},
): Promise<string> {
  const user = await prisma.user.create({
    data: {
      username,
      email: `${username}@test.invalid`,
      displayName: username,
      passwordHash: await hashPassword("password-1234"),
      isAdmin: options.isAdmin ?? false,
    },
    select: { id: true },
  });
  return user.id;
}

beforeEach(async () => {
  await resetDatabase();
});

describe("issue reports", () => {
  it("creates a report with the captured error context and logs it", async () => {
    const userId = await createUser("reporter");

    const created = await createIssueReport({
      userId,
      category: "BUG",
      subject: "הייבוא נכשל",
      message: "ניסיתי לייבא קישור וקיבלתי שגיאה",
      source: "IMPORT",
      pageUrl: "/import/job-1",
      errorCode: "HTTP_ERROR",
      errorMessage: "האתר החזיר שגיאה",
      userAgent: "test-agent",
    });

    const report = await getIssueReport(created.id);
    expect(report).toMatchObject({
      category: "BUG",
      subject: "הייבוא נכשל",
      message: "ניסיתי לייבא קישור וקיבלתי שגיאה",
      source: "IMPORT",
      pageUrl: "/import/job-1",
      errorCode: "HTTP_ERROR",
      errorMessage: "האתר החזיר שגיאה",
      userAgent: "test-agent",
      status: "OPEN",
      adminNote: null,
      resolvedAt: null,
      reporter: { id: userId, username: "reporter" },
    });

    const activity = await prisma.activityLog.findFirst({
      where: { action: "ISSUE_REPORTED", targetId: created.id },
    });
    expect(activity).not.toBeNull();
    expect(activity?.userId).toBe(userId);
  });

  it("survives account deletion while keeping the captured context", async () => {
    const userId = await createUser("leaving");
    const created = await createIssueReport({
      userId,
      category: "BUG",
      subject: "שגיאה",
      message: "משהו נשבר",
      errorCode: "UNKNOWN",
    });

    await prisma.user.delete({ where: { id: userId } });

    const report = await getIssueReport(created.id);
    expect(report).not.toBeNull();
    expect(report?.reporter).toBeNull();
    expect(report?.errorCode).toBe("UNKNOWN");
  });

  it("lists, filters, paginates, and counts reports for the admin", async () => {
    const userA = await createUser("alice");
    const userB = await createUser("bob");

    await createIssueReport({
      userId: userA,
      category: "BUG",
      subject: "ראשונה",
      message: "תיאור",
    });
    const second = await createIssueReport({
      userId: userB,
      category: "CONTENT",
      subject: "שנייה",
      message: "תיאור",
    });
    await createIssueReport({
      userId: userB,
      category: "SUGGESTION",
      subject: "שלישית",
      message: "תיאור",
    });

    const all = await listIssueReports({ pageSize: 2 });
    expect(all.total).toBe(3);
    expect(all.pageCount).toBe(2);
    expect(all.items).toHaveLength(2);
    expect(all.items[0]?.subject).toBe("שלישית");

    const byCategory = await listIssueReports({ category: "CONTENT" });
    expect(byCategory.total).toBe(1);
    expect(byCategory.items[0]?.id).toBe(second.id);

    const byUser = await listIssueReports({ userId: userA });
    expect(byUser.total).toBe(1);
    expect(byUser.items[0]?.subject).toBe("ראשונה");

    const counts = await countIssueReports();
    expect(counts).toEqual({ total: 3, open: 3, inProgress: 0, resolved: 0 });
  });

  it("lets an active admin change the status and note, and refuses non-admins", async () => {
    const adminId = await createUser("admin", { isAdmin: true });
    const userId = await createUser("user");
    const created = await createIssueReport({
      userId,
      category: "BUG",
      subject: "שגיאה",
      message: "תיאור",
    });

    // Regular users cannot read or mutate through the admin service functions.
    await expect(updateIssueReportStatus(userId, created.id, "IN_PROGRESS")).resolves.toEqual({
      ok: false,
      reason: "forbidden",
    });
    await expect(saveIssueReportNote(userId, created.id, "הערה")).resolves.toEqual({
      ok: false,
      reason: "forbidden",
    });

    await expect(
      updateIssueReportStatus(adminId, created.id, "RESOLVED"),
    ).resolves.toEqual({ ok: true });

    let report = await getIssueReport(created.id);
    expect(report?.status).toBe("RESOLVED");
    expect(report?.resolvedAt).not.toBeNull();
    expect(report?.resolvedBy).toMatchObject({ id: adminId, username: "admin" });
    await expect(countOpenIssueReports()).resolves.toBe(0);

    // Re-selecting the same status is an idempotent no-op.
    await expect(
      updateIssueReportStatus(adminId, created.id, "RESOLVED"),
    ).resolves.toEqual({ ok: true });
    const statusLogs = await prisma.activityLog.count({
      where: { action: "ISSUE_STATUS_UPDATED", targetId: created.id },
    });
    expect(statusLogs).toBe(1);

    // Reopening clears the resolution stamp.
    await expect(updateIssueReportStatus(adminId, created.id, "OPEN")).resolves.toEqual({
      ok: true,
    });
    report = await getIssueReport(created.id);
    expect(report?.status).toBe("OPEN");
    expect(report?.resolvedAt).toBeNull();
    expect(report?.resolvedBy).toBeNull();
    await expect(countOpenIssueReports()).resolves.toBe(1);

    await expect(saveIssueReportNote(adminId, created.id, "נבדק")).resolves.toEqual({ ok: true });
    report = await getIssueReport(created.id);
    expect(report?.adminNote).toBe("נבדק");

    await expect(saveIssueReportNote(adminId, created.id, "   ")).resolves.toEqual({ ok: true });
    report = await getIssueReport(created.id);
    expect(report?.adminNote).toBeNull();

    await expect(updateIssueReportStatus(adminId, "missing", "OPEN")).resolves.toEqual({
      ok: false,
      reason: "notFound",
    });
  });

  it("keeps a reply conversation between the admin and the reporter", async () => {
    const adminId = await createUser("admin", { isAdmin: true });
    const userId = await createUser("user");
    const otherId = await createUser("other");
    const created = await createIssueReport({
      userId,
      category: "BUG",
      subject: "שגיאה",
      message: "משהו נשבר",
    });

    // Admin reply is stored and moves an open report into handling.
    await expect(
      addIssueReportMessage({
        reportId: created.id,
        actorId: adminId,
        actorRole: "ADMIN",
        body: "בדקתי, מתקן",
      }),
    ).resolves.toEqual({ ok: true });

    let report = await getUserIssueReport(userId, created.id);
    expect(report?.status).toBe("IN_PROGRESS");
    expect(report?.messages).toHaveLength(1);
    expect(report?.messages[0]).toMatchObject({
      authorRole: "ADMIN",
      body: "בדקתי, מתקן",
      author: { id: adminId, username: "admin" },
    });

    // Another user can neither read nor reply; a regular user cannot post as an admin.
    await expect(getUserIssueReport(otherId, created.id)).resolves.toBeNull();
    await expect(
      addIssueReportMessage({
        reportId: created.id,
        actorId: otherId,
        actorRole: "USER",
        body: "לא שלי",
      }),
    ).resolves.toEqual({ ok: false, reason: "forbidden" });
    await expect(
      addIssueReportMessage({
        reportId: created.id,
        actorId: userId,
        actorRole: "ADMIN",
        body: "מתחזה",
      }),
    ).resolves.toEqual({ ok: false, reason: "forbidden" });

    // The reporter replies in the same thread.
    await expect(
      addIssueReportMessage({
        reportId: created.id,
        actorId: userId,
        actorRole: "USER",
        body: "תודה",
      }),
    ).resolves.toEqual({ ok: true });
    report = await getUserIssueReport(userId, created.id);
    expect(report?.messages.map((message) => message.authorRole)).toEqual(["ADMIN", "USER"]);

    // A reply from the user reopens a resolved report.
    await expect(updateIssueReportStatus(adminId, created.id, "RESOLVED")).resolves.toEqual({
      ok: true,
    });
    await expect(
      addIssueReportMessage({
        reportId: created.id,
        actorId: userId,
        actorRole: "USER",
        body: "עדיין לא עובד",
      }),
    ).resolves.toEqual({ ok: true });
    report = await getUserIssueReport(userId, created.id);
    expect(report?.status).toBe("OPEN");
    expect(report?.resolvedAt).toBeNull();
    expect(report?.resolvedBy).toBeNull();

    // The user's own list summarises the last message and the reply count.
    const summaries = await listUserIssueReports(userId);
    expect(summaries.items).toHaveLength(1);
    expect(summaries.items[0]).toMatchObject({
      id: created.id,
      status: "OPEN",
      replyCount: 3,
      lastMessage: { authorRole: "USER", body: "עדיין לא עובד" },
    });
    expect(summaries).toMatchObject({ total: 1, page: 1, pageCount: 1 });
    await expect(listUserIssueReports(otherId)).resolves.toMatchObject({ items: [], total: 0 });

    // Each reply and the automatic status change are in the activity feed.
    expect(
      await prisma.activityLog.count({ where: { action: "ISSUE_REPLIED", targetId: created.id } }),
    ).toBe(3);

    await expect(
      addIssueReportMessage({
        reportId: "missing",
        actorId: adminId,
        actorRole: "ADMIN",
        body: "בדיקה",
      }),
    ).resolves.toEqual({ ok: false, reason: "notFound" });
  });

  it("stops resolving reports when the admin account is disabled", async () => {
    const adminId = await createUser("admin", { isAdmin: true });
    const userId = await createUser("user");
    const created = await createIssueReport({
      userId,
      category: "BUG",
      subject: "שגיאה",
      message: "תיאור",
    });

    await prisma.user.update({
      where: { id: adminId },
      data: { disabledAt: new Date() },
    });

    await expect(
      updateIssueReportStatus(adminId, created.id, "RESOLVED"),
    ).resolves.toEqual({ ok: false, reason: "forbidden" });
  });
});
