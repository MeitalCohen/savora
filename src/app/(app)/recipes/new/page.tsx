import type { Metadata } from "next";

import { RecipeForm } from "@/components/recipe-form";
import { he } from "@/lib/i18n/he";
import { requireUser } from "@/server/auth/current-user";

export const metadata: Metadata = { title: he.form.newTitle };

export default async function NewRecipePage() {
  await requireUser();

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-2xl font-semibold text-ink">{he.form.newTitle}</h1>
        <p className="mt-1 text-sm text-muted">{he.form.newSubtitle}</p>
      </header>

      <RecipeForm />
    </div>
  );
}
