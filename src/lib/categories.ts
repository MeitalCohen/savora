/**
 * Shared category ("folder") constants and tree helpers used by both server validation and
 * client components. Folders are a forest: `parentId` null = top level, otherwise a child.
 */
/** Select value in the recipe form that switches the category field to "new folder" mode. */
export const NEW_CATEGORY_VALUE = "__new__";
/** Library filter: every recipe regardless of folder. */
export const ALL_CATEGORIES_FILTER = "all";
/** Library filter: only recipes that are not filed in any folder. */
export const UNCATEGORIZED_FILTER = "none";

/** Minimal shape needed to rebuild the folder hierarchy. */
export type CategoryNode = {
  id: string;
  name: string;
  parentId: string | null;
};

export type CategoryTreeItem<T extends CategoryNode> = T & {
  children: CategoryTreeItem<T>[];
  depth: number;
};

/** True when following `parentId` from `id` ever loops back to `id`. */
function hasCycle(
  id: string,
  parentId: string | null,
  byId: Map<string, CategoryNode>,
): boolean {
  const seen = new Set<string>([id]);
  let current = parentId;
  while (current) {
    if (seen.has(current)) return true;
    seen.add(current);
    const parent = byId.get(current);
    if (!parent) return false;
    current = parent.parentId;
  }
  return false;
}

/**
 * Builds the folder forest, Hebrew-name sorted at every level. A missing parent or a cycle
 * falls back to treating the folder as top-level, so corrupt/hand-edited data can never make
 * the page loop forever.
 */
export function buildCategoryTree<T extends CategoryNode>(items: T[]): CategoryTreeItem<T>[] {
  const byId = new Map<string, T>();
  for (const item of items) byId.set(item.id, item);

  const nodes = new Map<string, CategoryTreeItem<T>>();
  for (const item of items) {
    nodes.set(item.id, { ...item, children: [], depth: 0 });
  }

  const roots: CategoryTreeItem<T>[] = [];
  for (const item of items) {
    const node = nodes.get(item.id)!;
    const parentId =
      item.parentId && byId.has(item.parentId) && !hasCycle(item.id, item.parentId, byId)
        ? item.parentId
        : null;

    if (parentId) nodes.get(parentId)!.children.push(node);
    else roots.push(node);
  }

  const sortLevel = (level: CategoryTreeItem<T>[], depth: number) => {
    level.sort((a, b) => a.name.localeCompare(b.name, "he"));
    for (const node of level) {
      node.depth = depth;
      sortLevel(node.children, depth + 1);
    }
  };
  sortLevel(roots, 0);

  return roots;
}

/** Depth-first flat list (for `<select>` options), each item carrying its depth. */
export function flattenCategoryTree<T extends CategoryNode>(
  items: T[],
): CategoryTreeItem<T>[] {
  const result: CategoryTreeItem<T>[] = [];
  const walk = (level: CategoryTreeItem<T>[]) => {
    for (const node of level) {
      result.push(node);
      walk(node.children);
    }
  };
  walk(buildCategoryTree(items));
  return result;
}

/** Indented option label so nested folders read as a hierarchy in a native `<select>`. */
export function categorySelectLabel(name: string, depth: number): string {
  return depth > 0 ? `${"— ".repeat(depth)}${name}` : name;
}

/** `rootId` plus every descendant folder id. */
export function descendantCategoryIds(items: CategoryNode[], rootId: string): Set<string> {
  const childrenByParent = new Map<string, string[]>();
  for (const item of items) {
    if (!item.parentId) continue;
    const children = childrenByParent.get(item.parentId) ?? [];
    children.push(item.id);
    childrenByParent.set(item.parentId, children);
  }

  const ids = new Set<string>([rootId]);
  const stack = [rootId];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const child of childrenByParent.get(current) ?? []) {
      if (!ids.has(child)) {
        ids.add(child);
        stack.push(child);
      }
    }
  }
  return ids;
}

/** The ancestor chain of a folder, nearest parent first (excluding the folder itself). */
export function categoryAncestors(
  items: CategoryNode[],
  id: string,
): CategoryNode[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const ancestors: CategoryNode[] = [];
  const seen = new Set<string>([id]);
  let current = byId.get(id)?.parentId ?? null;
  while (current && !seen.has(current)) {
    seen.add(current);
    const parent = byId.get(current);
    if (!parent) break;
    ancestors.push(parent);
    current = parent.parentId;
  }
  return ancestors;
}
