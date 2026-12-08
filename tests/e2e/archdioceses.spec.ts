import "dotenv/config";
import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function login(page: Page, email: string) {
  await page.goto("/");
  await page.evaluate(() => localStorage.removeItem("vestry.archdiocese"));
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
  page.on("pageerror", (e) => errors.push("page error: " + e.message));
  return errors;
}
const nav = (page: Page, name: string) => page.locator("nav[aria-label='Main navigation'] button", { hasText: name }).first();
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);

test("the super administrator sees every archdiocese and works inside one", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "operator@vestry.example");
  await nav(page, "Archdioceses").click();
  await expect(page.locator(".arch-card").first()).toBeVisible();
  for (const name of ["Archeparchy of Thrissur", "Eparchy of Irinjalakuda", "Major Archeparchy of Ernakulam-Angamaly"])
    await expect(page.locator(".arch-card", { hasText: name }).first()).toBeVisible();
  const thrissur = page.locator(".arch-card", { hasText: "Archeparchy of Thrissur" }).first();
  await expect(thrissur).toContainText("Mar Andrews Thazhath");
  await expect(thrissur).toContainText(/2\d\d parishes/);
  await accessible(page);

  // Focus Thrissur with the top-bar switch: the parish directory then lists only its parishes.
  const sw = page.getByLabel("Archdiocese in view");
  await sw.selectOption({ label: "Thrissur" });
  await expect(page.locator("h1, .section-heading h2").first()).toContainText("Thrissur");
  await expect(page.locator(".hero-banner")).toContainText(/2\d\d parishes/);
  await page.getByLabel("Find a parish").fill("Chelakkara");
  const row = page.locator("tbody tr", { hasText: "Chelakkara, St. Mary Forane Church" });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Open parish" }).click();
  await expect(page.locator(".directory-profile")).toContainText("From the archdiocese directory");
  await expect(page.locator(".directory-profile a")).toHaveAttribute("href", "https://trichurarchdiocese.org/parish/120");
  await nav(page, "Parish calendar").click();
  await expect(page.locator("main")).toContainText("Holy Qurbana");
  await accessible(page);

  // Back to everything.
  await nav(page, "Parish directory").click();
  await page.getByLabel("Archdiocese in view").selectOption({ index: 0 });
  await expect(page.locator(".hero-banner")).not.toContainText(/2\d\d parishes/);
  expect(errors).toEqual([]);
});

test("placeholder (dummy) details are labelled in Irinjalakuda and Ernakulam-Angamaly", async ({ page }) => {
  await login(page, "operator@vestry.example");
  await page.getByLabel("Archdiocese in view").selectOption({ label: "Irinjalakuda" });
  await page.getByLabel("Find a parish").fill("Alamattam");
  const row = page.locator("tbody tr", { hasText: "Alamattam" });
  await expect(row.locator(".dummy-hint")).toContainText("Mass timings (dummy placeholder)");
  await row.getByRole("button", { name: "Open parish" }).click();
  await expect(page.locator(".directory-profile.warn")).toContainText("Dummy content");
  await accessible(page);
});

test("the Overseer can look everywhere and change nothing", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "overseer@vestry.example");
  await expect(page.locator(".oversight-banner.read-only")).toContainText("View only");
  await nav(page, "Archdioceses").click();
  await expect(page.locator(".arch-card").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Add archdiocese" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Edit / })).toHaveCount(0);
  await nav(page, "Parish directory").click();
  await expect(page.getByRole("button", { name: "Add parish" })).toHaveCount(0);
  await expect(page.locator("tbody select").first()).toBeDisabled();
  await page.locator("tbody tr").first().getByRole("button", { name: "Open parish" }).click();
  await expect(page.locator(".oversight-banner.read-only")).toBeVisible();
  expect(errors).toEqual([]);
  // A direct write attempt is refused by the server.
  const status = await page.evaluate(async () => {
    const me = await (await fetch("/api/v1/auth/me")).json();
    const r = await fetch("/api/v1/archdioceses", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": me.csrf, "X-Change-Reason": "Overseer write attempt" },
      body: JSON.stringify({ name: "Should not exist" }),
    });
    return r.status;
  });
  expect(status).toBe(403);
});

for (const width of [360, 768, 1280]) {
  test(`archdioceses page and switch fit a ${width}px screen`, async ({ page }) => {
    await page.setViewportSize({ width, height: 860 });
    await login(page, "operator@vestry.example");
    if (width < 1000) await page.getByRole("button", { name: "Open navigation", exact: true }).click();
    await nav(page, "Archdioceses").click();
    await expect(page.locator(".arch-card").first()).toBeVisible();
    await noOverflow(page);
  });
}

test("every forane belongs to an archdiocese, chosen when the forane is created", async ({ page }) => {
  const errors = watchErrors(page);
  const code = "LINK-" + Date.now().toString().slice(-6);
  await login(page, "operator@vestry.example");
  await page.getByLabel("Reason for changes").fill("Add a forane under the Eparchy of Irinjalakuda");
  // From an archdiocese card straight to its foranes.
  await nav(page, "Archdioceses").click();
  await page.getByRole("button", { name: "Foranes of Eparchy of Irinjalakuda" }).click();
  await expect(page.locator(".forane-card").first()).toBeVisible();
  await expect(page.locator(".forane-arch-chip").first()).toContainText("Irinjalakuda");
  // Back to all archdioceses: the cards are grouped under their archdiocese and can be filtered.
  await page.getByLabel("Archdiocese in view").selectOption({ index: 0 });
  await nav(page, "Foranes").click();
  await expect(page.locator(".forane-group-title", { hasText: "Archeparchy of Thrissur" })).toBeVisible();
  await page.getByRole("combobox", { name: "Archdiocese", exact: true }).selectOption({ label: "Eparchy of Irinjalakuda" });
  await expect(page.locator(".forane-group-title")).toHaveCount(1);
  await accessible(page);
  // Creating a forane asks for its archdiocese.
  await page.getByRole("button", { name: "Add forane", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const archSelect = dialog.getByRole("combobox", { name: "Archdiocese", exact: true });
  await expect(archSelect).toHaveValue(/.+/);
  await archSelect.selectOption({ label: "Eparchy of Irinjalakuda" });
  await dialog.getByLabel("Forane name", { exact: true }).fill("Link test forane " + code);
  await dialog.getByLabel("Forane code (uppercase)").fill(code);
  await dialog.getByRole("button", { name: "Create forane" }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByLabel("Find a forane").fill(code);
  const card = page.locator(".forane-card", { hasText: code });
  await expect(card.locator(".forane-arch-chip")).toContainText("Irinjalakuda");
  await card.getByRole("button", { name: "Open forane" }).click();
  await expect(page.locator(".hierarchy-trail")).toContainText("Eparchy of Irinjalakuda");
  await page.getByRole("button", { name: "Edit forane" }).click();
  await expect(page.getByRole("dialog").locator(".readonly-field")).toContainText("Eparchy of Irinjalakuda");
  expect(errors).toEqual([]);
});

test("a parish dashboard shows Archdiocese › Forane › Parish", async ({ page }) => {
  await login(page, "admin@lourdescathedral.example");
  const trail = page.locator(".hierarchy-trail");
  await expect(trail).toContainText("Archeparchy of Thrissur");
  await expect(trail).toContainText("Thrissur Cathedral Forane");
  await expect(trail).toContainText("Lourdes Metropolitan Cathedral");
});

test("central reports open for every archdiocese and downloads keep the archdiocese in view", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await login(page, "operator@vestry.example");
  await nav(page, "Reports").click();
  const items = page.locator(".report-item");
  await expect(items.first()).toBeVisible();
  for (const title of ["Parish statistics", "Catechism across parishes", "Bookings and collections across parishes", "Trustees and staff across parishes"]) {
    await page.locator(".report-item", { hasText: title }).first().click();
    await expect(page.locator(".report-view h2")).toHaveText(title);
    await expect(page.locator(".report-view .report-summary")).toBeVisible();
    await expect(page.locator(".report-view .error")).toHaveCount(0);
  }
  // With one archdiocese in view, the report and its Excel download cover only that archdiocese.
  await page.getByLabel("Archdiocese in view").selectOption({ label: "Irinjalakuda" });
  await nav(page, "Reports").click();
  await page.locator(".report-item", { hasText: "Catechism across parishes" }).first().click();
  await expect(page.locator(".report-summary")).toContainText("161");
  const href = await page.getByRole("link", { name: "Excel" }).getAttribute("href");
  expect(href).toContain("archdiocese_focus=");
  const download = await page.request.get(href!);
  expect(download.status()).toBe(200);
  await page.getByLabel("Archdiocese in view").selectOption({ index: 0 });
  expect(errors).toEqual([]);
});
