import { expect, test, type Page } from "@playwright/test";

import { AGENT_ID, mockSupabase, type MockDb } from "./support/mockSupabase";

// CHR-40: the agent marks a listing as settled; 12 months later the vendor's
// personal data is deleted by run_settlement_retention (tested in SQL:
// supabase/tests/settlement_retention_test.sql). Supabase is mocked in the browser.

const APP = "http://localhost:8081";
const OPEN = "aaaaaaaa-0000-0000-0000-000000000040";
const DELETED = "aaaaaaaa-0000-0000-0000-000000000041";

function seed(): MockDb {
  const base = {
    suburb: "Kelburn", city: "Wellington", property_type: "house", vendor_confirmed_at: "2026-11-21T00:00:00Z",
    signed_off_at: "2026-11-22T00:00:00Z", hazard_note: null, has_pending_review: false, created_at: "2026-11-20T00:00:00Z",
  };
  return {
    agents: [{ id: AGENT_ID, display_name: "Test Agent", license_number: null, agency_name: null, phone: "+64210000001" }],
    listings: [
      { ...base, id: OPEN, address_line: "12 Test Street", status: "published", qr_token: "qr40", vendor_name: "Sam Vendor",
        vendor_phone: "+64211234567", settled_on: null, personal_data_deleted_at: null },
      { ...base, id: DELETED, address_line: "9 Holloway Road", status: "published", qr_token: "qr41", vendor_name: null,
        vendor_phone: null, settled_on: "2025-10-14", personal_data_deleted_at: "2026-10-14T14:17:00Z" },
    ],
    vendor_links: [],
    facts: [],
  };
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const dateInput = (page: Page) => page.getByLabel("Settlement date", { exact: true });

async function open(page: Page, id: string) {
  await page.goto(`${APP}/listing/${id}`);
  await expect(page.getByRole("heading", { name: "Settlement" })).toBeVisible({ timeout: 30_000 });
}

test.describe("CHR-40 settlement and retention", () => {
  test("the listing screen has Mark as settled with a date picker", async ({ page, context }) => {
    const sb = await mockSupabase(context, seed(), { signedIn: true });
    await open(page, OPEN);
    await button(page, "Mark as settled").click();
    await expect(dateInput(page)).toHaveAttribute("type", "date");
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Pacific/Auckland" });
    await expect(dateInput(page)).toHaveValue(today);
    await expect(dateInput(page)).toHaveAttribute("max", today);

    await dateInput(page).fill("2026-11-20");
    await button(page, "Save settlement date").click();
    await expect(page.getByText("Marked as settled on 20 November 2026.")).toBeVisible();
    await expect(page.getByText(/deleted on 20 November 2027/)).toBeVisible();
    expect(sb.db.listings[0].settled_on).toBe("2026-11-20");
    // Marking as settled doesn't delete anything yet.
    await expect(page.getByText(/Sam Vendor/)).toBeVisible();
    await expect(page.getByText(/Personal data deleted/)).toHaveCount(0);
  });

  test("a future or empty settlement date is refused", async ({ page, context }) => {
    const sb = await mockSupabase(context, seed(), { signedIn: true });
    await open(page, OPEN);
    await button(page, "Mark as settled").click();
    await dateInput(page).fill("");
    await button(page, "Save settlement date").click();
    await expect(page.getByText("Choose the settlement date.")).toBeVisible();
    await dateInput(page).fill("2099-01-01");
    await button(page, "Save settlement date").click();
    await expect(page.getByText("The settlement date can't be in the future.")).toBeVisible();
    expect(sb.db.listings[0].settled_on).toBeNull();
  });

  test("the agent can correct or remove the date before deletion", async ({ page, context }) => {
    const db = seed();
    db.listings[0].settled_on = "2026-11-01";
    await mockSupabase(context, db, { signedIn: true });
    await open(page, OPEN);
    await expect(page.getByText(/Settled on 1 November 2026/)).toBeVisible();
    await button(page, "Change settlement date").click();
    await expect(dateInput(page)).toHaveValue("2026-11-01");
    await page.getByRole("link", { name: /Remove the date/ }).click();
    await expect(page.getByText("Settlement date removed.")).toBeVisible();
    await expect(button(page, "Mark as settled")).toBeVisible();
    expect(db.listings[0].settled_on).toBeNull();
  });

  test("a listing past retention shows Personal data deleted on <date> and can't be changed", async ({ page, context }) => {
    await mockSupabase(context, seed(), { signedIn: true });
    await open(page, DELETED);
    // 14:17 UTC on 14 Oct is 15 Oct in New Zealand.
    await expect(page.getByText("Personal data deleted on 15 October 2026", { exact: true })).toBeVisible();
    await expect(page.getByText(/Settled on 14 October 2025/)).toBeVisible();
    await expect(button(page, "Mark as settled")).toHaveCount(0);
    await expect(button(page, "Change settlement date")).toHaveCount(0);
    await expect(button(page, "Send to vendor")).toHaveCount(0);
    // The signed-off fact sheet is kept.
    await expect(button(page, "Open fact sheet")).toBeVisible();
  });
});
