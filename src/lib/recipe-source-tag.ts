import { he } from "@/lib/i18n/he";

/**
 * Visual "where did this recipe come from" tag.
 *
 * Imported recipes carry the source domain in `sourcePlatform` (e.g. `facebook.com`); manually
 * written recipes have no source at all. Domain colors are stable (hash-based for unknown
 * domains, brand-ish for common ones), and handwritten recipes get their own neutral dashed tag.
 */
export type RecipeSourceTagInfo = {
  kind: "domain" | "manual";
  label: string;
  colorClass: string;
  title: string;
  dir?: "ltr";
};

const MANUAL_COLOR = "border border-dashed border-line bg-paper text-muted";

const KNOWN_DOMAIN_COLORS: Array<[string, string]> = [
  ["facebook.com", "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200"],
  ["instagram.com", "bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-950 dark:text-fuchsia-200"],
  ["youtube.com", "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200"],
  ["youtu.be", "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200"],
  ["pinterest.com", "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200"],
  ["tiktok.com", "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200"],
  ["x.com", "bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200"],
  ["twitter.com", "bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200"],
  ["google.com", "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200"],
  ["chatgpt.com", "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"],
  ["chat.openai.com", "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"],
];

const PLATFORM_LABELS: Record<string, string> = {
  "ai-chat": "AI chat",
  "chatgpt.com": "ChatGPT",
  "chat.openai.com": "ChatGPT",
};

const DOMAIN_PALETTE = [
  "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
  "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200",
  "bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-200",
  "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200",
  "bg-pink-100 text-pink-800 dark:bg-pink-950 dark:text-pink-200",
  "bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-200",
  "bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200",
  "bg-lime-100 text-lime-800 dark:bg-lime-950 dark:text-lime-200",
];

export function recipeSourceTag(input: {
  sourceUrl?: string | null;
  sourcePlatform?: string | null;
}): RecipeSourceTagInfo {
  const domain = resolveDomain(input);

  if (domain === null) {
    return {
      kind: "manual",
      label: he.card.sourceTag.manual,
      colorClass: MANUAL_COLOR,
      title: he.card.sourceTag.manualTitle,
    };
  }

  return {
    kind: "domain",
    label: PLATFORM_LABELS[domain] ?? domain,
    colorClass: colorForDomain(domain),
    title: input.sourceUrl
      ? he.card.sourceTag.fromUrl(input.sourceUrl)
      : he.card.sourceTag.fromDomain(domain),
    dir: "ltr",
  };
}

function resolveDomain(input: {
  sourceUrl?: string | null;
  sourcePlatform?: string | null;
}): string | null {
  const fromUrl = domainFromUrl(input.sourceUrl);
  if (fromUrl !== null) return fromUrl;

  const platform = normalizeDomain(input.sourcePlatform);
  if (platform === null || platform === "manual") return null;
  return platform;
}

function domainFromUrl(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return normalizeDomain(url.hostname);
  } catch {
    return null;
  }
}

function normalizeDomain(raw: string | null | undefined): string | null {
  const value = raw?.trim().toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  return value ? value : null;
}

function colorForDomain(domain: string): string {
  for (const [known, color] of KNOWN_DOMAIN_COLORS) {
    if (domain === known || domain.endsWith(`.${known}`)) return color;
  }
  return DOMAIN_PALETTE[hashString(domain) % DOMAIN_PALETTE.length]!;
}

function hashString(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}
