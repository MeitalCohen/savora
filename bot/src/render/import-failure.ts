import type { BotMessages } from "../i18n/types";

export type ImportFailureMessageContext = {
  messages: BotMessages;
  sourceUrl: string;
  /** Link to the import job page on the site for details/retry. */
  jobUrl: string;
  errorCode: string | null;
};

export function formatImportFailure(context: ImportFailureMessageContext): string {
  const errors = context.messages.importErrors as Record<string, string>;
  const reason =
    (context.errorCode ? errors[context.errorCode] : undefined) ??
    context.messages.importErrors.UNKNOWN;

  return [
    context.messages.importFailedHeading,
    "",
    reason,
    "",
    `${context.messages.sourceLabel} ${context.sourceUrl}`,
    context.messages.importJobLink(context.jobUrl),
  ].join("\n");
}
