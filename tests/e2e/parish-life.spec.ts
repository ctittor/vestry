import "dotenv/config";
import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Uses the synthetic seed accounts (npm run db:seed).
async function login(page: Page, email: string) {
  await page.goto("/");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(process.env.SEED_PASSWORD!);
  await page.getByRole("button", { name: "Sign in to workspace" }).click();
  await expect(page.locator(".account")).toBeVisible();
}
async function accessible(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(r.violations).toEqual([]);
}

test("parish calendar, clergy and officiant field for parish staff", async ({ page }) => {
  await login(page, "admin@lourdescathedral.example");
  await page.getByRole("button", { name: "Parish calendar" }).click();
  await expect(page.getByRole("heading", { name: "Parish calendar" })).toBeVisible();
  await expect(page.locator(".month-grid")).toBeVisible();
  await accessible(page);
  await page.getByRole("button", { name: "Mass timings", exact: true }).first().click();
  await expect(page.locator(".mass-board")).toBeVisible();
  await page.getByRole("button", { name: "Parish clergy" }).click();
  await expect(page.getByRole("heading", { name: "Our priests & clergy" })).toBeVisible();
  await expect(page.locator(".clergy-hero")).toContainText(/parish priest/i);
  await accessible(page);
  await page.getByRole("button", { name: "Registers", exact: true }).click();
  await page.getByRole("button", { name: "New record" }).click();
  await expect(page.getByLabel("Officiant from parish clergy")).toBeVisible();
});

test("unit president lands on their unit and records a family; no registers", async ({ page }) => {
  await login(page, "unit@lourdescathedral.example");
  await expect(page.locator(".unit-hero")).toBeVisible();
  await expect(page.getByRole("button", { name: "Registers", exact: true })).toHaveCount(0);
  await accessible(page);
  await page.getByRole("button", { name: "Add a family" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a family" });
  await dialog.getByLabel("Family / house name *").fill("E2E family " + Date.now());
  await dialog.getByLabel("Full name").first().fill("E2E head");
  await dialog.getByRole("button", { name: "Save & send for review" }).click();
  await expect(page.locator(".toast")).toContainText("sent to the parish office");
});

test("catechism teacher sees only assigned classes; mobile layout fits", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "teacher@lourdescathedral.example");
  await expect(page.getByRole("heading", { name: "My catechism classes" })).toBeVisible();
  await expect(page.locator(".class-card:not(.view-only)")).toHaveCount(1);
  await expect(page.locator(".class-card.view-only")).not.toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await page.locator(".class-card").first().click();
  await expect(page.getByRole("dialog")).toContainText("Class teacher");
  await accessible(page);
});
