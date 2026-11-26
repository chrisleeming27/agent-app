# SourceTag

Names where a single fact came from. This is the most important component in
House Facts: every value shown to a buyer must carry one, and it must stay
legible — never shrunk, greyed out or hidden behind a tooltip.

## Variants

- **Stated by vendor** — a neutral dot in `ink-muted`. The default for
  anything the vendor typed in themselves.
- **Public record** — a dot in `link` (harbour blue). Used for anything
  merged in from LINZ or, later, Cotality.
- **Confirmed by agent** — a dot in `accent` (brass). This is the one place
  brass appears in the whole system: it marks the agent's sign-off, per
  Principle 5 (one accent, one meaning).

## Usage

- Always sentence case, always in the `caption` type style. Never set in
  capitals — the words themselves carry the meaning, not the styling.
- Sits directly beside the value it describes, same line where space allows,
  directly beneath it on narrow screens. Never only on hover or tap.
- Pill shape (`radius-full`), 1px border in `line`, background `surface` —
  it reads as a quiet label, not a button.
