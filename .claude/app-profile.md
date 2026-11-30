# App profile: Know My Home

Read by the `ship-ticket` and `work-queue` skills. Keep it short and current.

## Product
NZ real estate fact-sheet app. Vendors answer a questionnaire (web), the agent
reviews and signs off (Expo app), buyers read the public fact sheet (web) via
a QR code. Design rules: `know-my-home-design` skill ("dossier, not
dashboard"; brass = verified only, clay = Rule 10.7 hazards only).

## Tracker
- Linear team: `CHR` (Chris.mairsagent-app).
- Statuses: Backlog, Todo, In Progress, **In Review** (move here when a PR is
  open), Done (Chris only), Canceled, Duplicate.
- Labels: `claude-ready` (overnight queue), `needs-decision`, `claude-blocked`.
- Overnight limits: max 5 tickets per run, ~90 minutes per ticket.

## Repo layout
- `web/`: Next.js (vendor questionnaire `/q/<token>`, fact sheet `/f/<qr token>`).
  This Next.js version has breaking changes; read `web/AGENTS.md` first.
- `app/`: Expo agent app (Expo Router, routes in `app/src/app/`).
- `shared/`: shared question list and LINZ helpers. After editing, run
  `npm run sync-shared` at the repo root.
- `supabase/`: edge functions and migrations.

## Run
```sh
# 1. Mock Supabase API on :54321 (fake listing, vendor link and fact sheet)
node web/e2e/mock-supabase.mjs &

# 2. Web on :3000 against the mock
cd web && npm ci
printf 'NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321\nNEXT_PUBLIC_SUPABASE_ANON_KEY=mock-anon-key\n' > .env.local
npx next dev -p 3000

# 3. Agent app (Expo web) on :8081 against the mock
cd app && npm ci
printf 'EXPO_PUBLIC_SUPABASE_URL=http://localhost:54321\nEXPO_PUBLIC_SUPABASE_ANON_KEY=mock-anon-key\nEXPO_PUBLIC_WEB_URL=http://localhost:3000\n' > .env
npx expo start --web --port 8081   # not CI=1: that turns off reload
```
Mock test data: `/q/vendor-test`, `/f/qr-test`, `/f/hazard` (with disclosure
note), `/f/missing` (not found). Agent screens need a session. Before loading,
put a fake one in `localStorage['sb-localhost-auth-token']`: a JSON session
whose `access_token` is an unsigned JWT with
`sub: 22222222-2222-2222-2222-222222222222` and a future `exp`. Listing id
`11111111-1111-1111-1111-111111111111`. Extend the mock when a ticket needs
new RPCs or tables.

## Checks
- Web: `cd web && npx tsc --noEmit && npx eslint app components e2e`
  (`Documents.tsx` has a known `react-hooks/set-state-in-effect` lint error from
  PR #1. Don't count it as yours.)
- App: `cd app && npx tsc --noEmit`
- E2E: `cd web && npm run test:e2e` (Playwright, starts the mock and Next
  itself). Use the preinstalled Playwright 1.63 browsers; don't run
  `playwright install`.

## Database
- **Never change or write to the production project** (`plrsfoqlviibjzzvhhsm`).
  Don't put its keys in `.env` for testing. Use the mock above for UI testing.
- Tickets that need schema changes, RLS or RPCs: Chris has approved creating
  **one Supabase dev branch per overnight run** (paid, billed hourly) with the
  Supabase MCP `create_branch` on project `know-my-home`. Apply migrations
  there, test against it, and save each migration as a file in
  `supabase/migrations/`. Delete that branch (only the one this run created)
  at the end of the run so it stops billing. Record the branch name and
  cost in the summary.
- No Docker daemon in the cloud sandbox, so no local Supabase stack.

## Not available overnight
- SMS sign-in (no test phone). Use the fake session above.
- Paid third-party APIs (Google Places etc.): flag as `needs-decision`.
- LINZ live data is only reachable from a Vercel sandbox (see ticket notes).
