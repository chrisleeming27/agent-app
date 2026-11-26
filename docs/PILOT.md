# Running the pilot

The first pilot is web-first: the agent app runs in a browser (the same Expo
code becomes the iOS/Android app later), and the vendor questionnaire and
fact sheet are pages on the Next.js site.

## The loop

1. **Agent** signs in with their mobile and a texted code, adds a listing,
   and taps **Send to vendor**. On a phone this opens Messages with the link
   ready to send; in a browser it opens the share sheet or copies the message.
2. **Vendor** opens `/q/<token>` on their phone, answers section by section
   (progress saves as they go), ticks "true to the best of my knowledge" and
   taps **Send to my agent**. Links expire after 14 days; sending again makes
   a fresh link that keeps their answers.
3. **Agent** opens **Review answers**: confirms or edits each answer (edits
   need a reason and keep the vendor's original in the audit trail), deals with
   any Rule 10.7 prompt by writing a disclosure, and taps **Sign off & publish**.
4. **Buyers** scan the QR code on the printed fact sheet, which opens
   `/f/<qr token>`. **Download PDF** on that page prints the A4 handout.

## Run it locally

```sh
# web: vendor questionnaire + fact sheet, http://localhost:3000
cd web && cp .env.example .env.local && npm install && npm run dev

# agent app in a browser, http://localhost:8081
cd app && cp .env.example .env && npm install && npm run web
```

`shared/questions.ts` is the one question list. After changing it, run
`npm run sync-shared` at the repo root to copy it into both apps.

## Before Mum can use it

- **SMS provider** (Twilio) connected in Supabase → Authentication → Sign In /
  Providers → Phone, or nobody can sign in.
- **Hosting**: deploy `web/` to Vercel (root directory `web`), and the agent
  app's web build (`cd app && npx expo export --platform web`, output in
  `app/dist`) as a second Vercel project. Set the same environment variables
  as the `.env.example` files, with `EXPO_PUBLIC_WEB_URL` pointing at the
  deployed `web/` address.
- Supabase → Authentication → URL configuration: add both deployed addresses.

## Prototype shortcuts (fix after the pilot)

- Address is typed in; no LINZ lookup or title reference yet.
- No Claude drafting step yet: the agent reviews the vendor's answers directly.
- No photo or document uploads yet.
- Once signed off, the vendor's link is read-only. The spec's flow (vendor can
  edit after sign-off, the approved version stays live until the agent reviews
  the change) comes next.
- The PDF is the browser's print of the fact sheet page, not a server render.
