# Know My Home

A design system for a New Zealand real-estate app. Vendors answer a
questionnaire about a house; Claude drafts a verified fact sheet from their
answers plus public records; the agent reviews and signs off; buyers read it
at the open home from a branded PDF and a QR code.

**Audience.** Three very different readers, in order of how often they'll
open the app: the **agent**, who lives in it daily and wants it to feel like
a tool they're proud to hand a client; the **vendor**, often filling in a
form on their phone just once; and the **buyer**, reading a fact sheet on
their phone for sixty seconds in a stranger's hallway. Design for the
sixty-second reader first — if a fact sheet works for them, it works for
everyone.

## Why this, not the usual real-estate app

Most property apps default to a SaaS dashboard: a navy or blue palette,
rounded photo cards on a grey shadow, Inter everywhere, an ALL-CAPS label
above every section. That look says "software for managing a pipeline," not
"a document you'd hand a stranger at an open home."

Know My Home is built on the opposite instinct: it should read like a
well-made property dossier — closer to a legal abstract of title than a
dashboard. Facts sit in a vertical document, separated by hairline rules
instead of cards and shadows. A serif carries the headlines, the way a
printed brochure or a solicitor's letter would. Colour comes from the
materials a New Zealand property is actually made of and sold in: pounamu
green, not SaaS blue; a brass accent, not the now-common warm cream and
terracotta combination that reads as AI-generated. This is a deliberate
departure, not a decoration — every choice below ties back to one of the
three readers above.

## Principles

1. **Dossier, not dashboard.** Serif section heads, hairline dividers,
   generous margins. No rounded card stacked on a soft grey shadow.
2. **Every fact shows its source.** A quiet source tag — *stated by
   vendor*, *public record*, *confirmed by agent* — sits beside every fact.
   This isn't decoration; it's the thing that makes the product legally and
   practically trustworthy, so it's never hidden, shrunk past legibility,
   or styled as an afterthought.
3. **Grounded in New Zealand, not generic SaaS.** Pounamu green, brass and
   a harbour blue-grey, not the interchangeable blue/purple gradient or the
   cream-and-terracotta pairing that's become its own cliché.
4. **Confidence at a glance.** The numbers a buyer actually scans for —
   year built, floor area, price — are set large, in the display serif,
   with tabular figures, so they read from across a room.
5. **One accent at a time.** Brass means exactly one thing: *verified or
   signed off*. It never doubles as a general highlight colour, so when it
   appears, it means something.

## Colour

Ten tokens, two themes. Full values and usage notes are in `tokens.json`;
the highlights:

- **surface** — a cool limestone grey (`#EDEEE7` light / `#14201B` dark).
  Deliberately not the warm cream that's become the default "premium AI
  design" background.
- **brand** — pounamu green (`#2F4A3C` light / `#6FA084` dark). Primary
  actions, the agent's own branding, links within the product.
- **accent** — brass (`#AD8A4E` light / `#D3AE74` dark). Reserved for one
  job: marking something as verified or signed off. Low contrast on
  surface at small sizes — use it on badges with ink text, or at 24px and
  above.
- **link** — a harbour blue-grey (`#3F5768` / `#8FB2C4`) for secondary
  actions and references out to public records.
- **signal** — a muted clay (`#B5572E` / `#E08A63`), used only for hazard
  or defect flags under Rule 10.7. Never a general warning colour for
  anything else.
- **line** — a hairline divider colour that replaces card borders and
  shadows throughout.
  It's too faint (1.3:1) to be the only edge of a control, so outlined
  controls (secondary buttons, inputs, choice chips) use **ink-muted**
  for their border instead, to meet WCAG 2.1 AA non-text contrast (3:1).

## Type

Two families, each doing a distinct job:

- **Fraunces** (serif) carries every headline — the listing address, section
  titles, and the one or two key numbers on a fact sheet. It has the
  character of a printed document, not a UI default.
- **Public Sans** (sans) carries everything people read quickly: body copy,
  labels, buttons, form fields.

Both are Google Fonts. Load them with:

```html
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,300..700&family=Public+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
```

Line length stays under 80 characters for body text. Section heads are
sentence case — never tracked-out capitals — because a capitalised label is
decoration, and every label here is doing real work (see Writing, below).

## Spacing and radius

A 4px-based spacing scale (`space-1` … `space-9`) keeps fact rows and
sections in a consistent rhythm. Radius is small and purposeful:
`radius-xs`/`radius-sm` on tappable controls and chips (so fingers can tell
what's interactive), `radius-md` on the one full-bleed photo and on sheets,
`radius-full` on pills and the agent's avatar. Nothing else gets rounded —
fact rows and sections are plain rectangles separated by hairlines, not
rounded cards.

Shadow is used exactly once, as `elevation-1`, for sheets and modals. A fact
row never has a shadow.

## Writing in House Facts

- **Source tags speak plainly**: "Stated by vendor," "Public record,"
  "Confirmed by agent" — never an internal code like `VENDOR_SRC`.
- **Every fact sheet field is named the way a buyer would say it** —
  "Roof," not "Roof Cladding Type Code."
- **The agent's buttons say exactly what they do**: "Send to vendor," "Sign
  off," "Share fact sheet" — never "Submit."
- **Errors explain what happened and what to do**, in the product's own
  voice, never apologetic: "This link has expired. Ask the agent to send a
  new one," not "Oops, something went wrong."
- **Empty states invite action**: a vendor with no answers yet sees "Add
  what you know — you can finish this later," not a blank page.

## Naming

The product is called **Know My Home** (previously "House Facts" during
early drafting — the earlier name may still linger in old copy or code
comments; treat "Know My Home" as the name of record going forward).

## Components in this system

- **Cover** — the system's identity card (see its derivation comment in
  `components/Cover/preview.html`).
- **SourceTag** — the small label that names where a fact came from. The
  single most important component in the system: see its own README.
- **Button** — primary (brand fill) and secondary (outline) actions.
- **FactRow** — a label, a value and a source tag, separated by hairlines.
  The basic unit a fact sheet is built from.

## Still to design

This is a first pass built from the product spec, before any Figma frames
exist. Screens still to design: onboarding, the agent's listing list, the
vendor questionnaire, the review/sign-off screen, and the printed PDF
template. Build those from these tokens and components rather than
starting fresh.
