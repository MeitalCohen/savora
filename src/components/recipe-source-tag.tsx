import { cn } from "@/lib/cn";
import { recipeSourceTag } from "@/lib/recipe-source-tag";

export function RecipeSourceTag({
  recipe,
  className,
}: {
  recipe: { sourceUrl?: string | null; sourcePlatform?: string | null };
  className?: string;
}) {
  const tag = recipeSourceTag(recipe);

  return (
    <span
      className={cn("chip max-w-44 shrink-0", tag.colorClass, className)}
      title={tag.title}
      aria-label={tag.title}
      dir={tag.dir}
    >
      <span className="truncate">{tag.label}</span>
    </span>
  );
}
