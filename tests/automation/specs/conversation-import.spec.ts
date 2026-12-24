import { expect, test, type Locator, type Page } from "@playwright/test";

import { automationCredentials } from "../support/automation-config";
import {
  SAMPLE_RECIPES,
  sampleConversationPasteText,
} from "../support/sample-chat";

const { email, password } = automationCredentials();

function candidateCard(page: Page, title: string): Locator {
  return page.locator("article.card").filter({ hasText: title });
}

async function ensureExpanded(card: Locator): Promise<void> {
  const toggle = card.locator("header button").first();
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}

async function saveCandidate(card: Locator): Promise<void> {
  await ensureExpanded(card);
  await card.getByRole("button", { name: "שמירה כטיוטה", exact: true }).click();
  await expect(card.getByText("נשמר כטיוטה", { exact: true })).toBeVisible();
  await ensureExpanded(card);
  await expect(
    card.getByRole("link", { name: "לעריכת המתכון", exact: true }),
  ).toBeVisible();
}

test.describe("AI conversation import (saved ChatGPT sample)", () => {
  test("splits the saved chat into recipes and saves each one through the UI", async ({
    page,
  }) => {
    const browserErrors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") browserErrors.push(message.text());
    });
    page.on("pageerror", (error) => browserErrors.push(error.message));

    await page.goto("/login");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.getByRole("button", { name: "כניסה", exact: true }).click();
    await expect(page).not.toHaveURL(/\/login/);

    await page.goto("/recipes/new");
    await page.getByRole("button", { name: "שיחה", exact: true }).click();

    await page.locator("#conversation-input").fill(sampleConversationPasteText());
    await expect(page.locator("#conversation-use-ai")).not.toBeChecked();
    await page.getByRole("button", { name: "חילוץ מתכונים", exact: true }).click();

    await expect(page).toHaveURL(/\/import\/conversation\/[^/?]+/);
    await expect(
      page.getByText("נמצאו 2 מתכונים", { exact: true }),
    ).toBeVisible({ timeout: 60_000 });

    // The saved conversation contains two complete recipes, in conversation order.
    const cards = page.locator("article.card");
    await expect(cards).toHaveCount(2);

    const beans = candidateCard(page, SAMPLE_RECIPES.greenBeans);
    const sauce = candidateCard(page, SAMPLE_RECIPES.sauceLatest);
    await expect(beans).toContainText(SAMPLE_RECIPES.greenBeans);
    await expect(sauce).toContainText(SAMPLE_RECIPES.sauceLatest);

    await ensureExpanded(beans);
    await ensureExpanded(sauce);

    // Ingredient/step counts prove trailing chat sections were not appended as steps.
    await expect(beans).toContainText("8 מצרכים · 7 שלבי הכנה");
    await expect(sauce).toContainText("7 מצרכים · 4 שלבי הכנה");

    // The follow-up questions are proposals on the green-beans recipe, not extra recipes.
    await expect(
      beans.getByText("שינויים אפשריים שנמצאו בשיחה", { exact: true }),
    ).toBeVisible();
    await expect(
      beans.getByText("האם יש תחליף לשקדים", { exact: true }).first(),
    ).toBeVisible();

    // The sauce has a base version and a variant; the latest variant is preselected.
    await expect(sauce.getByRole("button", { name: /גרסה 1/ })).toBeVisible();
    await expect(sauce.getByRole("button", { name: /גרסה 2/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Read-only preview renders the actual extracted recipe, not just counts.
    await beans.getByRole("button", { name: "לצפייה במתכון", exact: true }).click();
    await expect(beans.getByRole("heading", { name: "מצרכים", exact: true })).toBeVisible();
    await expect(
      beans.getByRole("heading", { name: "שלבי הכנה", exact: true }),
    ).toBeVisible();
    await expect(beans.getByText(/מרתיחים מים בסיר/)).toBeVisible();

    // Saving both candidates creates two separate recipes.
    await saveCandidate(beans);
    await saveCandidate(sauce);

    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "המתכונים שלי", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("2 מתכונים", { exact: true })).toBeVisible();
    await expect(
      page.getByText(SAMPLE_RECIPES.greenBeans, { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(SAMPLE_RECIPES.sauceLatest, { exact: true }),
    ).toBeVisible();

    expect(browserErrors).toEqual([]);
  });
});
