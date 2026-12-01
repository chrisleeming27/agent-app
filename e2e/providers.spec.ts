import { expect, test, type Page } from "@playwright/test";

import { AGENT_ID, mockSupabase, type MockDb } from "./support/mockSupabase";

// CHR-54: the agent's recommended building inspectors and property lawyers,
// entered once in the agent app, and the per-listing switch on the review
// screen. Supabase is mocked in the browser; RLS and the public function were
// checked separately on PostgreSQL (supabase/tests/buyer_providers_test.sql).
// The fact sheet side is covered in web/e2e/providers.spec.ts.

const APP = "http://localhost:8081";
const LISTING = "aaaaaaaa-0000-0000-0000-000000000054";

function seed(): MockDb {
  return {
    agents: [{ id: AGENT_ID, display_name: "Test Agent", license_number: null, agency_name: "Example Realty", phone: "+64210000001" }],
    listings: [
      {
        id: LISTING, address_line: "54 Test Street", suburb: "Kelburn", city: "Wellington", property_type: "house",
        status: "ready_to_review", vendor_name: "Sam Vendor", vendor_phone: "+64211234567", vendor_confirmed_at: "2026-11-30T00:00:00Z",
        qr_token: "qr54", signed_off_at: null, hazard_note: null, has_pending_review: false, created_at: "2026-11-20T00:00:00Z",
        show_buyer_providers: true,
      },
    ],
    agent_providers: [
      {
        id: "prov-1", agent_id: AGENT_ID, kind: "inspector", name: "Harbour Building Inspections", details: "NZIBI member",
        phone: "04 555 0101", website: "https://example.com/harbour", referral_benefit: false, benefit_details: null,
        created_at: "2026-11-30T00:00:01Z",
      },
    ],
    facts: [],
    fact_amendments: [],
  };
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function openProviders(page: Page) {
  await page.goto(`${APP}/providers`);
  await expect(page.getByText("Your recommended providers")).toBeVisible({ timeout: 30_000 });
}

test.describe("CHR-54 recommended providers (agent app)", () => {
  test("agent adds a lawyer with a referral benefit, after validation", async ({ page, context }) => {
    const sb = await mockSupabase(context, seed(), { signedIn: true });
    await openProviders(page);
    await expect(page.getByText("Harbour Building Inspections")).toBeVisible();
    await expect(page.getByText("None yet. Buyers see the general advice only.")).toBeVisible();

    await button(page, "Add lawyer").click();
    await button(page, "Add provider").click();
    await expect(page.getByText("Add the person's or firm's name.")).toBeVisible();
    await expect(page.getByText("Add a phone number or a website, so buyers can get in touch.")).toBeVisible();

    await page.getByLabel("Name").fill("Smith & Co Lawyers");
    await page.getByLabel("Website").fill("smithlaw.example.com");
    await page.getByRole("radio", { name: "Yes" }).click();
    await button(page, "Add provider").click();
    await expect(page.getByText("Say what the benefit is. Buyers see this next to the provider.")).toBeVisible();

    await page.getByLabel("What do you get?").fill("$50 referral fee");
    await expect(
      page.getByText("Referral benefit: Test Agent or Example Realty receives a benefit if you use this provider ($50 referral fee).")
    ).toBeVisible();
    await button(page, "Add provider").click();
    await expect(page.getByText("Added. It shows on your fact sheets.")).toBeVisible();
    await expect(page.getByText("Referral benefit disclosed: $50 referral fee")).toBeVisible();

    const added = sb.db.agent_providers.find((p) => p.name === "Smith & Co Lawyers");
    expect(added).toMatchObject({ kind: "lawyer", website: "https://smithlaw.example.com", phone: null, referral_benefit: true, benefit_details: "$50 referral fee" });
  });

  test("agent edits and removes a provider", async ({ page, context }) => {
    const sb = await mockSupabase(context, seed(), { signedIn: true });
    await openProviders(page);
    await page.getByText("Harbour Building Inspections").click();
    await page.getByLabel("Phone").fill("04 555 0199");
    await button(page, "Save changes").click();
    await expect(page.getByText("Saved. Your fact sheets show the change.")).toBeVisible();
    expect(sb.db.agent_providers[0].phone).toBe("04 555 0199");

    await page.getByText("Harbour Building Inspections").click();
    await page.getByText("Remove this provider").click();
    await button(page, "Yes, remove").click();
    await expect(page.getByText("Removed from your fact sheets.")).toBeVisible();
    expect(sb.db.agent_providers).toHaveLength(0);
  });

  test("review screen switch turns the section off and on for the listing", async ({ page, context }) => {
    const sb = await mockSupabase(context, seed(), { signedIn: true });
    await page.goto(`${APP}/listing/${LISTING}/review`);
    const sw = page.getByRole("switch", { name: "Show Next steps for buyers on the fact sheet" });
    await expect(sw).toBeChecked({ timeout: 30_000 });
    await expect(page.getByText(/your 1 inspector and 0 lawyers/)).toBeVisible();

    await sw.click();
    await expect(sw).not.toBeChecked();
    await expect(page.getByText(/^Off\. Buyers won't see the section/)).toBeVisible();
    expect(sb.db.listings[0].show_buyer_providers).toBe(false);

    await sw.click();
    await expect(sw).toBeChecked();
    expect(sb.db.listings[0].show_buyer_providers).toBe(true);
  });
});
