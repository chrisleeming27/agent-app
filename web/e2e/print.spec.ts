// CHR-53: the printed open-home sheet (Print / Save as PDF on /f/<token>) is
// always exactly one A4 page, and the on-screen fact sheet is unchanged.
// page.pdf() is Chromium-only, so these run in the desktop project.
// Runs against the mock Supabase API (see playwright.config.ts).
import { expect, test, type Page } from "@playwright/test";

// Count pages without a PDF library: Chromium writes one uncompressed
// "/Type /Page" object per page (checked against pdfinfo).
function pageCount(pdf: Buffer) {
  return (pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) ?? []).length;
}

async function printToA4(page: Page) {
  await page.emulateMedia({ media: "print" });
  const pdf = await page.pdf({ format: "A4", preferCSSPageSize: true });
  return pageCount(pdf);
}

// 1 CSS mm at 96 dpi.
const MM = 96 / 25.4;

test.describe("printed open-home sheet fits one A4 page", () => {
  test.skip(({ browserName, isMobile }) => browserName !== "chromium" || isMobile, "page.pdf is desktop Chromium only");

  const cases = [
    { token: "qr-test", what: "no disclosure note" },
    { token: "hazard", what: "a short disclosure note" },
    { token: "long", what: "a 600-character disclosure, long address and agency name, pending-review notice" },
  ];
  for (const { token, what } of cases) {
    test(`${token}: ${what}`, async ({ page }) => {
      await page.goto(`/f/${token}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await printToA4(page)).toBe(1);

      // Still in print media: the open-home summary and QR show, screen-only content and the button don't.
      await expect(page.locator(".print-summary")).toBeVisible();
      await expect(page.locator(".screen-only")).toBeHidden();
      await expect(page.getByRole("button", { name: "Print open-home sheet" })).toBeHidden();
      await expect(page.getByText("Scan for the full fact sheet:")).toBeVisible();
      await expect(page.getByText("Made with Know My Home")).toBeVisible();

      // QR at least 4 cm square, and entirely inside the printed page column.
      const qr = (await page.locator(".qr svg").boundingBox())!;
      expect(qr.width).toBeGreaterThanOrEqual(40 * MM);
      expect(qr.height).toBeGreaterThanOrEqual(40 * MM);
      const main = (await page.locator("main.page").boundingBox())!;
      expect(qr.y + qr.height).toBeLessThanOrEqual(main.y + main.height);
    });
  }

  test("long disclosure prints in full with smaller type and every key fact", async ({ page }) => {
    await page.goto("/f/long");
    await expect(page.locator(".hazard.hazard-long")).toBeVisible();
    expect(await printToA4(page)).toBe(1);
    const hazard = page.locator(".hazard");
    // Not clipped: the note's full height is shown.
    expect(await hazard.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    // Every key-fact row fits (none pushed into the clipped overflow column).
    const area = (await page.locator(".print-summary").boundingBox())!;
    for (const row of await page.locator(".print-summary .fact").all()) {
      const b = (await row.boundingBox())!;
      expect(b.x + b.width).toBeLessThanOrEqual(area.x + area.width + 1);
      expect(b.y + b.height).toBeLessThanOrEqual(area.y + area.height + 1);
    }
  });

  test("an extreme disclosure still prints on one page with the QR", async ({ page }) => {
    // A ~2,400-character note, set after hydration so React keeps it.
    await page.goto("/f/long", { waitUntil: "networkidle" });
    await page.locator(".hazard p").evaluate((el) => { el.textContent = (el.textContent ?? "").repeat(4); });
    expect((await page.locator(".hazard p").textContent())!.length).toBeGreaterThan(2000);
    expect(await printToA4(page)).toBe(1);
    const qr = (await page.locator(".qr svg").boundingBox())!;
    const main = (await page.locator("main.page").boundingBox())!;
    expect(qr.y + qr.height).toBeLessThanOrEqual(main.y + main.height);
  });
});

test.describe("on-screen fact sheet is unchanged by the print layout", () => {
  for (const token of ["qr-test", "long"]) {
    test(`${token}: screen shows everything, print summary hidden`, async ({ page }) => {
      await page.goto(`/f/${token}`);
      await expect(page.locator(".print-summary")).toBeHidden();
      await expect(page.locator(".screen-only")).toBeVisible();
      await expect(page.getByRole("button", { name: "Print open-home sheet" })).toBeVisible();
      const qr = (await page.locator(".qr svg").boundingBox())!;
      expect(Math.round(qr.width)).toBe(120);
      const mainStyle = await page.locator("main.page").evaluate((el) => getComputedStyle(el).display);
      expect(mainStyle).toBe("block");
    });
  }
});
