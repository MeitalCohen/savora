import type { Metadata } from "next";

import { ConfirmActionButton } from "@/components/confirm-action-button";
import { McpTokenCreateForm } from "@/components/mcp-token-create-form";
import { formatDateTime } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { requireUser } from "@/server/auth/current-user";
import {
  revokeMcpTokenAction,
  revokeOAuthConsentAction,
} from "@/server/mcp/actions";
import { isMcpOAuthConfigured } from "@/server/mcp/config";
import { listOAuthConsents } from "@/server/mcp/oauth";
import { listActiveMcpTokens } from "@/server/mcp/tokens";

export const metadata: Metadata = { title: he.mcp.title };

export default async function McpSettingsPage() {
  const user = await requireUser();
  const tokens = await listActiveMcpTokens(user.id);
  const oauthConfigured = isMcpOAuthConfigured();
  const consents = await listOAuthConsents(user.id);

  const baseUrl = (process.env.APP_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const endpoint = baseUrl ? `${baseUrl}/api/mcp` : "/api/mcp";

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-2xl font-semibold text-ink">{he.mcp.title}</h1>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">{he.mcp.subtitle}</p>
      </header>

      <section className="card flex flex-col gap-4 p-5">
        <div>
          <p className="label">{he.mcp.endpointLabel}</p>
          <p
            dir="ltr"
            className="mt-1 w-fit max-w-full select-all break-all rounded-lg bg-paper px-3 py-2 font-mono text-sm text-ink"
          >
            {endpoint}
          </p>
          <p className="hint mt-2">{he.mcp.endpointHint}</p>
        </div>

        <div className="rounded-2xl border border-line bg-paper p-4">
          <h2 className="section-title">{he.mcp.howToTitle}</h2>
          <ol className="mt-2 list-decimal space-y-1 ps-5 text-sm leading-relaxed text-muted">
            {he.mcp.howToSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>
      </section>

      <section className="card flex flex-col gap-3 p-5">
        <h2 className="section-title">{he.mcp.grantsTitle}</h2>
        <p className="hint">{he.mcp.grantsHint}</p>
        {!oauthConfigured ? (
          <p className="rounded-xl border border-line bg-paper px-3 py-2 text-sm text-muted">
            {he.mcp.oauthUnavailable}
          </p>
        ) : consents.length === 0 ? (
          <p className="text-sm text-muted">{he.mcp.grantsEmpty}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {consents.map((grant) => (
              <li key={grant.clientId} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-medium text-ink">{grant.clientName}</span>
                  <span className="text-xs text-muted">
                    {he.mcp.grantScopeRecipes} · {he.mcp.grantApproved}{" "}
                    {formatDateTime(grant.createdAt)}
                  </span>
                </div>
                <div className="ms-auto">
                  <ConfirmActionButton
                    action={revokeOAuthConsentAction}
                    id={grant.clientId}
                    ariaLabel={he.mcp.grantRevokeAria(grant.clientName)}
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

      <section className="card flex flex-col gap-3 p-5">
        <h2 className="section-title">{he.mcp.createTitle}</h2>
        <p className="hint">{he.mcp.createHint}</p>
        <McpTokenCreateForm />
      </section>

      <section className="card flex flex-col gap-3 p-5">
        <h2 className="section-title">{he.mcp.tokensTitle}</h2>
        {tokens.length === 0 ? (
          <p className="text-sm text-muted">{he.mcp.tokensEmpty}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {tokens.map((token) => (
              <li key={token.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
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
                    action={revokeMcpTokenAction}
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
    </div>
  );
}
