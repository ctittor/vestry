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

test("menu selection glides to the active item without spilling light", async ({ page }) => {
  await login(page, "admin@thrissur-archdiocese.example");
  await nav(page, "Reports").click();
  const glider = page.locator(".nav-glider.on");
  await expect(glider).toBeVisible();
  await page.waitForTimeout(600);
  const [g, item] = await Promise.all([glider.boundingBox(), nav(page, "Reports").boundingBox()]);
  expect(Math.abs(g!.y - item!.y)).toBeLessThan(2);
  expect(Math.abs(g!.height - item!.height)).toBeLessThan(2);
  // No ripple ink is left behind on menu items.
  await expect(page.locator("nav .ripple-host, nav .ripple-ink")).toHaveCount(0);
});

test("archdiocese office staff keep the register of priests and religious", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "staff@thrissur-archdiocese.example");
  await expect(nav(page, "Access control")).toHaveCount(0);
  await expect(nav(page, "Certificate templates")).toHaveCount(0);
  await nav(page, "Priests & religious").click();
  await expect(page.locator(".registry-row").first()).toBeVisible();
  await accessible(page);
  await page.getByLabel("Search the register").fill("Vallooran");
  await page.locator(".registry-row", { hasText: "Jose Vallooran" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Current assignments")).toBeVisible();
  await accessible(page);
  await dialog.getByRole("button", { name: "Transfer" }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Record transfer" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("tab", { name: "Transfers & appointments" }).click();
  await page.getByLabel("Year").selectOption("");
  // The real register has no recorded transfers yet: the list or its empty state is shown.
  await expect(page.locator(".transfer-list li, main .empty").first()).toBeVisible();
  await page.getByRole("tab", { name: "Vacancies" }).click();
  await accessible(page);
  await page.setViewportSize({ width: 360, height: 780 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test("super administrator adjusts an office staff member's permissions", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "operator@vestry.example");
  const panel = page.locator(".central-accounts");
  await panel.scrollIntoViewIfNeeded();
  await panel.getByRole("button", { name: "Permissions" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "delete & archive" })).toHaveAttribute("aria-pressed", "false");
  await accessible(page);
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  expect(errors).toEqual([]);
});
