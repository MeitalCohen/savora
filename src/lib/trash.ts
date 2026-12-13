/**
 * Trash retention rules.
 *
 * Removing a recipe from the library is reversible for a week; after that the record (and its
 * ingredients, steps, sources, and cooking history) is deleted permanently. The worker purges
 * expired rows, and the trash page also sweeps on load, so the window is enforced even if the
 * worker is not running.
 */

const DEFAULT_RETENTION_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export function trashRetentionDays(): number {
  const configured = Number(process.env.TRASH_RETENTION_DAYS);
  return Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_RETENTION_DAYS;
}

/** Timestamp before which trashed recipes must be deleted permanently. */
export function purgeCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - trashRetentionDays() * DAY_MS);
}

/** Whole days left before a trashed recipe is purged; 0 means "today". */
export function daysUntilPurge(deletedAt: Date | string, now: Date = new Date()): number {
  const deleted = typeof deletedAt === "string" ? new Date(deletedAt) : deletedAt;
  if (Number.isNaN(deleted.getTime())) return 0;

  const purgeAt = deleted.getTime() + trashRetentionDays() * DAY_MS;
  const remaining = purgeAt - now.getTime();
  return Math.max(0, Math.ceil(remaining / DAY_MS));
}
