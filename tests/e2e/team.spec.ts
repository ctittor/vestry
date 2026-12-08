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
const nav = (page: Page, name: string) => page.locator("nav[aria-label='Main navigation'] button", { hasText: name }).first();

test("parish authorities keep the trustees and staff list", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "admin@lourdescathedral.example");
  await nav(page, "Trustees & staff").click();
  await expect(page.locator(".team-section").first()).toBeVisible();
  await expect(page.locator("#team-trustee .team-card").first()).toBeVisible();
  await accessible(page);
  await page.getByRole("button", { name: "Add to the team" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "Parish council" }).click();
  await dialog.getByLabel("Position *").fill("Council member");
  await dialog.getByLabel("Full name *").fill("Browser Council Member " + Date.now());
  await accessible(page);
  await dialog.getByRole("button", { name: "Add to the team" }).click();
  await expect(page.locator("#team-council .team-card", { hasText: "Browser Council Member" }).first()).toBeVisible();
  await page.getByRole("tab", { name: /Former/ }).click();
  await expect(page.locator(".team-card.former").first()).toBeVisible();
  await page.setViewportSize({ width: 360, height: 780 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test("archdiocese sees each church's trustees and staff", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "admin@thrissur-archdiocese.example");
  await page.getByLabel("Find a parish").fill("TCR-47");
  await page.getByRole("button", { name: /Trustees and staff of Thrissur Cathedral/ }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".team-view-group h4").first()).toHaveText("Trustees");
  await accessible(page);
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await nav(page, "Church directory").click();
  await page.getByLabel("Search church directory").fill("Our Lady of Lourdes Metropolitan");
  await page.locator(".church-directory-body", { hasText: /Lourdes Metropolitan Cathedral/ }).first().getByRole("button", { name: "Church details & buildings" }).click();
  await expect(page.locator(".church-team .team-view-group").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("unit presidents do not see the parish team", async ({ page }) => {
  await login(page, "unit@lourdescathedral.example");
  await expect(nav(page, "Trustees & staff")).toHaveCount(0);
});
