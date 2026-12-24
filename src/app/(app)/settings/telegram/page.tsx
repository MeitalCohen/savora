import type { Metadata } from "next";
import type { ReactNode } from "react";

import { ConfirmActionButton } from "@/components/confirm-action-button";
import { formatDate } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { requireUser } from "@/server/auth/current-user";
import { connectTelegramAction, disconnectTelegramAction } from "@/server/bot/actions";
import { getActiveLinkCode, listLinkedChats, TELEGRAM_CHANNEL } from "@/server/bot/links";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export const metadata: Metadata = { title: he.telegram.title };

const HOW_TO_TONES = [
  "bg-accent-soft text-accent",
  "bg-success-soft text-success",
  "bg-warning-soft text-warning",
  "bg-accent-soft text-accent",
] as const;

export default async function TelegramSettingsPage({ searchParams }: PageProps) {
  const user = await requireUser();
  const params = await searchParams;
  const rawCode = typeof params.code === "string" ? params.code : "";

  const activeCode = rawCode
    ? await getActiveLinkCode({ ownerId: user.id, channel: TELEGRAM_CHANNEL, code: rawCode })
    : null;
  const chats = await listLinkedChats(user.id, TELEGRAM_CHANNEL);

  const botUsername = (process.env.TELEGRAM_BOT_USERNAME ?? "").trim().replace(/^@/, "");
  const deepLink =
    activeCode && botUsername
      ? `https://t.me/${botUsername}?start=${encodeURIComponent(activeCode.code)}`
      : null;

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-2xl font-semibold text-ink">{he.telegram.title}</h1>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">{he.telegram.subtitle}</p>
      </header>

      <section className="card flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="chip bg-accent-soft text-accent">{he.telegram.howTo.badge}</span>
          <h2 className="section-title">{he.telegram.howTo.title}</h2>
        </div>
        <p className="max-w-2xl text-sm leading-relaxed text-muted">
          {he.telegram.howTo.subtitle}
        </p>

        <ol className="grid gap-3 sm:grid-cols-2">
          <HowToStep
            number={1}
            tone={HOW_TO_TONES[0]}
            title={he.telegram.howTo.step1Title}
            body={he.telegram.howTo.step1Body}
          >
            {botUsername ? (
              <p
                dir="ltr"
                className="mt-2 w-fit select-all rounded-lg bg-accent-soft px-3 py-1 font-mono text-sm font-semibold text-accent"
              >
                @{botUsername}
              </p>
            ) : (
              <p className="mt-2 text-xs leading-relaxed text-muted">
                {he.telegram.howTo.step1Missing}
              </p>
            )}
          </HowToStep>

          <HowToStep
            number={2}
            tone={HOW_TO_TONES[1]}
            title={he.telegram.howTo.step2Title}
            body={he.telegram.howTo.step2Body}
          >
            {activeCode ? (
              <p
                dir="ltr"
                className="mt-2 w-fit select-all rounded-lg bg-success-soft px-3 py-1 font-mono text-xs font-semibold text-success"
              >
                /link {activeCode.code}
              </p>
            ) : (
              <p className="mt-2 text-xs leading-relaxed text-muted">
                {he.telegram.howTo.step2NoCode}
              </p>
            )}
          </HowToStep>

          <HowToStep
            number={3}
            tone={HOW_TO_TONES[2]}
            title={he.telegram.howTo.step3Title}
            body={he.telegram.howTo.step3Body}
          />

          <HowToStep
            number={4}
            tone={HOW_TO_TONES[3]}
            title={he.telegram.howTo.step4Title}
            body={he.telegram.howTo.step4Body}
          />
        </ol>

        <div className="rounded-2xl border border-line bg-paper p-4">
          <p className="text-xs font-semibold text-muted">{he.telegram.howTo.exampleTitle}</p>
          <div className="mt-3 flex flex-col gap-2">
            <div className="ms-auto max-w-[85%] rounded-2xl rounded-ee-md bg-accent px-3 py-2 text-sm text-on-accent shadow-sm">
              <span dir="ltr">{he.telegram.howTo.exampleLink}</span>
            </div>
            <div className="me-auto max-w-[85%] rounded-2xl rounded-es-md border border-line bg-surface px-3 py-2 text-sm text-ink shadow-sm">
              {he.telegram.howTo.exampleReply}
            </div>
          </div>
        </div>
      </section>

      {activeCode ? (
        <section className="card flex flex-col gap-3 p-5">
          <h2 className="section-title">{he.telegram.codeTitle}</h2>
          <p className="hint">{he.telegram.codeHint}</p>
          <p
            dir="ltr"
            className="select-all text-start font-mono text-2xl tracking-[0.2em] text-ink"
          >
            {activeCode.code}
          </p>
          {deepLink ? (
            <div className="flex flex-wrap gap-2">
              <a
                href={deepLink}
                target="_blank"
                rel="noreferrer noopener"
                className="btn-primary"
              >
                {he.telegram.openTelegram}
              </a>
            </div>
          ) : (
            <p className="hint">{he.telegram.missingBotUsername}</p>
          )}
          <p dir="ltr" className="text-start text-xs text-muted">
            {he.telegram.manualCommand(activeCode.code)}
          </p>
          <p className="hint">{he.telegram.refreshHint}</p>
        </section>
      ) : null}

      <form action={connectTelegramAction}>
        <button type="submit" className="btn-primary">
          {activeCode ? he.telegram.newCode : he.telegram.connect}
        </button>
      </form>

      <p className="max-w-2xl rounded-xl border border-line bg-surface px-4 py-3 text-sm leading-relaxed text-muted">
        {he.telegram.groupHint}
      </p>

      <section className="card flex flex-col gap-3 p-5">
        <h2 className="section-title">{he.telegram.botGuide.title}</h2>
        <p className="max-w-2xl text-sm leading-relaxed text-muted">
          {he.telegram.botGuide.intro}
        </p>
        <dl className="flex flex-col divide-y divide-line">
          {he.telegram.botGuide.commands.map((item) => (
            <div key={item.command} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <dt className="shrink-0">
                <code dir="ltr" className="chip bg-paper font-mono text-xs text-ink">
                  {item.command}
                </code>
              </dt>
              <dd className="text-muted">{item.description}</dd>
            </div>
          ))}
        </dl>
        <p className="hint">{he.telegram.botGuide.argumentHint}</p>
        <p className="hint">{he.telegram.botGuide.menuNote}</p>
      </section>

      <section className="card flex flex-col gap-3 p-5">
        <h2 className="section-title">{he.telegram.connectedTitle}</h2>
        {chats.length === 0 ? (
          <p className="text-sm text-muted">{he.telegram.connectedEmpty}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {chats.map((chat) => (
              <li key={chat.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium text-ink">
                    {chat.displayName ?? chat.externalChatId}
                  </span>
                  <span className="text-xs text-muted">
                    {chat.username ? `@${chat.username} · ` : null}
                    {he.telegram.connectedSince} {formatDate(chat.createdAt)}
                  </span>
                </div>
                <div className="ms-auto">
                  <ConfirmActionButton
                    action={disconnectTelegramAction}
                    id={chat.id}
                    ariaLabel={he.telegram.disconnectAria}
                    trigger={he.telegram.disconnect}
                    triggerClassName="btn-ghost text-danger"
                    dialogTitle={he.telegram.disconnectTitle}
                    dialogBody={he.telegram.disconnectBody}
                    confirmLabel={he.telegram.disconnectConfirm}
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

function HowToStep({
  number,
  tone,
  title,
  body,
  children,
}: {
  number: number;
  tone: string;
  title: string;
  body: string;
  children?: ReactNode;
}) {
  return (
    <li className="flex gap-3 rounded-2xl border border-line bg-paper p-4">
      <span
        aria-hidden="true"
        className={`flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${tone}`}
      >
        {number}
      </span>
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        <p className="mt-1 text-xs leading-relaxed text-muted">{body}</p>
        {children}
      </div>
    </li>
  );
}
