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
  "RECIPE_NOT_FOUND",
  "CAPTION_UNAVAILABLE",
  "CONVERSATION_UNAVAILABLE",
  "NO_CONVERSATION_RECIPE",
  "AI_EXTRACTION_FAILED",
  "ACCOUNT_DISABLED",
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
  NO_STRUCTURED_RECIPE: "לא הצלחנו לזהות מתכון בעמוד — לא בנתונים מובנים (Schema.org) ולא בתוכן הגלוי שלו. אפשר להוסיף את המתכון ידנית.",
  RECIPE_NOT_FOUND: "לא נמצא מתכון בכיתוב של הסרטון, בתגובות של מפרסם הסרטון או בקישור שהוא פרסם. אפשר להדביק את נוסח התגובה בטופס ההדבקה, או להוסיף את המתכון ידנית.",
  CAPTION_UNAVAILABLE: "לא הצלחנו לקרוא את הכיתוב או התגובות של הפוסט. ייתכן שהוא לא ציבורי, או שפייסבוק מציג במקומו עמוד התחברות. אפשר להעתיק את תוכן המתכון ולהוסיף אותו ידנית.",
  CONVERSATION_UNAVAILABLE: "לא הצלחנו לקרוא את השיחה מהקישור. ייתכן שהשיתוף לא ציבורי, פג תוקף, או ששירות ChatGPT חסם את הגישה. אפשר להעתיק את טקסט השיחה ולהוסיף אותו ידנית.",
  NO_CONVERSATION_RECIPE: "לא נמצא מתכון בשיחה — לא זוהו גם מצרכים וגם שלבי הכנה. אפשר להעתיק את תשובת ה-AI המלאה או להוסיף את המתכון ידנית.",
  AI_EXTRACTION_FAILED: "לא הצלחנו לחלץ מתכון מהשיחה וגם ניסיון ה-AI נכשל. אפשר להעתיק את תשובת ה-AI המלאה או להוסיף את המתכון ידנית.",
  ACCOUNT_DISABLED: "החשבון הזה מושבת, ולכן אי אפשר לייבא מתכונים בשמו. אפשר לפנות למנהל המערכת.",
  UNKNOWN: "משהו השתבש בייבוא. אפשר לנסות שוב או להוסיף את המתכון ידנית.",
};

/** Which statuses mean "the import could not read the page" rather than "it broke". */
export function isBlockedFailure(code: ImportErrorCode): boolean {
  return (
    code === "BLOCKED_URL" ||
    code === "UNSAFE_PORT" ||
    code === "CAPTION_UNAVAILABLE" ||
    code === "CONVERSATION_UNAVAILABLE"
  );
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
