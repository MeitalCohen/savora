import type { Metadata } from "next";

import { NewRecipeWorkspace } from "@/components/new-recipe-workspace";
import { he } from "@/lib/i18n/he";
import { requireUser } from "@/server/auth/current-user";
import { listCategoryOptions } from "@/server/categories/service";

export const metadata: Metadata = { title: he.form.newTitle };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function NewRecipePage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const [categories, params] = await Promise.all([listCategoryOptions(user.id), searchParams]);

  const rawCategory = Array.isArray(params.category) ? params.category[0] : params.category;
  const requestedCategoryId = typeof rawCategory === "string" ? rawCategory.trim() : "";
  // Only preselect a folder that really belongs to this owner; anything else starts uncategorized.
  const initialCategoryId = categories.some((category) => category.id === requestedCategoryId)
    ? requestedCategoryId
    : undefined;

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-2xl font-semibold text-ink">{he.form.newTitle}</h1>
        <p className="mt-1 text-sm text-muted">{he.form.newSubtitle}</p>
      </header>

      <NewRecipeWorkspace categories={categories} initialCategoryId={initialCategoryId} />
    </div>
  );
}
