import "dotenv/config";
import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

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
function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("response", (r) => {
    if (r.url().includes("/api/") && r.status() >= 400 && !r.url().endsWith("/auth/me")) errors.push(`${r.status()} ${r.url()}`);
  });
  return errors;
}

test("report centre: browse, refine and download Excel and PDF", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "admin@lourdescathedral.example");
  await page.locator(".sidebar").getByRole("button", { name: "Reports", exact: true }).click();
  await expect(page.locator(".report-item").first()).toBeVisible();
  await expect(page.locator(".report-view h2")).toHaveText("Register coverage by status");
  await expect(page.locator(".report-table tbody tr").first()).toBeVisible();
  await accessible(page);
  const [xlsx] = await Promise.all([page.waitForEvent("download"), page.locator(".report-actions").getByText("Excel").click()]);
  expect(xlsx.suggestedFilename()).toMatch(/^register-coverage-.*\.xlsx$/);
  const [pdf] = await Promise.all([page.waitForEvent("download"), page.locator(".report-actions").getByText("PDF").click()]);
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
  await page.getByRole("button", { name: /Register entries list/ }).click();
  await expect(page.getByText("Choose register to see this report.")).toBeVisible();
  await page.getByLabel(/Register \*/).selectOption("baptism");
  await expect(page.locator(".report-table")).toBeVisible();
  await page.getByRole("button", { name: /Member directory/ }).click();
  await expect(page.getByText("Enter a purpose to continue")).toBeVisible();
  await page.getByPlaceholder("e.g. Annual parish census").fill("Parish census review");
  await page.getByRole("button", { name: "Show report" }).click();
  await expect(page.locator(".report-table")).toBeVisible();
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(page.getByLabel("Choose a report")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test("learn Vestry shows role guides with progress", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "teacher@lourdescathedral.example");
  await page.getByRole("button", { name: "Learn Vestry" }).click();
  await expect(page.locator(".help-hero h2")).toHaveText("Catechism teacher");
  await expect(page.locator(".help-guide h2")).toBeVisible();
  await page.getByRole("button", { name: /Teach your catechism class/ }).click();
  await page.getByRole("button", { name: "Mark as done" }).click();
  await expect(page.locator(".help-ring")).toHaveAttribute("aria-label", /1 of/);
  await accessible(page);
  await page.getByRole("button", { name: /Open Catechism/ }).click();
  await expect(page.locator(".breadcrumb strong")).toHaveText("Catechism");
  expect(errors).toEqual([]);
});

test("super administrator data management requires each confirmation step", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "operator@vestry.example");
  await page.getByRole("button", { name: "Data management" }).click();
  await expect(page.locator(".reset-card")).toHaveCount(2);
  await accessible(page);
  await page.getByRole("button", { name: /Clear catechism module…/ }).click();
  const dialog = page.getByRole("dialog");
  const next = dialog.getByRole("button", { name: "Continue to step 2" });
  await expect(next).toBeDisabled();
  await dialog.getByPlaceholder(/Removing pilot test data/).fill("Browser test walkthrough only");
  await dialog.getByRole("checkbox").check();
  await next.click();
  await expect(dialog.getByRole("button", { name: "Continue to step 3" })).toBeDisabled();
  await dialog.getByRole("textbox").last().fill("CLEAR CATECHISM");
  await expect(dialog.getByRole("button", { name: "Continue to step 3" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await expect(page.locator(".reset-card")).toHaveCount(2);
  expect(errors).toEqual([]);
});
