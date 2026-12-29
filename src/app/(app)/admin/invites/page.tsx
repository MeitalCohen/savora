import type { Metadata } from "next";

import { ConfirmActionButton } from "@/components/confirm-action-button";
import { InviteCreateForm } from "@/components/admin/invite-create-form";
import { formatDateTime } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { revokeInviteAction } from "@/server/admin/invite-actions";
import { listInvites, type InviteStatus } from "@/server/auth/invites";
import { requireAdmin } from "@/server/auth/current-user";

export const metadata: Metadata = { title: he.admin.invites.title };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const STATUS_CHIP: Record<InviteStatus, string> = {
  active: "bg-success-soft text-success",
  used: "bg-paper text-muted",
  expired: "bg-warning-soft text-warning",
  revoked: "bg-danger-soft text-danger",
};

export default async function AdminInvitesPage({ searchParams }: { searchParams: SearchParams }) {
  await requireAdmin();

  const params = await searchParams;
  const updated = typeof params.updated === "string" ? params.updated : null;
  const errorKey = typeof params.error === "string" ? params.error : null;
  const invites = await listInvites();

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-2xl font-semibold text-ink">{he.admin.invites.title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">{he.admin.invites.subtitle}</p>
      </header>

      {updated === "revoked" ? (
        <p role="status" className="chip w-fit bg-success-soft text-success">
          {he.admin.invites.revokeNotice}
        </p>
      ) : null}
      {errorKey ? (
        <p role="alert" className="w-fit rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
          {errorText(errorKey)}
        </p>
      ) : null}

      <InviteCreateForm />

      <section className="card flex flex-col gap-3 p-4">
        <h2 className="section-title">{he.admin.invites.listTitle}</h2>
        {invites.length === 0 ? (
          <p className="text-sm text-muted">{he.admin.invites.empty}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="border-b border-line text-xs text-muted">
                <tr>
                  <th className="px-3 py-2.5 text-start font-medium">
                    {he.admin.invites.table.note}
                  </th>
                  <th className="px-3 py-2.5 text-start font-medium">
                    {he.admin.invites.table.status}
                  </th>
                  <th className="px-3 py-2.5 text-start font-medium">
                    {he.admin.invites.table.created}
                  </th>
                  <th className="px-3 py-2.5 text-start font-medium">
                    {he.admin.invites.table.expires}
                  </th>
                  <th className="px-3 py-2.5 text-start font-medium">
                    {he.admin.invites.table.usedBy}
                  </th>
                  <th className="px-3 py-2.5 text-end font-medium">
                    {he.admin.invites.table.actions}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {invites.map((invite) => (
                  <tr key={invite.id} className="transition-colors hover:bg-paper/50">
                    <td className="px-3 py-3 align-top text-ink">
                      {invite.note ?? (
                        <span className="text-muted">{he.admin.invites.noNote}</span>
                      )}
                    </td>
                    <td className="px-3 py-3 align-top">
                      <span className={`chip ${STATUS_CHIP[invite.status]}`}>
                        {he.admin.invites.status[invite.status]}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 align-top text-xs text-muted">
                      {formatDateTime(invite.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 align-top text-xs text-muted">
                      {formatDateTime(invite.expiresAt)}
                    </td>
                    <td className="px-3 py-3 align-top text-xs text-muted">
                      {invite.usedByUsername ? `@${invite.usedByUsername}` : "—"}
                    </td>
                    <td className="px-3 py-3 align-top text-end">
                      {invite.status === "active" ? (
                        <ConfirmActionButton
                          action={revokeInviteAction}
                          id={invite.id}
                          trigger={he.admin.invites.revoke}
                          ariaLabel={he.admin.invites.revokeAria}
                          triggerClassName="btn-secondary px-3"
                          dialogTitle={he.admin.invites.revokeTitle}
                          dialogBody={he.admin.invites.revokeBody}
                          confirmLabel={he.admin.invites.revokeConfirm}
                          cancelLabel={he.admin.invites.revokeCancel}
                        />
                      ) : (
                        <span className="text-xs text-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function errorText(key: string): string {
  if (key === "forbidden") return he.admin.invites.error.forbidden;
  if (key === "notFound") return he.admin.invites.error.notFound;
  if (key === "alreadyUsed") return he.admin.invites.error.alreadyUsed;
  return he.admin.invites.error.invalid;
}
