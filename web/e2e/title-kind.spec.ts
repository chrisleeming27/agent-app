// CHR-52: the body corporate questions follow the LINZ title when the listing
// is matched to LINZ, and the property type when it isn't. Runs against the
// mock Supabase API (e2e/mock-supabase.mjs), which has one vendor link and one
// fact sheet per case.
import { expect, test, type Page } from "@playwright/test";

const BC_QUESTIONS = [
  "What's the body corporate name or number?",
  "What are the body corporate levies?",
  "Do you know of weathertightness or remediation work on the building, past or planned?",
];
const BC_FACT_LABELS = ["Body corporate", "Levies", "Building remediation"];
// Nothing about the title or LINZ may reach the vendor.
const TITLE_WORDING = /LINZ|unit title|freehold|cross lease|stratum|title type|leasehold/i;

/** Clicks through every question section, returning each section's heading and text. */
async function walkQuestionnaire(page: Page, token: string) {
  await page.goto(`/q/${token}`);
  await page.getByRole("button", { name: "Start" }).click();
  const sections: { heading: string; text: string }[] = [];
  const h1 = page.getByRole("heading", { level: 1 });
  for (let i = 0; i < 14; i++) {
    await expect(h1).toBeFocused();
    const heading = (await h1.textContent()) ?? "";
    if (heading === "Photos and documents") break;
    sections.push({ heading, text: await page.locator("main").innerText() });
    await page.getByRole("button", { name: /^(Save and continue|Continue)$/ }).click();
    await expect(h1).not.toHaveText(heading);
  }
  return sections;
}

const allText = (s: { heading: string; text: string }[]) => s.map((x) => x.text).join("\n");

test.describe("CHR-52 questionnaire", () => {
  test("freehold house matched to LINZ: no body corporate questions", async ({ page }) => {
    const sections = await walkQuestionnaire(page, "vendor-freehold");
    const text = allText(sections);
    expect(sections.map((s) => s.heading)).not.toContain("Body corporate and building");
    for (const q of BC_QUESTIONS) expect(text).not.toContain(q);
    expect(text).not.toMatch(TITLE_WORDING);
  });

  test("freehold townhouse matched to LINZ: no body corporate questions, shared walls kept", async ({ page }) => {
    const sections = await walkQuestionnaire(page, "vendor-freehold-townhouse");
    const text = allText(sections);
    const headings = sections.map((s) => s.heading);
    expect(headings).not.toContain("Body corporate and building");
    expect(headings).toContain("Building");
    for (const q of BC_QUESTIONS) expect(text).not.toContain(q);
    expect(text).toContain("Does the home share walls with a neighbour?");
    expect(text).not.toMatch(TITLE_WORDING);
  });

  test("unit title set up as a house: body corporate questions show, with the follow-up", async ({ page }) => {
    const sections = await walkQuestionnaire(page, "vendor-unit-house");
    const text = allText(sections);
    expect(sections.map((s) => s.heading)).toContain("Body corporate and building");
    for (const q of BC_QUESTIONS) expect(text).toContain(q);
    // House questions still apply; apartment-only "shared walls" doesn't.
    expect(text).toContain("What kind of foundation does it have?");
    expect(text).not.toContain("Does the home share walls with a neighbour?");
    expect(text).not.toMatch(TITLE_WORDING);

    // The remediation follow-up still appears on "Yes".
    await page.goto("/q/vendor-unit-house");
    await page.getByRole("button", { name: "Start" }).click();
    const h1 = page.getByRole("heading", { level: 1 });
    while ((await h1.textContent()) !== "Body corporate and building") {
      const current = (await h1.textContent()) ?? "";
      await page.getByRole("button", { name: /^(Save and continue|Continue)$/ }).click();
      await expect(h1).not.toHaveText(current);
    }
    await page.getByRole("group", { name: BC_QUESTIONS[2] }).getByRole("button", { name: "Yes", exact: true }).click();
    await expect(page.getByText("What do you know about it?")).toBeVisible();
  });

  test("not matched to LINZ: the property type decides, as before", async ({ page }) => {
    const house = allText(await walkQuestionnaire(page, "vendor-test"));
    for (const q of BC_QUESTIONS) expect(house).not.toContain(q);

    const apartment = await walkQuestionnaire(page, "vendor-apartment");
    expect(apartment.map((s) => s.heading)).toContain("Body corporate and building");
    for (const q of BC_QUESTIONS) expect(allText(apartment)).toContain(q);
    expect(allText(apartment)).toContain("Does the home share walls with a neighbour?");
  });
});

test.describe("CHR-52 fact sheet", () => {
  const factLabels = (page: Page) => page.locator("details.section-fold .flabel").allInnerTexts();

  test("freehold house: hidden questions print nothing", async ({ page }) => {
    await page.goto("/f/qr-freehold");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const labels = await factLabels(page);
    expect(labels.length).toBeGreaterThan(0);
    for (const l of BC_FACT_LABELS) expect(labels).not.toContain(l);
    await expect(page.getByRole("heading", { name: "Body corporate and building" })).toHaveCount(0);
  });

  test("freehold townhouse: hidden questions print nothing", async ({ page }) => {
    await page.goto("/f/qr-freehold-townhouse");
    await expect(page.getByRole("heading", { name: "Building", exact: true })).toBeVisible();
    const labels = await factLabels(page);
    for (const l of BC_FACT_LABELS) expect(labels).not.toContain(l);
    expect(labels).toContain("Shared walls");
  });

  test("unit title set up as a house: body corporate rows show", async ({ page }) => {
    await page.goto("/f/qr-unit-house");
    await expect(page.getByRole("heading", { name: "Body corporate and building" })).toBeVisible();
    const labels = await factLabels(page);
    for (const l of BC_FACT_LABELS) expect(labels).toContain(l);
  });

  test("not matched to LINZ: apartment keeps its body corporate rows", async ({ page }) => {
    await page.goto("/f/qr-apartment");
    const labels = await factLabels(page);
    for (const l of BC_FACT_LABELS) expect(labels).toContain(l);
  });
});
