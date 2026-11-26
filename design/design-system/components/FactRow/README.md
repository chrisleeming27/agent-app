# FactRow

The basic unit a fact sheet is built from: a label, a value and the
SourceTag that says where the value came from. Rows stack directly, each
separated by a single hairline — never a card, never a shadow.

## Anatomy

- Label — `body-sm`, `ink-muted`. The plain-English field name ("Roof," not
  "Roof Cladding Type Code").
- Value — `body-strong`, `ink`. If the value is the one headline figure for
  the whole screen (year built, floor area), promote it to `display-2`
  instead and drop it out of the row list.
- SourceTag — right-aligned on wide screens, directly under the value on a
  phone.

## Usage

- `space-4` between label and value, `space-5` between rows.
- A "not sure" vendor answer renders as "Not confirmed" in `ink-muted`
  italic, with no SourceTag — never a guess standing in for an answer.
- Don't add a leading icon or number to a row unless the fact sheet really
  is a numbered sequence (it isn't) — a list of facts is not a process.
