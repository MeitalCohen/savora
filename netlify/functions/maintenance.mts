/**
 * Netlify scheduled function: wakes the website's maintenance endpoint every 5 minutes.
 *
 * The website itself owns recovery/cleanup now (see `src/server/maintenance/service.ts`), so
 * this function only forwards an authenticated request. Keeping it as a thin caller means the
 * logic stays in the Next.js app and needs no separate database connection or Prisma bundle.
 *
 * Configure on Netlify:
 *   MAINTENANCE_CRON_SECRET=<openssl rand -base64 32>
 * (APP_BASE_URL is normally already set; Netlify's built-in URL is used as a fallback.)
 */
export const config = {
  schedule: "*/5 * * * *",
};

export default async function maintenance(): Promise<void> {
  const baseUrl = (process.env.APP_BASE_URL ?? process.env.URL ?? "").trim().replace(/\/+$/, "");
  const secret = (process.env.MAINTENANCE_CRON_SECRET ?? process.env.CRON_SECRET ?? "").trim();

  if (baseUrl === "" || secret === "") {
    console.warn(
      "[maintenance] skipped: set APP_BASE_URL (or Netlify URL) and MAINTENANCE_CRON_SECRET",
    );
    return;
  }

  const response = await fetch(`${baseUrl}/api/cron/maintenance`, {
    method: "POST",
    headers: { authorization: `Bearer ${secret}` },
  });

  if (!response.ok) {
    console.error(
      `[maintenance] endpoint returned ${response.status}: ${(await response.text()).slice(0, 500)}`,
    );
  }
}
