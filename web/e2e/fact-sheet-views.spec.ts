// CHR-36: the public fact sheet counts one view per browser per 30 minutes,
// counts Print / Save as PDF taps, never counts the agent's own views, and
// never gets in the buyer's way if counting fails.
import { expect, test, type Page, type Request } from "@playwright/test";

const RECORD = "/rest/v1/rpc/record_fact_sheet_event";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// Collect the events this page sends (the mock answers them).
function trackEvents(page: Page) {
  const sent: { p_qr_token: string; p_kind: string; p_visitor: string | null }[] = [];
  page.on("request", (r: Request) => {
    if (r.method() === "POST" && r.url().includes(RECORD)) sent.push(r.postDataJSON());
  });
  return sent;
}

async function openSheet(page: Page, path = "/f/qr-test") {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name: "51 Aro Street" })).toBeVisible();
}

test.beforeEach(async ({ context }) => {
  // Printing opens a native dialog; stub it so the test can tap the button.
  await context.addInitScript(() => {
    window.print = () => {};
  });
});

test("opening the fact sheet records one view, and a reload within 30 minutes records nothing", async ({ page }) => {
  const sent = trackEvents(page);
  await openSheet(page);
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ p_qr_token: "qr-test", p_kind: "view" });
  // No personal data: only a random ID, nothing tied to the device.
  expect(sent[0].p_visitor).toMatch(UUID);

  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(500);
  expect(sent.filter((e) => e.p_kind === "view")).toHaveLength(1);
});

test("after 30 minutes the same browser counts again, with a new random ID", async ({ page }) => {
  const sent = trackEvents(page);
  await openSheet(page);
  await expect.poll(() => sent.length).toBe(1);
  // Age the saved timestamps past the 30-minute window.
  await page.evaluate(() => {
    const old = Date.now() - 31 * 60 * 1000;
    localStorage.setItem("kmh-viewed:qr-test", String(old));
    const v = JSON.parse(localStorage.getItem("kmh-visitor")!);
    localStorage.setItem("kmh-visitor", JSON.stringify({ ...v, exp: old }));
  });
  await page.reload();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].p_kind).toBe("view");
  expect(sent[1].p_visitor).toMatch(UUID);
  expect(sent[1].p_visitor).not.toBe(sent[0].p_visitor);
});

test("tapping Print open-home sheet records one PDF download per tap", async ({ page }) => {
  const sent = trackEvents(page);
  await openSheet(page);
  await expect.poll(() => sent.length).toBe(1);
  await page.getByRole("button", { name: "Print open-home sheet" }).click();
  await expect.poll(() => sent.filter((e) => e.p_kind === "pdf").length).toBe(1);
  expect(sent.find((e) => e.p_kind === "pdf")).toMatchObject({ p_qr_token: "qr-test", p_visitor: sent[0].p_visitor });
});

test("the agent's own view (opened from the agent app) isn't counted, now or later", async ({ page }) => {
  const sent = trackEvents(page);
  await openSheet(page, "/f/qr-test?from=agent");
  // The marker is removed so a link copied from the address bar still counts.
  await expect(page).toHaveURL(/\/f\/qr-test$/);
  await page.getByRole("button", { name: "Print open-home sheet" }).click();
  // A later visit from the same browser without the marker isn't counted either.
  await openSheet(page);
  await page.waitForTimeout(500);
  expect(sent).toEqual([]);
});

test("a missing fact sheet records nothing", async ({ page }) => {
  const sent = trackEvents(page);
  await page.goto("/f/missing");
  await expect(page.getByRole("heading", { level: 1, name: "This fact sheet isn't available" })).toBeVisible();
  await page.waitForTimeout(500);
  expect(sent).toEqual([]);
});

test("if counting isn't available (migration not applied), the fact sheet works as before", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(`**${RECORD}`, (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ code: "PGRST202", message: "not found" }) })
  );
  await openSheet(page);
  await page.getByRole("button", { name: "Print open-home sheet" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "51 Aro Street" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("with browser storage blocked, a view is still counted once per load", async ({ page, context }) => {
  await context.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } });
  });
  const sent = trackEvents(page);
  await openSheet(page);
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ p_kind: "view", p_visitor: null });
});
