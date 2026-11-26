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

Supabase project `know-my-home`, Sydney region (`ap-southeast-2`). Schema
and RLS policies are applied as migrations via the Supabase MCP connector,
not checked into this repo yet as SQL files — that's a good next step
once the schema settles down.

API keys for Claude, LINZ and Cotality are server-side secrets only. They
run in Next.js server components/route handlers (`web/lib/supabase/server.ts`
is the pattern to follow), never in the Expo app and never in a browser
bundle. See the spec's Security section.
