import { defineConfig, devices } from "@playwright/test";

// E2E tests run against a local mock of the Supabase API (e2e/mock-supabase.mjs),
// never the real project, so they need no secrets and write nothing real.
const MOCK = "http://localhost:54321";

export default defineConfig({
  testDir: "e2e",
  use: { baseURL: "http://localhost:3100", trace: "on-first-retry", screenshot: "only-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    { command: "node e2e/mock-supabase.mjs", url: `${MOCK}/rest/v1/agents`, reuseExistingServer: true },
    {
      command: "npx next dev -p 3100",
      url: "http://localhost:3100",
      reuseExistingServer: true,
      timeout: 120_000,
      env: { NEXT_PUBLIC_SUPABASE_URL: MOCK, NEXT_PUBLIC_SUPABASE_ANON_KEY: "mock-anon-key" },
    },
  ],
});
