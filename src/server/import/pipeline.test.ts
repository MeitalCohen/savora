import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import type { FetchLike, FetchResponseLike } from "./fetcher";
import { processImportJob } from "./pipeline";
import { getImportJob, submitImport } from "./service";

const RECIPE_HTML = `<!doctype html>
<html lang="he">
  <head>
    <title>עוגת תפוזים | אתר מתכונים</title>
    <meta property="og:title" content="עוגת תפוזים" />
    <script type="application/ld+json">
      {
        "@context": "https://schema.org",
        "@type": "Recipe",
        "name": "עוגת תפוזים",
        "description": "עוגה בחושה",
        "recipeYield": "8",
        "prepTime": "PT15M",
        "cookTime": "PT45M",
        "author": { "@type": "Person", "name": "דנה" },
        "inLanguage": "he",
        "recipeIngredient": ["2 כוסות קמח", "1/2 כוס סוכר", "חופן מלח"],
        "recipeInstructions": [
          { "@type": "HowToStep", "text": "מערבבים את המצרכים היבשים." },
          { "@type": "HowToStep", "text": "אופים 45 דקות." }
        ]
      }
    </script>
  </head>
  <body><article><h1>עוגת תפוזים</h1><p>עוגה בחושה וקלה.</p></article></body>
</html>`;

const NO_RECIPE_HTML = `<!doctype html><html lang="he"><head><title>מאמר</title></head>
<body><article><h1>מאמר על עוגות</h1><p>טקסט בלבד, בלי נתונים מובנים.</p></article></body></html>`;

function fakeResponse(body: string, status = 200, headers: Record<string, string> = {}): FetchResponseLike {
  return {
    status,
    headers: {
      get: (name) => {
        const map: Record<string, string> = { "content-type": "text/html; charset=utf-8", ...headers };
        return map[name.toLowerCase()] ?? null;
      },
    },
    body: new Response(body).body as ReadableStream<Uint8Array>,
  };
}

function htmlFetcher(html: string): FetchLike {
  return async () => fakeResponse(html);
}

async function resetDatabase(): Promise<void> {
  await prisma.cookingAttempt.deleteMany();
  await prisma.ingredient.deleteMany();
  await prisma.instructionStep.deleteMany();
  await prisma.recipeSource.deleteMany();
  await prisma.importJob.deleteMany();
  await prisma.recipe.deleteMany();
  await prisma.user.deleteMany();
}

async function createUser(username = "meital"): Promise<string> {
  const user = await prisma.user.create({
    data: { username, displayName: username, passwordHash: "scrypt$test" },
    select: { id: true },
  });
  return user.id;
}

async function submitUrl(ownerId: string, url = "https://www.example.com/orange-cake"): Promise<string> {
  const result = await submitImport({ ownerId, url, inputChannel: "WEBSITE" });
  if (!result.ok) throw new Error(`fixture rejected: ${result.message}`);
  return result.jobId;
}

beforeEach(async () => {
  await resetDatabase();
});

describe("processImportJob — successful import", () => {
  it("creates a NEEDS_REVIEW draft from Schema.org data and links it to the job", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId);

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(RECIPE_HTML) });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("COMPLETED");
    expect(job?.stage).toBe("DONE");
    expect(job?.recipeId).not.toBeNull();
    expect(job?.errorCode).toBeNull();
    expect(job?.completedAt).not.toBeNull();

    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: job?.recipeId ?? "" },
      include: { ingredients: { orderBy: { position: "asc" } }, steps: { orderBy: { position: "asc" } }, sources: true },
    });

    expect(recipe.title).toBe("עוגת תפוזים");
    expect(recipe.status).toBe("NEEDS_REVIEW");
    expect(recipe.language).toBe("he");
    expect(recipe.prepTimeMinutes).toBe(15);
    expect(recipe.cookTimeMinutes).toBe(45);
    expect(recipe.servings?.toString()).toBe("8");

    expect(recipe.ingredients).toHaveLength(3);
    expect(recipe.ingredients[1].name).toBe("סוכר");
    expect(recipe.ingredients[1].quantity?.toString()).toBe("0.5");
    expect(recipe.ingredients[1].originalQuantityText).toBe("1/2");
    expect(recipe.ingredients[2]).toMatchObject({ name: "מלח", quantity: null, unit: "חופן" });

    expect(recipe.steps.map((step) => step.text)).toEqual([
      "מערבבים את המצרכים היבשים.",
      "אופים 45 דקות.",
    ]);

    expect(recipe.sources).toHaveLength(1);
    expect(recipe.sources[0]).toMatchObject({
      platform: "example.com",
      sourceUrl: "https://www.example.com/orange-cake",
      sourceType: "RECIPE_WEBPAGE",
      accessStatus: "SUCCESS",
      sourceTitle: "עוגת תפוזים",
      sourceAuthor: "דנה",
    });

    // Raw extraction is kept separately from the (future) user edits.
    expect(recipe.extractionJson).toBeTruthy();
    const extraction = JSON.parse(recipe.extractionJson ?? "{}") as Record<string, unknown>;
    expect(extraction.method).toBe("JSONLD");
    expect(extraction.sourceUrl).toBe("https://www.example.com/orange-cake");
  });

  it("records pipeline evidence on the job", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId);

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(RECIPE_HTML) });

    const row = await prisma.importJob.findUniqueOrThrow({ where: { id: jobId } });
    const evidence = JSON.parse(row.extractionJson ?? "{}") as Record<string, unknown>;

    expect(evidence).toMatchObject({
      method: "JSONLD",
      httpStatus: 200,
      jsonLdRecipes: 1,
      ingredientCount: 3,
      stepCount: 2,
    });
    expect(evidence.finalUrl).toBe("https://www.example.com/orange-cake");
    expect(typeof evidence.textExcerpt).toBe("string");
  });

  it("is idempotent: a second run never duplicates the recipe", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId);

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(RECIPE_HTML) });
    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(RECIPE_HTML) });

    expect(await prisma.recipe.count()).toBe(1);
    expect(await prisma.importJob.count()).toBe(1);
  });

  it("processes a queued job through the worker path (allowStaleMs)", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId);

    await processImportJob(jobId, { allowStaleMs: 120_000 }, { fetchImpl: htmlFetcher(RECIPE_HTML) });

    expect((await getImportJob(ownerId, jobId))?.status).toBe("COMPLETED");
  });
});

describe("processImportJob — failures", () => {
  it("fails with NO_STRUCTURED_RECIPE when the page has no Recipe data", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId);

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(NO_RECIPE_HTML) });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("FAILED");
    expect(job?.errorCode).toBe("NO_STRUCTURED_RECIPE");
    expect(job?.recipeId).toBeNull();
    expect(job?.stage).toBe("EXTRACT");
    expect(await prisma.recipe.count()).toBe(0);
  });

  it("keeps the readable text as evidence when there is no structured data", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId);

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(NO_RECIPE_HTML) });

    const row = await prisma.importJob.findUniqueOrThrow({ where: { id: jobId } });
    const evidence = JSON.parse(row.extractionJson ?? "{}") as Record<string, unknown>;
    expect(String(evidence.textExcerpt)).toContain("טקסט בלבד");
    expect(evidence.jsonLdRecipes).toBe(0);
  });

  it("blocks a redirect that points at a private address", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId);

    await processImportJob(jobId, {}, {
      fetchImpl: async () => fakeResponse("", 302, { location: "http://127.0.0.1/admin" }),
    });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("BLOCKED");
    expect(job?.errorCode).toBe("BLOCKED_URL");
    expect(await prisma.recipe.count()).toBe(0);
  });

  it("fails an HTTP error page without creating a recipe", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId);

    await processImportJob(jobId, {}, { fetchImpl: async () => fakeResponse("nope", 404) });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("FAILED");
    expect(job?.errorCode).toBe("HTTP_ERROR");
  });

  it("re-validates the stored URL, even if a job was created another way", async () => {
    const ownerId = await createUser();
    const job = await prisma.importJob.create({
      data: {
        ownerId,
        submittedUrl: "http://169.254.169.254/latest/meta-data/",
        inputChannel: "OTHER",
        status: "QUEUED",
      },
      select: { id: true },
    });

    await processImportJob(job.id, {}, { fetchImpl: htmlFetcher(RECIPE_HTML) });

    const updated = await getImportJob(ownerId, job.id);
    expect(updated?.status).toBe("BLOCKED");
    expect(updated?.errorCode).toBe("BLOCKED_URL");
  });
});

describe("submitImport", () => {
  it("rejects a private URL without creating a job", async () => {
    const ownerId = await createUser();
    const result = await submitImport({
      ownerId,
      url: "http://127.0.0.1:8080/recipe",
      inputChannel: "WEBSITE",
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("UNSAFE_PORT");
    expect(await prisma.importJob.count()).toBe(0);
  });

  it("normalizes the stored URL", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId, "  HTTPS://Example.com/Recipe  ");

    const job = await getImportJob(ownerId, jobId);
    expect(job?.submittedUrl).toBe("https://example.com/Recipe");
    expect(job?.status).toBe("QUEUED");
    expect(job?.stage).toBe("VALIDATE_URL");
  });

  it("scopes jobs to their owner", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");
    const jobId = await submitUrl(ownerId);

    expect(await getImportJob(strangerId, jobId)).toBeNull();
  });
});
