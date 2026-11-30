# Know My Home

*(formerly "House Facts" during early drafting — renamed, see the spec's open questions history)*

A New Zealand real-estate app: vendors answer a guided questionnaire, Claude
drafts a verified property fact sheet from their answers plus public records
(LINZ, and later Cotality), the agent reviews and signs off, and a branded
PDF + QR code is produced for open homes.

- Product spec: see the linked Claude doc (ask Claude for the link if you
  don't have it handy) — it's the living source of truth for features,
  compliance rules and decisions.
- Design system: https://claude.ai/artifact/AZ2iZRpcaUCfbKkJmPFmPv
- Stack: React Native (Expo) for iOS/Android, Next.js for the vendor and
  visitor web pages, Supabase (Postgres, auth, storage, RLS) for the
  backend, Claude API for the AI drafting step.

## Status

Design system and five key screens are built (review/sign-off, listings,
vendor questionnaire, onboarding, PDF template). The Supabase backend is
live with the core schema (agencies, agents, listings, facts + audit trail,
vendor links, furniture marketplace) and row-level security. The pilot loop is built end to end: agent SMS sign-in, listings, sending the vendor a questionnaire link, the vendor questionnaire (web), review and sign-off with Rule 10.7 prompts and an audit trail, and the public fact sheet with QR code and print-to-PDF. See `docs/PILOT.md` for how to run and deploy it. Not yet built: LINZ lookup, the Claude draft step, uploads.

## Structure

- `app/` — React Native (Expo) mobile app, using Expo Router (routes in
  `app/src/app/`). Agents sign in with their NZ mobile number and a 6-digit
  texted code (Supabase phone auth); the session lives in the device
  keychain (`src/lib/secureStorage.ts`). First sign-in asks for name,
  licence number and agency, saved via the `complete_agent_profile`
  database function. Design tokens in `src/theme/tokens.ts`. Copy
  `.env.example` to `.env` before running. SMS needs a provider (e.g.
  Twilio) set up under Supabase → Authentication → Sign In / Providers →
  Phone.
- `web/` — Next.js (App Router, TypeScript, Tailwind) vendor + visitor
  web pages. Supabase clients in `web/lib/supabase/`. Copy `.env.example`
  to `.env.local` before running.
- `design/` — design tokens, exported assets, Figma references.
- `docs/` — supporting project docs (the main spec lives in a Claude doc).

## Backend

Supabase project `know-my-home`, Sydney region (`ap-southeast-2`). The
schema, functions, RLS policies and storage bucket live in
`supabase/migrations/` as SQL files, one per change, in the order they were
applied to the live project (file names match its migration history).
`supabase/config.toml` is the local-stack config.

### Run the database locally

Needs Docker and the Supabase CLI (`npx supabase`).

```sh
npx supabase start      # first run pulls the images, then applies every migration
npx supabase db reset   # wipe the local database and re-apply all migrations
npx supabase status     # prints the local API URL and anon key
```

Then point the apps at it: in `app/.env` set `EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`
and `EXPO_PUBLIC_SUPABASE_ANON_KEY` to the anon key from `supabase status`, and
the same two values as `NEXT_PUBLIC_…` in `web/.env.local`.

Local sign-in: phone auth is on and no SMS is sent. The test mobile
**021 000 0001** always accepts the code **123456** (`[auth.sms.test_otp]` in
`config.toml`). It is a made-up number and works only on the local stack.

### Adding a database change

1. `npx supabase migration new short_name` creates
   `supabase/migrations/<timestamp>_short_name.sql`. Write the SQL there.
   Never edit a migration that has already been applied to the live project;
   add a new one instead.
2. `npx supabase db reset` locally and check the app still works.
3. Commit the migration with the code that needs it, so the policy or
   function change is reviewed in the pull request.
4. After merge, apply the same file to the live project (Supabase MCP
   `apply_migration` with the same name, or `npx supabase db push`), so the
   live history and this folder stay in step.

Keep secrets and real people's data out of migrations and `config.toml`; use
`env(...)` for anything secret. If you change the live database by hand in the
dashboard, capture it as a migration file straight away.

API keys for Claude, LINZ and Cotality are server-side secrets only. They
run in Next.js server components/route handlers (`web/lib/supabase/server.ts`
is the pattern to follow), never in the Expo app and never in a browser
bundle. See the spec's Security section.
