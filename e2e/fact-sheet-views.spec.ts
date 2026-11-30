import { expect, test, type Page } from "@playwright/test";

import { AGENT_ID, mockSupabase, type MockDb } from "./support/mockSupabase";

// CHR-36: the agent's listing screen shows how often buyers viewed the fact
// sheet. Counting itself (de-dupe, agent's own views) is covered in
// web/e2e/fact-sheet-views.spec.ts against the web mock.

const APP = "http://localhost:8081";
const VIEWED = "bbbbbbbb-0000-0000-0000-000000000001";
const QUIET = "bbbbbbbb-0000-0000-0000-000000000002";
const DRAFT = "bbbbbbbb-0000-0000-0000-000000000003";

const listing = (id: string, address_line: string, status: string, qr_token: string) => ({
  id, agent_id: AGENT_ID, address_line, suburb: "Thorndon", city: "Wellington", property_type: "house", status,
  vendor_name: "Sam Vendor", vendor_phone: null, vendor_confirmed_at: "2026-11-20T00:00:00Z", qr_token,
  signed_off_at: status === "published" ? "2026-11-21T00:00:00Z" : null, hazard_note: null, has_pending_review: false,
  created_at: "2026-11-20T00:00:00Z",
});

function seed(): MockDb {
  return {
    agents: [{ id: AGENT_ID, display_name: "Test Agent", license_number: null, agency_name: null, phone: "+64210000001" }],
    listings: [
      listing(VIEWED, "12 Tui Lane", "published", "qrviewed"),
      listing(QUIET, "8 Kea Road", "published", "qrquiet"),
      listing(DRAFT, "3 Ruru Street", "sent_to_vendor", "qrdraft"),
    ],
    fact_sheet_stats: [
      { listing_id: VIEWED, views: 34, pdf_downloads: 12, views_7d: 5 },
      { listing_id: DRAFT, views: 9, pdf_downloads: 0, views_7d: 9 },
    ],
  };
}

async function openListing(page: Page, id: string) {
  await page.goto(`${APP}/listing/${id}`);
  await expect(page.getByText("3. Fact sheet and QR code")).toBeVisible({ timeout: 30_000 });
}

test("shows total views, PDF downloads and views in the last 7 days", async ({ page, context }) => {
  await mockSupabase(context, seed(), { signedIn: true });
  await openListing(page, VIEWED);
  await expect(page.getByText("Buyer views")).toBeVisible();
  await expect(page.getByText("Viewed 34 times · 12 PDF downloads")).toBeVisible();
  await expect(page.getByText("5 views in the last 7 days")).toBeVisible();
});

test('a listing with no views shows "No views yet", not zeros', async ({ page, context }) => {
  await mockSupabase(context, seed(), { signedIn: true });
  await openListing(page, QUIET);
  await expect(page.getByText("No views yet")).toBeVisible();
  await expect(page.getByText(/Viewed 0|0 PDF|0 views/)).toHaveCount(0);
});

test("no view counts before sign-off", async ({ page, context }) => {
  await mockSupabase(context, seed(), { signedIn: true });
  await openListing(page, DRAFT);
  await expect(page.getByText("Ready once you've signed off.")).toBeVisible();
  await expect(page.getByText("Buyer views")).toHaveCount(0);
});

test("Open fact sheet uses the agent's link, so their views aren't counted", async ({ page, context }) => {
  await mockSupabase(context, seed(), { signedIn: true });
  await context.route("http://localhost:3000/f/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<h1>stub</h1>" }));
  await openListing(page, VIEWED);
  const [sheet] = await Promise.all([context.waitForEvent("page"), page.getByRole("button", { name: "Open fact sheet" }).click()]);
  expect(sheet.url()).toBe("http://localhost:3000/f/qrviewed#agent");
});
