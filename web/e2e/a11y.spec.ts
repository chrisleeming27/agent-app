// CHR-35: accessibility pass to WCAG 2.1 AA on the vendor questionnaire and
// public fact sheet. Runs against the mock Supabase API (see playwright.config.ts).
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

async function seriousViolations(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return r.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

async function startQuestionnaire(page: Page) {
  await page.goto("/q/vendor-test");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Construction" })).toBeVisible();
}

test.describe("axe: no serious or critical issues", () => {
  for (const token of ["qr-test", "hazard", "missing"]) {
    test(`fact sheet (${token})`, async ({ page }) => {
      await page.goto(`/f/${token}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
    });
  }

  test("questionnaire intro, section, not-sure prompt, confirm and done", async ({ page }) => {
    await page.goto("/q/vendor-test");
    await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);

    await page.getByRole("button", { name: "Start" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Construction" })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);

    // "Not sure" on a significant question shows the are-you-sure prompt.
    await page.getByRole("group", { name: "When was it built, roughly?" }).getByRole("button", { name: "Not sure" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "This one matters to buyers" })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await page.getByRole("button", { name: "Keep as not sure" }).click();

    // Skip through the remaining sections to the check-and-send screen.
    const confirmHeading = page.getByRole("heading", { level: 1, name: "Check and send to your agent" });
    for (let i = 0; i < 12 && !(await confirmHeading.isVisible()); i++) {
      const current = await page.getByRole("heading", { level: 1 }).textContent();
      await page.getByRole("button", { name: /^(Save and continue|Continue)$/ }).click();
      await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(current ?? "");
    }
    await expect(confirmHeading).toBeFocused();
    expect(await seriousViolations(page)).toEqual([]);

    await page.getByRole("checkbox", { name: "My answers are true to the best of my knowledge." }).check();
    await page.getByRole("button", { name: "Send to my agent" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Thanks, that's everything" })).toBeFocused();
    expect(await seriousViolations(page)).toEqual([]);
  });
});

test("every questionnaire control has a name a screen reader announces", async ({ page }) => {
  await startQuestionnaire(page);
  await expect(page.getByRole("textbox", { name: "When was it built, roughly?" })).toBeVisible();
  // Each chip group is named by its question, so "Not sure" is never ambiguous.
  for (const q of ["When was it built, roughly?", "What are the outside walls clad in?", "What is the frame made of?"]) {
    await expect(page.getByRole("group", { name: q }).getByRole("button", { name: "Not sure" })).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Back to the start" })).toBeVisible();
});

test("fact sheet QR code is announced as an image", async ({ page }) => {
  await page.goto("/f/qr-test");
  await expect(page.getByRole("img", { name: "QR code for this fact sheet" })).toBeVisible();
});

test("questionnaire works by keyboard alone, with a visible focus ring", async ({ page, isMobile }) => {
  test.skip(isMobile, "keyboard flow is a desktop check");
  await page.goto("/q/vendor-test");
  await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Start" })).toBeFocused();
  await page.keyboard.press("Enter");

  // Focus moves to the new step's heading, so screen readers announce it.
  const heading = page.getByRole("heading", { level: 1, name: "Construction" });
  await expect(heading).toBeFocused();

  // Tab reaches every control, and each one shows a focus outline.
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    const f = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      return { text: (el.textContent ?? "").trim(), outline: getComputedStyle(el).outlineStyle };
    });
    expect(f.outline, `focus ring on "${f.text}"`).not.toBe("none");
    if (f.text === "Save and continue") break;
  }
  await expect(page.getByRole("button", { name: "Save and continue" })).toBeFocused();

  // Answer by keyboard: type the year, pick a chip with Space, continue with Enter.
  await page.getByRole("textbox", { name: "When was it built, roughly?" }).focus();
  await page.keyboard.type("1998");
  await page.getByRole("button", { name: "Brick" }).focus();
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: "Brick" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Save and continue" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Roof" })).toBeFocused();
});

test.describe("200% zoom / 320px reflow", () => {
  test.use({ viewport: { width: 320, height: 568 } });
  for (const path of ["/f/hazard", "/q/vendor-test"]) {
    test(`no horizontal scroll or clipped buttons on ${path}`, async ({ page }) => {
      await page.goto(path);
      if (path.startsWith("/q/")) {
        await page.getByRole("button", { name: "Start" }).click();
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      } else {
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      }
      const r = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        clipped: [...document.querySelectorAll("button")]
          .filter((b) => b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1)
          .map((b) => b.textContent),
      }));
      expect(r.overflow).toBe(0);
      expect(r.clipped).toEqual([]);
    });
  }
});

test("form control outlines meet 3:1 non-text contrast", async ({ page }) => {
  await startQuestionnaire(page);
  const ratio = await page.evaluate(() => {
    const rgb = (s: string) => (s.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const bg = lum(rgb(getComputedStyle(document.body).backgroundColor));
    const out: Record<string, number> = {};
    for (const sel of [".input", ".chip:not(.unsure)", ".btn-secondary"]) {
      const l = lum(rgb(getComputedStyle(document.querySelector(sel)!).borderTopColor));
      out[sel] = (Math.max(l, bg) + 0.05) / (Math.min(l, bg) + 0.05);
    }
    return out;
  });
  for (const [sel, r] of Object.entries(ratio)) expect(r, sel).toBeGreaterThanOrEqual(3);
});
