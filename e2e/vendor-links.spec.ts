import { expect, test, type Page } from "@playwright/test";

import { AGENT_ID, mockSupabase, type MockDb } from "./support/mockSupabase";

// CHR-30: agent can cancel a vendor's questionnaire link.
// Supabase is mocked in the browser; RLS and the vendor_open revoked/expired
// check were verified separately against the real schema on Postgres.

const APP = "http://localhost:8081";
const WEB = "http://localhost:3000";
const LISTING = "aaaaaaaa-0000-0000-0000-000000000001";
const INACTIVE = "This link is no longer active.";
const CONFIRM = "Cancel this link? The vendor won't be able to open it. Their answers are kept.";

function seed(): MockDb {
  const inTwoWeeks = new Date(Date.now() + 14 * 864e5).toISOString();
  return {
    agents: [{ id: AGENT_ID, display_name: "Test Agent", license_number: null, agency_name: null, phone: "+64210000001" }],
    listings: [
      {
        id: LISTING, address_line: "12 Test Street", suburb: "Kelburn", city: "Wellington", property_type: "house",
        status: "sent_to_vendor", vendor_name: "Sam Vendor", vendor_phone: "+64211234567", vendor_confirmed_at: null,
        qr_token: "qr1", signed_off_at: null, hazard_note: null, has_pending_review: false, created_at: "2026-11-20T00:00:00Z",
      },
    ],
    vendor_links: [
      { id: "link-1", listing_id: LISTING, token: "oldtoken", expires_at: inTwoWeeks, revoked_at: null, created_at: "2026-11-25T00:00:00Z" },
    ],
    facts: [
      { id: "f1", listing_id: LISTING, field_key: "year_built", value: "1990", not_sure: false, not_sure_confirmed: false },
      { id: "f2", listing_id: LISTING, field_key: "bedrooms", value: "3", not_sure: false, not_sure_confirmed: false },
    ],
  };
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function openListing(page: Page) {
  await page.goto(`${APP}/listing/${LISTING}`);
  await expect(page.getByText("1. Vendor questionnaire")).toBeVisible({ timeout: 30_000 });
}

test.describe("CHR-30 cancel a vendor link", () => {
  test("with a live link, Cancel link shows and asks for confirmation", async ({ page, context }) => {
    await mockSupabase(context, seed(), { signedIn: true });
    await openListing(page);
    await expect(page.getByText(`${WEB}/q/oldtoken`)).toBeVisible();
    await button(page, "Cancel link").click();
    await expect(page.getByText(CONFIRM)).toBeVisible();
    // Keep link backs out without revoking.
    await button(page, "Keep link").click();
    await expect(button(page, "Cancel link")).toBeVisible();
  });

  test("after confirming, the old link shows a plain no-longer-active page", async ({ page, context }) => {
    const sb = await mockSupabase(context, seed(), { signedIn: true });
    await openListing(page);
    await button(page, "Cancel link").click();
    await button(page, "Yes, cancel link").click();
    await expect(page.getByText(/Link cancelled/)).toBeVisible();
    // The row stays for the audit trail, with revoked_at set.
    expect(sb.db.vendor_links).toHaveLength(1);
    expect(sb.db.vendor_links[0].revoked_at).toBeTruthy();

    const vendor = await context.newPage();
    await vendor.goto(`${WEB}/q/oldtoken`);
    await expect(vendor.getByRole("heading", { name: INACTIVE })).toBeVisible();
    await expect(vendor.getByText("Ask your agent for a new one.")).toBeVisible();
    await expect(vendor.getByText("We couldn't open this questionnaire")).toHaveCount(0);
  });

  test("Send to vendor then makes a new link and earlier answers are still there", async ({ page, context }) => {
    const sb = await mockSupabase(context, seed(), { signedIn: true });
    await openListing(page);
    await button(page, "Cancel link").click();
    await button(page, "Yes, cancel link").click();
    await expect(button(page, "Send to vendor")).toBeVisible();
    await button(page, "Send to vendor").click();
    await expect(page.getByText(/\/q\/newtoken/)).toBeVisible();
    await expect(button(page, "Cancel link")).toBeVisible();
    const newToken = String(sb.db.vendor_links.at(-1)!.token);
    expect(newToken).not.toBe("oldtoken");

    const vendor = await context.newPage();
    await vendor.goto(`${WEB}/q/${newToken}`);
    await expect(vendor.getByText("Kia ora Sam", { exact: false })).toBeVisible();
    await expect(vendor.getByText(INACTIVE)).toHaveCount(0);
    // The two saved answers come back on the new link.
    expect(sb.db.facts).toHaveLength(2);
    await vendor.goto(`${WEB}/q/oldtoken`);
    await expect(vendor.getByRole("heading", { name: INACTIVE })).toBeVisible();
  });

  test("without a live link, Cancel link isn't shown", async ({ page, context }) => {
    const db = seed();
    db.vendor_links[0].revoked_at = "2026-11-28T00:00:00Z";
    await mockSupabase(context, db, { signedIn: true });
    await openListing(page);
    await expect(button(page, "Send to vendor")).toBeVisible();
    await expect(button(page, "Cancel link")).toHaveCount(0);
  });

  test("if revoking fails (offline), an error shows and the link stays live", async ({ page, context }) => {
    const sb = await mockSupabase(context, seed(), { signedIn: true });
    await openListing(page);
    sb.failPatch = { table: "vendor_links", mode: "offline" };
    await button(page, "Cancel link").click();
    await button(page, "Yes, cancel link").click();
    await expect(page.getByText(/couldn't cancel the link\. It's still active/)).toBeVisible();
    await expect(page.getByText(`${WEB}/q/oldtoken`)).toBeVisible();
    expect(sb.db.vendor_links[0].revoked_at).toBeNull();

    // Nothing updated (e.g. RLS filtered the row) is also treated as a failure.
    sb.failPatch = { table: "vendor_links", mode: "zero-rows" };
    const patched = page.waitForResponse((r) => r.url().includes("/rest/v1/vendor_links") && r.request().method() === "PATCH");
    await button(page, "Yes, cancel link").click();
    await patched;
    await expect(page.getByText(/couldn't cancel the link/)).toBeVisible();
    await expect(page.getByText(/Link cancelled/)).toHaveCount(0);
    await expect(page.getByText(`${WEB}/q/oldtoken`)).toBeVisible();

    // Back online: retry works.
    sb.failPatch = null;
    await button(page, "Yes, cancel link").click();
    await expect(page.getByText(/Link cancelled/)).toBeVisible();
    await expect(button(page, "Cancel link")).toHaveCount(0);
  });

  test("an expired link shows the same no-longer-active page", async ({ page, context }) => {
    const db = seed();
    db.vendor_links[0].expires_at = "2026-01-01T00:00:00Z";
    await mockSupabase(context, db);
    await page.goto(`${WEB}/q/oldtoken`);
    await expect(page.getByRole("heading", { name: INACTIVE })).toBeVisible();
  });
});
