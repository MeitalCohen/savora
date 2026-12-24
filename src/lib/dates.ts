/** Date helpers. All display formatting is pinned to Asia/Jerusalem to avoid mismatches. */

const TIME_ZONE = "Asia/Jerusalem";

const dateFormatter = new Intl.DateTimeFormat("he-IL", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: TIME_ZONE,
});

/** Full Hebrew date, e.g. "12 בדצמבר 2026". */
export function formatDate(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  return dateFormatter.format(date);
}

const dateTimeFormatter = new Intl.DateTimeFormat("he-IL", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: TIME_ZONE,
});

/** Date and time in Asia/Jerusalem, for activity feeds. */
export function formatDateTime(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  return dateTimeFormatter.format(date);
}

/** `YYYY-MM-DD` for <input type="date">, in Asia/Jerusalem. */
export function toDateInputValue(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";

  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: TIME_ZONE,
  }).formatToParts(date);

  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/**
 * Parses `YYYY-MM-DD` into a Date pinned to 12:00 UTC.
 * Noon keeps the calendar day stable in both Asia/Jerusalem and UTC.
 */
export function parseDateInput(value: string | null | undefined): Date | null {
  const text = (value ?? "").trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;

  const [, rawYear, rawMonth, rawDay] = match;
  const year = Number(rawYear);
  const month = Number(rawMonth);
  const day = Number(rawDay);

  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return date;
}

export function todayDateInput(): string {
  return toDateInputValue(new Date());
}

/** Offset of `instant` relative to UTC, in minutes, at the given instant in Asia/Jerusalem. */
function timeZoneOffsetMinutes(instant: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);

  const values: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== "literal") values[part.type] = Number(part.value);
  }

  const asUtc = Date.UTC(
    values.year,
    values.month - 1,
    values.day,
    values.hour,
    values.minute,
    values.second,
  );
  return Math.round((asUtc - instant.getTime()) / 60_000);
}

/**
 * Start of the calendar day (00:00) in Asia/Jerusalem for a `YYYY-MM-DD` input.
 * Used for inclusive range filters, so "today" means the local day, not a UTC day.
 */
export function startOfZonedDay(value: string | null | undefined): Date | null {
  const base = parseDateInput(value);
  if (!base) return null;

  const utcMidnight = Date.UTC(
    base.getUTCFullYear(),
    base.getUTCMonth(),
    base.getUTCDate(),
    0,
    0,
    0,
  );

  // Two passes converge across the DST offset change.
  let start = new Date(utcMidnight);
  for (let pass = 0; pass < 2; pass += 1) {
    start = new Date(utcMidnight - timeZoneOffsetMinutes(start) * 60_000);
  }
  return start;
}

/** Exclusive end of the calendar day in Asia/Jerusalem (00:00 of the next day). */
export function endOfZonedDay(value: string | null | undefined): Date | null {
  const base = parseDateInput(value);
  if (!base) return null;

  const nextDay = new Date(
    Date.UTC(
      base.getUTCFullYear(),
      base.getUTCMonth(),
      base.getUTCDate() + 1,
      12,
      0,
      0,
    ),
  );
  return startOfZonedDay(toDateInputValue(nextDay));
}
