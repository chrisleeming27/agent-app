# Design

Snapshots of the design work, versioned alongside the code. The live,
interactive, editable versions stay on claude.ai — treat the files here as a
backup/reference copy, not the thing to edit directly (edits here won't sync
back to claude.ai).

## Live links

- **Design System** (tokens, brand book, components, logo): https://claude.ai/artifact/AZ2iZRpcaUCfbKkJmPFmPv
- **Screens** (review/sign-off, listings, questionnaire, onboarding, PDF template): https://claude.ai/artifact/1NMRfGLPFhKUzMxkngKUQ6
- **Product spec** (the living source of truth — ask Claude for the current link if this one has moved)

## What's in here

- `design-system/` — `tokens.json` (colour/type/spacing/radius tokens),
  `README.md` (the brand book: principles, rationale, writing guidelines),
  `components/` (Button, Cover, FactRow, Logo, SourceTag — each a
  `preview.html` plus a `README.md` explaining it).
- `screens/` — one HTML file per screen (`review-signoff`, `listings`,
  `questionnaire`, `onboarding`, `pdf-template`). **These are markup
  snapshots, not standalone pages** — they were authored for claude.ai's
  design-canvas runtime (`<x-dc>` custom elements, a `DCLogic` script, and a
  `support.js` this export doesn't include), so opening one directly in a
  browser won't render it correctly. To see them rendered, use the live
  canvas link above. To build the real screens, read these for the exact
  layout/copy/token values and reimplement them as actual React Native
  components in `app/`.

## Keeping this in sync

This folder is updated by hand (or by asking Claude) whenever the design
system or screens change on claude.ai. If this looks stale, the claude.ai
links above are the current source of truth.
