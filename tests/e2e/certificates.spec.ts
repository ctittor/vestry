import "dotenv/config";
import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { accessModules } from "../../shared/access";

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
function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("response", (r) => {
    if (r.url().includes("/api/") && r.status() >= 400 && !r.url().endsWith("/auth/me")) errors.push(`${r.status()} ${r.url()}`);
  });
  return errors;
}

test("archdiocese sees ten designs per certificate and the access control centre", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "admin@thrissur-archdiocese.example");
  await page.getByRole("button", { name: "Certificate templates" }).click();
  await expect(page.locator(".template-card")).toHaveCount(10);
  await expect(page.locator(".template-card.active")).toHaveCount(1);
  await accessible(page);
  await page.getByRole("tab", { name: /Marriage/ }).click();
  await expect(page.locator(".template-card")).toHaveCount(10);
  await page.getByRole("button", { name: "Access control" }).click();
  await expect(page.locator(".module-switch")).toHaveCount(accessModules.length);
  await accessible(page);
  for (const tab of ["Roles & permissions", "Register fields", "Value lists", "Accounts & passwords"]) {
    await page.getByRole("tab", { name: tab }).click();
    await expect(page.locator(".loading")).toHaveCount(0);
  }
  await page.getByLabel("Search accounts").fill("lourdescathedral.example");
  await expect(page.getByText("priest@lourdescathedral.example")).toBeVisible();
  expect(errors).toEqual([]);
});

test("priest prepares a certificate with a live preview on desktop and mobile", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "priest@lourdescathedral.example");
  await page.getByRole("button", { name: "Certificates", exact: true }).click();
  await page.locator(".candidate-list button").first().click();
  await expect(page.locator(".issue-preview .cert-page")).toBeVisible();
  await expect(page.locator(".issue-preview .cert-church")).toContainText("Lourdes");
  await accessible(page);
  await page.setViewportSize({ width: 360, height: 760 });
  await expect(page.locator(".issue-preview .cert-page")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test("members change their own password from My account", async ({ page }) => {
  await login(page, "clerk@lourdescathedral.example");
  await page.goto("/#My%20account");
  await expect(page.getByRole("heading", { name: "Change your password" })).toBeVisible();
  await page.getByLabel("New password", { exact: true }).fill("weak");
  await expect(page.getByText(/Strength: Too weak/)).toBeVisible();
  await accessible(page);
});
