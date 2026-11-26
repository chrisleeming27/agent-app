# House Facts

A New Zealand real-estate app: vendors answer a guided questionnaire, Claude
drafts a verified property fact sheet from their answers plus public records
(LINZ, and later Cotality), the agent reviews and signs off, and a branded
PDF + QR code is produced for open homes.

- Product spec: see the linked Claude doc (ask Claude for the link if you
  don't have it handy).
- Target stack: React Native (Expo) for iOS/Android, Next.js for the vendor
  and visitor web pages, Supabase for backend/auth/storage, Claude API for
  the AI drafting step.

## Status

Early planning. Design system and key screens are the current focus before
any app code is written.

## Structure (planned)

- `app/` — React Native (Expo) mobile app
- `web/` — Next.js vendor + visitor web pages
- `design/` — design tokens, exported assets, Figma references
- `docs/` — supporting project docs (the main spec lives in a Claude doc)
