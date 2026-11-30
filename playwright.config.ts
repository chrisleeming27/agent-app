import { defineConfig, devices } from "@playwright/test";

// End-to-end tests for the agent app (Expo web) and the vendor/buyer site (Next.js).
// Supabase is mocked in the browser (e2e/support/mockSupabase.ts), so the tests
// need no database, accounts or secrets. Both apps are pointed at a fake
// Supabase URL that only the mock answers.
//
// Run: npm install && (cd app && npm ci) && (cd web && npm ci) && npm run test:e2e

export const MOCK_SUPABASE_URL = "http://127.0.0.1:54321";
// The Supabase CLI's well-known public local demo anon key (not a secret).
const MOCK_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";

export const AGENT_APP_URL = "http://localhost:8081";
export const WEB_URL = "http://localhost:3000";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: process.env.CI ? "dot" : "list",
  use: {
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Desktop Chrome"], viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
  ],
  webServer: [
    {
      command: "npx expo start --web --port 8081",
      cwd: "app",
      url: AGENT_APP_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
      env: {
        CI: "1",
        EXPO_PUBLIC_SUPABASE_URL: MOCK_SUPABASE_URL,
        EXPO_PUBLIC_SUPABASE_ANON_KEY: MOCK_ANON_KEY,
        EXPO_PUBLIC_WEB_URL: WEB_URL,
      },
    },
    {
      command: "npx next dev -p 3000",
      cwd: "web",
      url: `${WEB_URL}/q/healthcheck`,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
      env: {
        NEXT_PUBLIC_SUPABASE_URL: MOCK_SUPABASE_URL,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: MOCK_ANON_KEY,
      },
    },
  ],
});
