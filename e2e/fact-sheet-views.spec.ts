import { expect, test, type Page } from "@playwright/test";

import { AGENT_ID, mockSupabase, type MockDb } from "./support/mockSupabase";

// CHR-36: the listing screen shows buyer views and PDF downloads of the
// published fact sheet. Supabase is mocked in the browser; the counting and
// access rules were verified separately on Postgres 16 against the migration.

const APP = "http://localhost:8081";
const WEB = "http://localhost:3000";
const LISTING = "aaaaaaaa-0000-0000-0000-000000000036";
const daysAgo = (d: number) => new Date(Date.now() - d * 864e5).toISOString();

function seed(events?: { kind: "view" | "pdf"; created_at: string }[]): MockDb {
  const db: MockDb = {
    agents: [{ id: AGENT_ID, display_name: "Test Agent", license_number: null, agency_name: null, phone: "+64210000001" }],
    listings: [
      {
        id: LISTING, address_line: "36 View Road", suburb: "Kelburn", city: "Wellington", property_type: "house",
        status: "published", vendor_name: "Sam Vendor", vendor_phone: null, vendor_confirmed_at: "2026-11-20T00:00:00Z",
        qr_token: "qr36", signed_off_at: "2026-11-21T00:00:00Z", hazard_note: null, has_pending_review: false,
        created_at: "2026-11-20T00:00:00Z",
      },
    ],
    vendor_links: [],
    facts: [],
    fact_sheet_versions: [],
  };
  if (events) db.fact_sheet_events = events.map((e) => ({ listing_id: LISTING, ...e }));
  return db;
}

async function openListing(page: Page) {
  await page.goto(`${APP}/listing/${LISTING}`);
  await expect(page.getByText("3. Fact sheet and QR code")).toBeVisible({ timeout: 30_000 });
}

test.describe("CHR-36 fact sheet views on the listing screen", () => {
  test("shows total views, PDF downloads and views in the last 7 days", async ({ page, context }) => {
    await mockSupabase(
      context,
      seed([
        { kind: "view", created_at: daysAgo(0) },
        { kind: "view", created_at: daysAgo(2) },
        { kind: "view", created_at: daysAgo(10) },
        { kind: "pdf", created_at: daysAgo(1) },
      ]),
      { signedIn: true }
    );
    await openListing(page);
    await expect(page.getByText("Viewed 3 times · 1 PDF download", { exact: true })).toBeVisible();
    await expect(page.getByText("2 in the last 7 days", { exact: true })).toBeVisible();
  });

  test("a single view reads naturally", async ({ page, context }) => {
    await mockSupabase(context, seed([{ kind: "view", created_at: daysAgo(0) }]), { signedIn: true });
    await openListing(page);
    await expect(page.getByText("Viewed once · 0 PDF downloads", { exact: true })).toBeVisible();
    await expect(page.getByText("1 in the last 7 days", { exact: true })).toBeVisible();
  });

  test("with no views it says No views yet, with no zero-filled counts", async ({ page, context }) => {
    await mockSupabase(context, seed([]), { signedIn: true });
    await openListing(page);
    await expect(page.getByText("No views yet", { exact: true })).toBeVisible();
    await expect(page.getByText(/in the last 7 days|PDF download/)).toHaveCount(0);
  });

  test("if the views migration isn't applied, the screen works and shows no count", async ({ page, context }) => {
    await mockSupabase(context, seed(), { signedIn: true });
    await openListing(page);
    await expect(page.getByRole("button", { name: "Open fact sheet" })).toBeVisible();
    await expect(page.getByText(/Viewed|No views yet/)).toHaveCount(0);
  });

  test("Open fact sheet marks the visit as the agent's own; Share link stays clean", async ({ page, context }) => {
    await mockSupabase(context, seed([]), { signedIn: true });
    await context.addInitScript(() => {
      (window as unknown as { opened: string[] }).opened = [];
      window.open = (url?: string | URL) => {
        (window as unknown as { opened: string[] }).opened.push(String(url));
        return null;
      };
    });
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openListing(page);
    await page.getByRole("button", { name: "Open fact sheet" }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual([`${WEB}/f/qr36?from=agent`]);

    await page.getByRole("button", { name: "Share link" }).click();
    await expect(page.getByText("Fact sheet link copied.")).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`Fact sheet for 36 View Road: ${WEB}/f/qr36`);
  });

  test("an unpublished listing shows no view count", async ({ page, context }) => {
    const db = seed([{ kind: "view", created_at: daysAgo(0) }]);
    Object.assign(db.listings[0], { status: "vendor_submitted", signed_off_at: null });
    await mockSupabase(context, db, { signedIn: true });
    await openListing(page);
    await expect(page.getByText("Ready once you've signed off.")).toBeVisible();
    await expect(page.getByText(/Viewed|No views yet/)).toHaveCount(0);
  });
});
