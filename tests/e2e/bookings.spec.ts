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
  page.on("pageerror", (e) => errors.push("page error: " + e.message));
  return errors;
}
const nav = (page: Page, name: string) => page.locator("nav[aria-label='Main navigation'] button", { hasText: name }).first();
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

test("the parish office books a Mass, receives payment and prints the receipt", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "clerk@lourdescathedral.example");
  await expect(page.locator(".bk-widget")).toBeVisible();
  await nav(page, "Bookings & receipts").click();
  await expect(page.locator(".bk-stats .stat-card")).toHaveCount(4);
  await expect(page.locator(".bk-trend-bar")).toHaveCount(6);
  await accessible(page);
  // Each sub-parish has its own dashboard.
  await page.locator(".bk-station-switch button", { hasText: "Underground Shrine (Crypt)" }).click();
  await expect(page.locator(".bk-station-switch button.selected")).toHaveText(/Underground Shrine/);
  await expect(page.locator(".bk-stats .stat-card").first()).toBeVisible();

  // New booking through the detail entry form, paid at the counter.
  const name = "Browser devotee " + Date.now();
  await page.getByRole("button", { name: "New booking" }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByRole("listitem").filter({ hasText: "Holy Mass intention" }).click();
  await dialog.getByLabel("Name *").fill(name);
  await dialog.getByLabel("Date of service *").fill(new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10));
  await dialog.getByLabel("Time").fill("06:30");
  await dialog.getByLabel("Intention *").fill("Thanksgiving from the browser test");
  await dialog.getByLabel("Amount (₹)").fill("350");
  await dialog.getByText("Payment received now").click();
  await dialog.getByRole("radio", { name: "UPI" }).click();
  await dialog.getByLabel("Transaction reference *").fill("UPI-E2E-1");
  await accessible(page);
  await dialog.getByRole("button", { name: "Save and issue receipt" }).click();
  dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: /Receipt RC\// })).toBeVisible();
  await expect(dialog.locator(".badge.bk-paid")).toHaveText("Paid");
  await expect(dialog.locator(".bk-dl")).toContainText("UPI-E2E-1");
  await accessible(page);
  // Printing loads the receipt PDF in a hidden frame for the print window.
  const pdf = page.waitForResponse((r) => /\/bookings\/[0-9a-f-]+\/pdf\?print=1/.test(r.url()));
  await dialog.getByRole("button", { name: /Print receipt/ }).click();
  const res = await pdf;
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("application/pdf");
  await expect(page.locator("#vestry-print-frame")).toHaveCount(1);
  await dialog.getByRole("button", { name: "Close dialog" }).click();

  // A booking awaiting payment is marked paid later. Record one first, so the step never depends on earlier runs.
  const dueStatus = await page.evaluate(async () => {
    const me = await (await fetch("/api/v1/auth/me")).json();
    const setup = await (await fetch("/api/v1/bookings/setup")).json();
    const type = setup.types.find((t: any) => t.code === "offering");
    const r = await fetch("/api/v1/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": me.csrf },
      body: JSON.stringify({ type_id: type.id, devotee_name: "Browser due offering", amount: 100, details: {} }),
    });
    return r.status;
  });
  expect([200, 201]).toContain(dueStatus);
  await page.reload();
  await expect(page.locator(".bk-stats .stat-card").first()).toBeVisible();
  await page.getByRole("tab", { name: "All bookings" }).click();
  await page.getByRole("tab", { name: "Payment due" }).click();
  await expect(page.locator(".bk-table tbody tr").first()).toBeVisible();
  await page.locator(".bk-table tbody tr").first().click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Mark payment received" }).click();
  const amount = dialog.getByLabel("Amount received (₹) *");
  if (!(await amount.inputValue())) await amount.fill("200");
  await dialog.getByRole("button", { name: "Issue receipt" }).click();
  await expect(dialog.locator(".badge.bk-paid")).toBeVisible();
  await dialog.getByRole("button", { name: "Close dialog" }).click();

  // Search finds the new booking by the devotee's name.
  await page.getByRole("tab", { name: "All", exact: true }).click();
  await page.getByLabel("Search bookings").fill(name);
  await expect(page.locator(".bk-table tbody tr", { hasText: name })).toHaveCount(1);
  for (const width of [360, 768]) {
    await page.setViewportSize({ width, height: 800 });
    await noOverflow(page);
  }
  await page.getByRole("tab", { name: "Dashboard" }).click();
  await noOverflow(page);
  expect(errors).toEqual([]);
});

test("parish authorities adjust booking types and sub-parishes", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "admin@lourdescathedral.example");
  await nav(page, "Bookings & receipts").click();
  await page.getByRole("tab", { name: /Types, sub-parishes/ }).click();
  await expect(page.locator(".bk-printer-card h2")).not.toBeEmpty();
  await accessible(page);
  await page.getByRole("button", { name: "Edit Nercha (vow)" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Suggested amount (₹)").fill("101");
  await accessible(page);
  await dialog.getByRole("button", { name: "Save type" }).click();
  await expect(page.locator(".bk-table tr", { hasText: "Nercha (vow)" })).toContainText("101.00");
  await page.getByRole("button", { name: "Add sub-parish" }).click();
  await page.getByRole("dialog").getByLabel("Name *").fill("Browser chapel " + Date.now());
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".bk-station", { hasText: "Browser chapel" }).first()).toBeVisible();
  await page.setViewportSize({ width: 360, height: 800 });
  await noOverflow(page);
  expect(errors).toEqual([]);
});

test("the archdiocese and forane follow collections across parishes", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "admin@thrissur-archdiocese.example");
  await expect(page.locator(".bk-widget")).toBeVisible();
  await nav(page, "Bookings & receipts").click();
  await expect(page.locator(".bk-stats .stat-card")).toHaveCount(4);
  const row = page.locator(".bk-table tbody tr.clickable", { hasText: /Lourdes Metropolitan Cathedral/ }).first();
  await row.getByRole("button", { name: /Lourdes Metropolitan Cathedral/ }).click();
  await expect(row.getByRole("button", { name: /Lourdes Metropolitan Cathedral/ })).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".bk-subrow", { hasText: "Underground Shrine (Crypt)" }).first()).toBeVisible();
  await accessible(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await noOverflow(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await row.getByRole("button", { name: "Open parish" }).click();
  await expect(page.locator(".bk-stats")).toBeVisible();
  await expect(page.getByRole("button", { name: "New booking" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("the super administrator chooses receipt printers", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "operator@vestry.example");
  await nav(page, "Receipt printers").click();
  await expect(page.locator(".bk-printer.default")).toBeVisible();
  await accessible(page);
  const name = "Counter thermal " + Date.now();
  await page.getByRole("button", { name: "Add printer" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name *").fill(name);
  await dialog.getByRole("radio", { name: /Thermal roll 80 mm/ }).click();
  await accessible(page);
  await dialog.getByRole("button", { name: "Save printer" }).click();
  const card = page.locator(".bk-printer", { hasText: name });
  await expect(card).toBeVisible();
  const sample = await page.request.get(await card.getByRole("link", { name: "Sample receipt" }).getAttribute("href") as string);
  expect(sample.status()).toBe(200);
  await page.getByLabel("Find a parish").fill("TCR-47");
  const parishRow = page.locator(".bk-table tbody tr:not(.bk-subrow)", { hasText: "TCR-47" }).first();
  const select = parishRow.getByRole("combobox");
  await select.selectOption({ label: name });
  await expect(parishRow.locator("td").nth(1)).toContainText(name);
  await expect(parishRow.locator("td").nth(1)).toContainText("Parish printer");
  await select.selectOption({ index: 0 });
  await expect(parishRow.locator("td").nth(1)).not.toContainText(name);
  await card.getByRole("button", { name: "Remove" }).click();
  await card.getByRole("button", { name: "Click to confirm" }).click();
  await expect(card).toHaveCount(0);
  await page.setViewportSize({ width: 360, height: 800 });
  await noOverflow(page);
  expect(errors).toEqual([]);
});

test("community roles never see bookings", async ({ page }) => {
  await login(page, "unit@lourdescathedral.example");
  await expect(nav(page, "Bookings & receipts")).toHaveCount(0);
});
