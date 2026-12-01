// CHR-54: "Next steps for buyers" on the public fact sheet, from the agent's
// own providers. Runs against the mock Supabase API (e2e/mock-supabase.mjs):
// /f/qr-test has providers (one with a referral benefit), /f/no-providers has
// none, /f/providers-off has the section switched off for the listing.
import { expect, test } from "@playwright/test";

const section = (page: import("@playwright/test").Page) => page.locator("details.next-steps");
const CHOOSE = "You can choose any building inspector or lawyer you like.";

test("shows the agent's inspectors and lawyers with Call and Website", async ({ page }) => {
  await page.goto("/f/qr-test");
  const s = section(page);
  await expect(s.getByRole("heading", { name: "Next steps for buyers" })).toBeVisible();
  await expect(s.getByText(CHOOSE)).toBeVisible();
  await expect(s.getByText("Not endorsed by the vendor.", { exact: false })).toBeVisible();
  await expect(s.getByRole("heading", { name: "Building inspectors" })).toBeVisible();
  await expect(s.getByRole("heading", { name: "Property lawyers" })).toBeVisible();
  await expect(s.getByText("Sample")).toHaveCount(0);

  const call = s.getByRole("link", { name: "Call Harbour Building Inspections" });
  await expect(call).toHaveAttribute("href", "tel:045550101");
  const site = s.getByRole("link", { name: /Harbour Building Inspections website/ });
  await expect(site).toHaveAttribute("target", "_blank");
  await expect(site).toHaveAttribute("rel", /noopener/);

  // Referral benefit disclosed next to that provider only.
  const harbour = s.locator(".provider").filter({ hasText: "Harbour Building Inspections" });
  await expect(harbour.getByText(/^Referral benefit: Test Agent or Example Realty receives a benefit if you use this provider \(\$100 referral fee\)\.$/)).toBeVisible();
  await expect(s.locator(".provider").filter({ hasText: "Northgate House Checks" }).getByText(/Referral benefit/)).toHaveCount(0);
});

test("with no providers, shows the general advice and no empty list", async ({ page }) => {
  await page.goto("/f/no-providers");
  const s = section(page);
  await expect(s.getByText(/get your own building inspection/)).toBeVisible();
  await expect(s.getByText(CHOOSE)).toBeVisible();
  await expect(s.locator(".provider-group, .provider")).toHaveCount(0);
  await expect(s.getByText(/Suggested by/)).toHaveCount(0);
});

test("switched off for the listing, the section doesn't show", async ({ page }) => {
  await page.goto("/f/providers-off");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(section(page)).toHaveCount(0);
});

test("not on the printed sheet", async ({ page }) => {
  await page.goto("/f/qr-test");
  await expect(section(page)).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(section(page)).toBeHidden();
});

test("no sideways scroll on a 375px phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/f/qr-test");
  await expect(section(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
