import type { Metadata } from "next";
import Link from "next/link";

import { RecipeSourceTag } from "@/components/recipe-source-tag";
import { ShoppingListTargetFields } from "@/components/shopping-list-target-fields";
import { he } from "@/lib/i18n/he";
import { requireUser } from "@/server/auth/current-user";
import { addSelectedRecipesToShoppingListAction } from "@/server/shopping-list/actions";
import { parseRecipeIdsQuery } from "@/server/shopping-list/schema";
import {
  listShoppingListRecipePreviews,
  listShoppingLists,
} from "@/server/shopping-list/service";

export const metadata: Metadata = { title: he.shoppingList.addPageTitle };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AddRecipesToShoppingListPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const user = await requireUser();
  const query = await searchParams;
  const recipeIds = parseRecipeIdsQuery(query.recipeIds);

  const [recipes, lists] = await Promise.all([
    listShoppingListRecipePreviews(user.id, recipeIds),
    listShoppingLists(user.id),
  ]);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-2">
        <Link
          href="/"
          className="w-fit text-sm text-muted underline underline-offset-2 hover:text-accent"
        >
          {he.shoppingList.addPageBack}
        </Link>
        <h1 className="text-2xl font-semibold text-ink">{he.shoppingList.addPageTitle}</h1>
        <p className="max-w-2xl text-sm text-muted">{he.shoppingList.addPageSubtitle}</p>
      </header>

      {recipes.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
          <h2 className="text-lg font-semibold text-ink">
            {he.shoppingList.addPageEmptyTitle}
          </h2>
          <p className="max-w-md text-sm text-muted">{he.shoppingList.addPageEmptyBody}</p>
          <Link href="/" className="btn-primary mt-2">
            {he.shoppingList.addPageEmptyAction}
          </Link>
        </div>
      ) : (
        <form action={addSelectedRecipesToShoppingListAction} className="flex flex-col gap-4">
          {recipes.map((recipe) => (
            <input key={recipe.id} type="hidden" name="recipeIds" value={recipe.id} />
          ))}

          <section className="card flex flex-col gap-3 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="section-title">{he.shoppingList.addPageSelectedHeading}</h2>
              <span className="text-xs text-muted">
                {he.shoppingList.addPageSelected(recipes.length)}
              </span>
            </div>
            <ul className="flex flex-col divide-y divide-line">
              {recipes.map((recipe) => (
                <li
                  key={recipe.id}
                  className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2.5 first:pt-0 last:pb-0"
                >
                  <Link
                    href={`/recipes/${recipe.id}`}
                    className="min-w-0 font-medium text-ink underline underline-offset-2 hover:text-accent"
                  >
                    {recipe.title}
                  </Link>
                  <RecipeSourceTag recipe={recipe} />
                  <span className="ms-auto text-xs text-muted">
                    {he.shoppingList.addPageIngredientCount(recipe.ingredientCount)}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="card flex flex-col gap-4 p-4">
            <div>
              <h2 className="section-title">{he.shoppingList.targetLabel}</h2>
              <p className="hint">{he.shoppingList.targetHint}</p>
            </div>

            <ShoppingListTargetFields lists={lists} />

            <div className="flex flex-wrap items-center gap-2">
              <Link href="/" className="btn-secondary">
                {he.shoppingList.addPageBack}
              </Link>
              <button type="submit" className="btn-primary sm:ms-auto">
                {he.shoppingList.addPageSubmit}
              </button>
            </div>
          </section>
        </form>
      )}
    </div>
  );
}
