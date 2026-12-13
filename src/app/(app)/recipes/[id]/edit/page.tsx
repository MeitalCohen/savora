import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { RecipeForm } from "@/components/recipe-form";
import { he } from "@/lib/i18n/he";
import { requireUser } from "@/server/auth/current-user";
import { getRecipe } from "@/server/recipes/service";

type PageProps = { params: Promise<{ id: string }> };

export const metadata: Metadata = { title: he.form.editTitle };

export default async function EditRecipePage({ params }: PageProps) {
  const user = await requireUser();
  const { id } = await params;
  const recipe = await getRecipe(user.id, id);

  if (!recipe) notFound();
  // A trashed recipe is read-only until it is restored.
  if (recipe.deletedAt !== null) redirect(`/recipes/${recipe.id}`);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold text-ink">{he.form.editTitle}</h1>
          <p className="mt-1 text-sm text-muted">{recipe.title}</p>
        </div>
        <Link href={`/recipes/${recipe.id}`} className="btn-ghost">
          {he.form.cancel}
        </Link>
      </header>

      <RecipeForm recipe={recipe} />
    </div>
  );
}
