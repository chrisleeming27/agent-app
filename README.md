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
vendor links, furniture marketplace) and row-level security. Not yet built:
auth wiring, the Claude draft/merge step, and the actual app screens' logic.

## Structure

- `app/` — React Native (Expo) mobile app. Scaffolded from the
  `blank-typescript` template. Supabase client in `app/lib/supabase.ts`,
  design tokens mirrored in `app/theme/tokens.ts`. Copy `.env.example` to
  `.env` and fill in the Supabase URL/key before running.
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
