import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ActivityList } from "@/components/admin/activity-list";
import { Pagination } from "@/components/pagination";
import { ResetPasswordForm } from "@/components/admin/reset-password-form";
import { AdminUserDangerActions } from "@/components/admin/user-danger-actions";
import { ConfirmActionButton } from "@/components/confirm-action-button";
import { formatDate, formatDateTime } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { listActivity } from "@/server/activity/service";
import {
  revokeUserMcpTokenAction,
  revokeUserOAuthConsentAction,
} from "@/server/admin/actions";
import { ACTIVITY_PAGE_SIZE, parsePageParam } from "@/server/admin/schema";
import { getAdminUser } from "@/server/admin/service";
import { requireAdmin } from "@/server/auth/current-user";
import { listOAuthConsents } from "@/server/mcp/oauth";
import { listActiveMcpTokens } from "@/server/mcp/tokens";

export const metadata: Metadata = { title: he.admin.users.title };

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function AdminUserPage({ params, searchParams }: PageProps) {
  const admin = await requireAdmin();
  const { id } = await params;
  const queryParams = await searchParams;

  const user = await getAdminUser(id);
  if (!user) notFound();

  const mcpTokens = await listActiveMcpTokens(user.id);
  const oauthConsents = await listOAuthConsents(user.id);

  const activity = await listActivity({
    involvesUserId: id,
    page: parsePageParam(queryParams),
    pageSize: ACTIVITY_PAGE_SIZE,
  });

  const updated = typeof queryParams.updated === "string" ? queryParams.updated : null;
  const errorKey = typeof queryParams.error === "string" ? queryParams.error : null;

  const notice =
    updated === "disabled"
      ? he.admin.users.disabledNotice
      : updated === "enabled"
        ? he.admin.users.enabledNotice
        : updated === "mcpTokenRevoked"
          ? he.admin.users.mcpTokenRevokedNotice
          : updated === "oauthConsentRevoked"
            ? he.admin.users.mcpConsentRevokedNotice
            : null;
  const errorText = adminErrorText(errorKey);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink">{user.displayName}</h1>
          <p className="mt-1 text-sm text-muted">@{user.username}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {user.isAdmin ? (
              <span className="chip bg-accent-soft text-accent">{he.admin.users.adminBadge}</span>
            ) : null}
            <span
              className={
                user.disabledAt
                  ? "chip bg-danger-soft text-danger"
                  : "chip bg-success-soft text-success"
              }
            >
              {user.disabledAt ? he.admin.users.statusDisabled : he.admin.users.statusActive}
            </span>
          </div>
        </div>
        <Link href="/admin/users" className="btn-ghost">
          {he.admin.users.backToUsers}
        </Link>
      </header>

      {notice ? (
        <p role="status" className="chip w-fit bg-success-soft text-success">
          {notice}
        </p>
      ) : null}
      {errorText ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
          {errorText}
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card flex flex-col gap-3 p-4">
          <h2 className="section-title">{he.admin.users.detailsTitle}</h2>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted">{he.admin.users.username}</dt>
            <dd className="text-ink">@{user.username}</dd>
            <dt className="text-muted">{he.admin.users.email}</dt>
            <dd className="text-ink" dir="ltr">
              {user.email}
            </dd>
            <dt className="text-muted">{he.admin.users.displayName}</dt>
            <dd className="text-ink">{user.displayName}</dd>
            <dt className="text-muted">{he.admin.users.created}</dt>
            <dd className="text-ink">{formatDate(user.createdAt)}</dd>
            <dt className="text-muted">{he.admin.users.lastActivityLabel}</dt>
            <dd className="text-ink">
              {user.lastActivityAt
                ? formatDateTime(user.lastActivityAt)
                : he.admin.users.noActivity}
            </dd>
          </dl>

          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
            <li>{he.admin.users.counts.recipes(user.recipeCount)}</li>
            <li>{he.admin.users.counts.imports(user.importCount)}</li>
            <li>{he.admin.users.counts.shoppingLists(user.shoppingListCount)}</li>
            <li>{he.admin.users.counts.botChats(user.botChatCount)}</li>
          </ul>
        </section>

        <section className="card flex flex-col gap-4 p-4">
          <h2 className="section-title">{he.admin.users.manageTitle}</h2>

          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-ink">
              {he.admin.users.resetPasswordTitle}
            </h3>
            <p className="text-xs text-muted">{he.admin.users.resetPasswordHint}</p>
            <ResetPasswordForm userId={user.id} />
          </div>

          <div className="border-t border-line pt-3">
            <AdminUserDangerActions
              userId={user.id}
              username={user.username}
              disabled={user.disabledAt !== null}
              isSelf={admin.id === user.id}
            />
          </div>
        </section>
      </div>

      <section className="card flex flex-col gap-3 p-4">
        <h2 className="section-title">{he.admin.users.mcpTokensTitle}</h2>
        <p className="hint">{he.admin.users.mcpTokensHint}</p>
        {mcpTokens.length === 0 ? (
          <p className="text-sm text-muted">{he.admin.users.mcpTokensEmpty}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {mcpTokens.map((token) => (
              <li key={token.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-medium text-ink">{token.label}</span>
                  <span dir="ltr" className="text-start font-mono text-xs text-muted">
                    {token.tokenPrefix}…
                  </span>
                  <span className="text-xs text-muted">
                    {he.mcp.createdOn} {formatDateTime(token.createdAt)}
                    {" · "}
                    {token.lastUsedAt
                      ? `${he.mcp.lastUsedOn} ${formatDateTime(token.lastUsedAt)}`
                      : he.mcp.neverUsed}
                  </span>
                </div>
                <div className="ms-auto">
                  <ConfirmActionButton
                    action={revokeUserMcpTokenAction}
                    id={token.id}
                    ariaLabel={he.mcp.revokeAria(token.label)}
                    trigger={he.mcp.revoke}
                    triggerClassName="btn-ghost text-danger"
                    dialogTitle={he.mcp.revokeTitle}
                    dialogBody={he.mcp.revokeBody}
                    confirmLabel={he.mcp.revokeConfirm}
                    cancelLabel={he.common.cancel}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card flex flex-col gap-3 p-4">
        <h2 className="section-title">{he.mcp.grantsTitle}</h2>
        <p className="hint">{he.mcp.grantsHint}</p>
        {oauthConsents.length === 0 ? (
          <p className="text-sm text-muted">{he.mcp.grantsEmpty}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {oauthConsents.map((consent) => (
              <li key={consent.clientId} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-medium text-ink">{consent.clientName}</span>
                  <span className="text-xs text-muted">
                    {he.mcp.grantScopeRecipes} · {he.mcp.grantApproved}{" "}
                    {formatDateTime(consent.createdAt)}
                  </span>
                </div>
                <div className="ms-auto">
                  <ConfirmActionButton
                    action={revokeUserOAuthConsentAction}
                    id={consent.clientId}
                    extraFields={{ userId: user.id }}
                    ariaLabel={he.mcp.grantRevokeAria(consent.clientName)}
                    trigger={he.mcp.grantRevoke}
                    triggerClassName="btn-ghost text-danger"
                    dialogTitle={he.mcp.grantRevokeTitle}
                    dialogBody={he.mcp.grantRevokeBody}
                    confirmLabel={he.mcp.grantRevokeConfirm}
                    cancelLabel={he.common.cancel}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="section-title">{he.admin.users.activityTitle}</h2>
        <Link
          href={`/admin/activity?userId=${encodeURIComponent(user.id)}`}
          className="btn-ghost"
        >
          {he.admin.users.filterActivity}
        </Link>
      </div>

      <ActivityList
        items={activity.items}
        showUser={false}
        emptyTitle={he.admin.users.activityEmpty}
      />

      <Pagination
        page={activity.page}
        pageCount={activity.pageCount}
        buildHref={(page) =>
          page <= 1 ? `/admin/users/${user.id}` : `/admin/users/${user.id}?page=${page}`
        }
      />
    </div>
  );
}

function adminErrorText(key: string | null): string | null {
  if (
    key === "forbidden" ||
    key === "notFound" ||
    key === "self" ||
    key === "lastAdmin"
  ) {
    return he.admin.users.error[key];
  }
  return null;
}
