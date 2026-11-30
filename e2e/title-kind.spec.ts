import { expect, test } from "@playwright/test";

import { AGENT_ID, mockSupabase, type MockDb } from "./support/mockSupabase";

// CHR-52: a unit-title listing set up as a house. The agent still sees the
// unit-title flag, and the review screen shows the body corporate questions
// the vendor was asked. A plain freehold title hides them.

const APP = "http://localhost:8081";
const WEB = "http://localhost:3000";
const LISTING = "aaaaaaaa-0000-0000-0000-000000000052";

const title = (type: string, estate_description: string, shared_extent: boolean) => ({
  title_no: "WN12A/345", type, status: "LIVE", issue_date: "1998-03-02", guarantee_status: "Guarantee", estate_description, shared_extent,
});
const linz = (kind: "unit" | "freehold") => ({
  address: { address_id: 1, full_address: "Unit B, 7 Tory Street, Te Aro, Wellington", address_line: "Unit B, 7 Tory Street", suburb: "Te Aro", city: "Wellington", territorial_authority: "Wellington City", lat: -41.29, lng: 174.78 },
  location: { lat: -41.29, lng: 174.78 },
  titles: [kind === "unit"
    ? title("Unit Title", "Stratum in Freehold, 1/1, Unit B Deposited Plan 5678", true)
    : title("Freehold", "Fee Simple, 1/1, Lot 2 Deposited Plan 1234", false)],
  estates: [{ title_no: "WN12A/345", type: kind === "unit" ? "Stratum in Freehold" : "Fee Simple", share: "1/1", legal_description: null, area_m2: null }],
  parcels: [], building: null, valuation: null, retrieved_at: "2026-11-29T00:00:00Z",
});

function seed(kind: "unit" | "freehold"): MockDb {
  const inTwoWeeks = new Date(Date.now() + 14 * 864e5).toISOString();
  return {
    agents: [{ id: AGENT_ID, display_name: "Test Agent", license_number: null, agency_name: null, phone: "+64210000001" }],
    listings: [{
      id: LISTING, address_line: "Unit B, 7 Tory Street", suburb: "Te Aro", city: "Wellington", property_type: "house",
      status: "sent_to_vendor", vendor_name: "Sam Vendor", vendor_phone: "+64211234567", vendor_confirmed_at: null,
      qr_token: "qr52", signed_off_at: null, hazard_note: null, has_pending_review: false, created_at: "2026-11-20T00:00:00Z",
      linz_address_id: 1, lat: -41.29, lng: 174.78,
    }],
    listing_linz: [{ listing_id: LISTING, address_id: 1, data: linz(kind), fetched_at: "2026-11-29T00:00:00Z" }],
    vendor_links: [{ id: "link-52", listing_id: LISTING, token: "token52", expires_at: inTwoWeeks, revoked_at: null, created_at: "2026-11-25T00:00:00Z" }],
    facts: [{ id: "f1", listing_id: LISTING, field_key: "bc_levies", value: "$4,200 a year", not_sure: false, not_sure_confirmed: false, source: "vendor" }],
  };
}

test.describe("CHR-52 agent review follows the LINZ title", () => {
  test("unit title on a house: flag shows and body corporate rows are reviewable", async ({ page, context }) => {
    await mockSupabase(context, seed("unit"), { signedIn: true });
    await page.goto(`${APP}/listing/${LISTING}/review`);
    await expect(page.getByText("Body corporate and building")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("$4,200 a year")).toBeVisible();
    await expect(page.getByText(/LINZ shows a unit title, but the listing is set up as a house/)).toBeVisible();
  });

  test("unit title on a house: the vendor is asked the body corporate questions, with no title wording", async ({ page, context }) => {
    await mockSupabase(context, seed("unit"), { signedIn: false });
    await page.goto(`${WEB}/q/token52`);
    // The vendor has answered one question already, so the intro offers to carry on.
    // Keyboard, not a tap: at 375px the Next dev-tools badge sits over this button.
    await page.getByRole("button", { name: /^(Start|Carry on where I left off)$/ }).press("Enter");
    const h1 = page.getByRole("heading", { level: 1 });
    for (let i = 0; i < 12 && (await h1.textContent()) !== "Body corporate and building"; i++) {
      await expect(page.locator("main")).not.toContainText(/LINZ|unit title|stratum/i);
      const current = (await h1.textContent()) ?? "";
      await page.getByRole("button", { name: /^(Save and continue|Continue)$/ }).click();
      await expect(h1).not.toHaveText(current);
    }
    await expect(h1).toHaveText("Body corporate and building");
    await expect(page.getByText("What are the body corporate levies?")).toBeVisible();
    await expect(page.locator("main")).not.toContainText(/LINZ|unit title|stratum/i);
  });

  test("freehold title on a house: no body corporate section to review", async ({ page, context }) => {
    await mockSupabase(context, seed("freehold"), { signedIn: true });
    await page.goto(`${APP}/listing/${LISTING}/review`);
    await expect(page.getByText("Insulation and heating")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Body corporate and building")).toHaveCount(0);
    await expect(page.getByText(/LINZ shows a unit title/)).toHaveCount(0);
  });
});
