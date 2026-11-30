// CHR-36: fact sheet views and Download PDF taps are counted, once per browser
// per 30 minutes, and never for the agent's own views. Runs against the mock
// Supabase API (e2e/mock-supabase.mjs), which mirrors record_fact_sheet_event.
import { expect, test, type Page } from "@playwright/test";

const MOCK = "http://localhost:54321";
type Event = { kind: "view" | "pdf"; visitor_key: string | null };

// Every token except "missing" is a live fact sheet in the mock, so each test
// uses its own token and the counts can't be touched by tests running alongside.
let n = 0;
const freshToken = (project: string) => `qr-e2e-${project}-${Date.now()}-${++n}`;

async function events(token: string): Promise<Event[]> {
  return (await fetch(`${MOCK}/__test/fact-sheet-events?token=${token}`)).json();
}
const views = async (token: string) => (await events(token)).filter((e) => e.kind === "view").length;
const pdfs = async (token: string) => (await events(token)).filter((e) => e.kind === "pdf").length;

async function open(page: Page, path: string) {
  const counted = page.waitForResponse((r) => r.url().endsWith("/api/fact-sheet-event")).catch(() => null);
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await counted;
}

async function tapPdf(page: Page) {
  await page.evaluate(() => {
    window.print = () => {};
  });
  const done = page.waitForResponse((r) => r.url().endsWith("/api/fact-sheet-event"));
  await page.getByRole("button", { name: "Print open-home sheet" }).click();
  await done;
}

test("opening the fact sheet counts one view; reloads within 30 minutes don't", async ({ page }, info) => {
  const token = freshToken(info.project.name);
  await open(page, `/f/${token}`);
  await expect.poll(() => views(token)).toBe(1);

  await open(page, `/f/${token}`);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(500);
  expect(await views(token)).toBe(1);

  // No IP or device ID: the only visitor value is a random UUID.
  const [e] = await events(token);
  expect(e.visitor_key).toMatch(/^[0-9a-f-]{36}$/);
  expect(Object.keys(e).sort()).toEqual(["kind", "visitor_key"]);
});

test("after 30 minutes the same browser counts again; another browser counts separately", async ({ page, browser }, info) => {
  const token = freshToken(info.project.name);
  await open(page, `/f/${token}`);
  await expect.poll(() => views(token)).toBe(1);

  // The browser's random key expires after 30 minutes and a new one is made.
  await page.evaluate(() => {
    const v = JSON.parse(localStorage.getItem("kmh-visitor") ?? "{}");
    localStorage.setItem("kmh-visitor", JSON.stringify({ ...v, until: Date.now() - 1 }));
  });
  await open(page, `/f/${token}`);
  await expect.poll(() => views(token)).toBe(2);

  const other = await browser.newContext();
  const p2 = await other.newPage();
  await open(p2, `/f/${token}`);
  await expect.poll(() => views(token)).toBe(3);
  await other.close();
});

test("tapping Download PDF counts one download, double taps once", async ({ page }, info) => {
  const token = freshToken(info.project.name);
  await open(page, `/f/${token}`);
  await tapPdf(page);
  await expect.poll(() => pdfs(token)).toBe(1);
  await tapPdf(page);
  expect(await pdfs(token)).toBe(1);
  expect(await views(token)).toBe(1);
});

test("the agent's own views and downloads aren't counted", async ({ page }, info) => {
  const token = freshToken(info.project.name);
  // The agent app opens the fact sheet with #agent on the end.
  await page.goto(`/f/${token}#agent`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // The marker is taken off the address so it isn't copied on.
  await expect(page).toHaveURL(new RegExp(`/f/${token}$`));
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.evaluate(() => {
    window.print = () => {};
  });
  await page.getByRole("button", { name: "Print open-home sheet" }).click();
  await page.waitForTimeout(800);
  expect(await events(token)).toEqual([]);
});

test("a fact sheet that isn't available counts nothing", async ({ page }) => {
  await page.goto("/f/missing");
  await expect(page.getByRole("heading", { level: 1, name: "This fact sheet isn't available" })).toBeVisible();
  await page.waitForTimeout(500);
  expect(await events("missing")).toEqual([]);
});

test("the fact sheet still works if counting fails", async ({ page }, info) => {
  await page.route("**/api/fact-sheet-event", (r) => r.abort());
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`/f/${freshToken(info.project.name)}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Print open-home sheet" })).toBeEnabled();
  expect(errors).toEqual([]);
});

test("the event route rejects bad input", async ({ request }) => {
  expect((await request.post("/api/fact-sheet-event", { data: { token: "qr-test", kind: "share" } })).status()).toBe(400);
  expect((await request.post("/api/fact-sheet-event", { data: { token: "../x", kind: "view" } })).status()).toBe(400);
});
