import type { ImportStage } from "@/generated/prisma/enums";

/**
 * Import failure taxonomy.
 *
 * Codes are persisted on `ImportJob.errorCode`, so they are stable identifiers — the Hebrew
 * messages live here and are shown to the user, while the codes are what tests and logs use.
 */
export const IMPORT_ERROR_CODES = [
  "INVALID_URL",
  "BLOCKED_URL",
  "UNSAFE_PORT",
  "FETCH_TIMEOUT",
  "FETCH_FAILED",
  "FETCH_TOO_LARGE",
  "HTTP_ERROR",
  "NOT_HTML",
  "TOO_MANY_REDIRECTS",
  "NO_STRUCTURED_RECIPE",
  "CAPTION_UNAVAILABLE",
  "UNKNOWN",
] as const;

export type ImportErrorCode = (typeof IMPORT_ERROR_CODES)[number];

export const IMPORT_ERROR_MESSAGES: Record<ImportErrorCode, string> = {
  INVALID_URL: "הקישור לא תקין. צריך קישור מלא שמתחיל ב-http או https.",
  BLOCKED_URL: "הקישור חסום מטעמי אבטחה (כתובת פנימית או שהאתר חסם את הגישה).",
  UNSAFE_PORT: "הקישור משתמש בפורט לא נתמך. נתמכים רק 80 ו-443.",
  FETCH_TIMEOUT: "האתר לא הגיב בזמן. אפשר לנסות שוב מאוחר יותר.",
  FETCH_FAILED: "לא הצלחנו להגיע לאתר. ייתכן שהקישור שבור או שהאתר לא זמין.",
  FETCH_TOO_LARGE: "העמוד גדול מדי לייבוא.",
  HTTP_ERROR: "האתר החזיר שגיאה ולכן לא ניתן לייבא את המתכון.",
  NOT_HTML: "הקישור לא מוביל לעמוד אינטרנט שאפשר לקרוא.",
  TOO_MANY_REDIRECTS: "הקישור מפנה יותר מדי פעמים.",
  NO_STRUCTURED_RECIPE: "לא נמצאו בעמוד נתוני מתכון מובנים (Schema.org), ולכן אי אפשר לייבא אותו אוטומטית עדיין.",
  CAPTION_UNAVAILABLE: "לא הצלחנו לקרוא את הכיתוב של הפוסט. ייתכן שהוא לא ציבורי, או שפייסבוק מציג במקומו עמוד התחברות. אפשר להעתיק את תוכן המתכון ולהוסיף אותו ידנית.",
  UNKNOWN: "משהו השתבש בייבוא. אפשר לנסות שוב או להוסיף את המתכון ידנית.",
};

/** Which statuses mean "the import could not read the page" rather than "it broke". */
export function isBlockedFailure(code: ImportErrorCode): boolean {
  return code === "BLOCKED_URL" || code === "UNSAFE_PORT" || code === "CAPTION_UNAVAILABLE";
}

export class ImportFailure extends Error {
  readonly code: ImportErrorCode;
  readonly stage: ImportStage;

  constructor(code: ImportErrorCode, stage: ImportStage) {
    super(IMPORT_ERROR_MESSAGES[code]);
    this.name = "ImportFailure";
    this.code = code;
    this.stage = stage;
  }
}

export function isImportFailure(error: unknown): error is ImportFailure {
  return error instanceof ImportFailure;
}

/** Maps anything thrown by the pipeline onto a code + stage for persistence. */
export function toImportFailure(error: unknown, stage: ImportStage): ImportFailure {
  if (isImportFailure(error)) return error;

  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      return new ImportFailure("FETCH_TIMEOUT", "FETCH_SOURCE");
    }
    if (error.name === "TypeError") {
      // undici surfaces DNS/TLS/connection problems as TypeError("fetch failed").
      return new ImportFailure("FETCH_FAILED", "FETCH_SOURCE");
    }
  }

  return new ImportFailure("UNKNOWN", stage);
}
