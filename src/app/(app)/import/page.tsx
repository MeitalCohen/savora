import type { Metadata } from "next";
import Link from "next/link";

import { ImportForm } from "@/components/import-form";
import { ImportPasteForm } from "@/components/import-paste-form";
import { ImportStatusChip } from "@/components/import-status-chip";
import { formatDate } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { requireUser } from "@/server/auth/current-user";
import { listRecentImportJobs } from "@/server/import/service";

export const metadata: Metadata = { title: he.import.title };

export default async function ImportPage() {
  const user = await requireUser();
  const recent = await listRecentImportJobs(user.id, 5);

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-2xl font-semibold text-ink">{he.import.title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">{he.import.subtitle}</p>
      </header>

      <p className="max-w-2xl rounded-xl border border-line bg-surface px-4 py-3 text-sm leading-relaxed text-muted">
        {he.import.facebookHint}
      </p>

      <ImportForm />

      <ImportPasteForm />

      {recent.length > 0 ? (
        <section className="card flex flex-col gap-2 p-5">
          <h2 className="section-title">{he.import.recentTitle}</h2>
          <ul className="flex flex-col divide-y divide-line">
            {recent.map((job) => (
              <li key={job.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <ImportStatusChip status={job.status} />
                <Link
                  href={`/import/${job.id}`}
                  dir="ltr"
                  className="max-w-full truncate text-start text-accent underline-offset-2 hover:underline"
                >
                  {job.submittedUrl}
                </Link>
                <span className="ms-auto text-xs text-muted">{formatDate(job.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
