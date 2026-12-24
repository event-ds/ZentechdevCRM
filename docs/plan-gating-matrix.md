# Plan gating matrix

Which features each plan tier includes. This is the human-readable
companion to the code:

- `src/lib/plan-gate.ts` — enforcement source of truth.
  `FEATURE_MIN_PLAN` maps each gated feature to its minimum tier;
  `canAccess` / `assertPlan` check an account against it.
- `src/lib/plan-matrix.ts` — the renderable matrix (`PLAN_MATRIX`):
  one row per feature with `feature`, `label`, `category`, `minPlan`
  and `plan1` / `plan2` / `plan3` booleans. Rows for features in
  `FEATURE_MIN_PLAN` derive `minPlan` from it, so the matrix cannot
  drift from the gate. `src/lib/plan-matrix.test.ts` locks the exact
  tier of every row and checks this document mentions every feature.

## Tier rules

- **Default is Plan 1.** New accounts start on Plan 1
  (`accounts.plan_tier` defaults to 1; `DEFAULT_PLAN_TIER` in
  `plan-matrix.ts`). Missing/invalid tier values also fail closed to
  Plan 1, so a bad value locks features instead of unlocking them.
- **ZenDev sets the tier, only ZenDev.** Only ZenTechDev changes an
  account's tier, through the ZenDev tooling
  (`/api/zendev/plan`, service role). Clients cannot change
  `accounts.plan_tier` themselves — column privileges and the guard
  trigger in `supabase/migrations/080_plan_tiers.sql` block it, and
  Plan 3 tables are additionally enforced by RLS.
- **Upgrade prompt, no pricing.** When a feature is locked, the
  product names the required plan and points the client to
  ZenTechDev ("Talk to ZenTechDev to upgrade"). No pricing, amounts
  or currency figures appear in the matrix, the upgrade prompt, or
  anywhere client-facing — tiers are named, never priced, in product
  UI. Pricing is a private sales conversation, not product copy.
- Tiers are cumulative: Plan 2 includes everything in Plan 1, and
  Plan 3 includes everything in Plan 2.

## The tiers at a glance

| Tier   | Position            | What it is                                                                                                                                                                                                                                       |
| ------ | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Plan 1 | Basic capture       | Website + WhatsApp/Instagram inbox, comment-to-DM, instant reply, contacts, notifications. No booking, no follow-up sequences beyond the welcome reply, no ads, no studio.                                                                       |
| Plan 2 | Booking & follow-up | Plan 1 + AI qualification questions, Google Calendar booking with reminders, follow-up lite, pipelines/deals, basic broadcasts.                                                                                                                  |
| Plan 3 | Full studio suite   | Plan 2 + Meta Ads ROI, quotations/accept, payments/ledger, date holds, full follow-up autopilot, lead scoring/hot alerts, missed-call recovery, reviews/referrals, event operations, reactivation segments, client portal, multi-language/voice. |

## Matrix

✓ = included, — = not included. "Min plan" is the lowest tier that
unlocks the feature; the ✓ columns are exactly `tier >= minPlan`.

### Lead capture (Plan 1)

| Feature (`feature`)                        | Min plan | Plan 1 | Plan 2 | Plan 3 | Scope                                                                   |
| ------------------------------------------ | -------- | ------ | ------ | ------ | ----------------------------------------------------------------------- |
| Website (`website`)                        | 1        | ✓      | ✓      | ✓      | Mobile-first website that captures leads into the CRM.                  |
| WhatsApp inbox & automation (`whatsapp`)   | 1        | ✓      | ✓      | ✓      | WhatsApp conversations in one inbox, with automation.                   |
| Instagram inbox & automation (`instagram`) | 1        | ✓      | ✓      | ✓      | Instagram DMs in one inbox, with automation.                            |
| Comment-to-DM (`commentToDm`)              | 1        | ✓      | ✓      | ✓      | A comment on a post or reel automatically opens a DM.                   |
| Instant reply (`instantReply`)             | 1        | ✓      | ✓      | ✓      | Immediate welcome reply to a new lead — the only follow-up Plan 1 gets. |
| Contacts (`contacts`)                      | 1        | ✓      | ✓      | ✓      | Lead/contact records from website, WhatsApp and Instagram.              |
| Notifications (`notifications`)            | 1        | ✓      | ✓      | ✓      | Basic new-lead and new-message notifications.                           |

### Booking & follow-up (Plan 2)

| Feature (`feature`)                              | Min plan | Plan 1 | Plan 2 | Plan 3 | Scope                                                                             |
| ------------------------------------------------ | -------- | ------ | ------ | ------ | --------------------------------------------------------------------------------- |
| AI qualification questions (`qualification`)     | 2        | —      | ✓      | ✓      | AI asks qualifying questions (event date, budget, location, name) before booking. |
| Booking (`booking`)                              | 2        | —      | ✓      | ✓      | Call/meeting booking flow for qualified leads.                                    |
| Google Calendar booking & reminders (`calendar`) | 2        | —      | ✓      | ✓      | Bookings land on Google Calendar, with reminders.                                 |
| Follow-up lite (`followupLite`)                  | 2        | —      | ✓      | ✓      | Short sequence only: welcome, reminder and no-show.                               |
| Pipelines & deals (`pipelines`)                  | 2        | —      | ✓      | ✓      | Pipeline stages and deal tracking for booked leads.                               |
| Broadcasts, basic (`broadcasts`)                 | 2        | —      | ✓      | ✓      | Basic broadcast messages to contact lists.                                        |

### Studio OS (Plan 3)

| Feature (`feature`)                             | Min plan | Plan 1 | Plan 2 | Plan 3 | Scope                                                          |
| ----------------------------------------------- | -------- | ------ | ------ | ------ | -------------------------------------------------------------- |
| Studio OS (`studio`)                            | 3        | —      | —      | ✓      | The full studio suite below.                                   |
| Meta Ads (`ads`)                                | 3        | —      | —      | ✓      | Meta Ads connection and lead tracking.                         |
| Meta Ads ROI reports (`roi`)                    | 3        | —      | —      | ✓      | Ad spend versus leads/bookings ROI reporting.                  |
| Quotations & accept (`quotation`)               | 3        | —      | —      | ✓      | Customised quotation the client can accept.                    |
| Payments & ledger (`payments`)                  | 3        | —      | —      | ✓      | Payment tracking and ledger for accepted quotations.           |
| Date holds (`dateHold`)                         | 3        | —      | —      | ✓      | Hold an event date for a lead before it is booked out.         |
| Follow-up autopilot, full (`followupAutopilot`) | 3        | —      | —      | ✓      | Full automated follow-up sequences, beyond follow-up lite.     |
| Lead scoring & hot-lead alerts (`leadScore`)    | 3        | —      | —      | ✓      | Lead score with hot-lead alerts when a lead heats up.          |
| Missed-call recovery (`missedCall`)             | 3        | —      | —      | ✓      | Automatic follow-up when a call is missed.                     |
| Reviews & referrals (`review`)                  | 3        | —      | —      | ✓      | Review requests and referral prompts after an event.           |
| Event operations (`eventOps`)                   | 3        | —      | —      | ✓      | Day-of-event operations tracking.                              |
| Reactivation segments (`reactivation`)          | 3        | —      | —      | ✓      | Segment old leads and reactivate them with targeted campaigns. |
| Client portal (`portal`)                        | 3        | —      | —      | ✓      | Portal where the end client sees their booking and documents.  |
| Multi-language & voice (`multiLanguage`)        | 3        | —      | —      | ✓      | Multi-language replies and voice handling.                     |

## Boundaries worth not blurring

- **Welcome vs follow-up.** Plan 1's `instantReply` is a single
  immediate welcome reply. Any sequence after that is follow-up:
  `followupLite` (Plan 2) is only welcome / reminder / no-show;
  anything longer or fully automated is `followupAutopilot`
  (Plan 3). Do not ship Plan 2-style sequences on Plan 1 by calling
  them "instant replies".
- **Instant reply vs qualification.** Plan 1 replies instantly;
  asking qualifying questions (`qualification`) and booking
  (`booking`, `calendar`) start at Plan 2.
- **Notifications vs hot-lead alerts.** Basic new-lead/new-message
  `notifications` are Plan 1. Scoring a lead and alerting on hot
  leads (`leadScore`) is Plan 3.
- **Broadcasts vs reactivation.** Basic `broadcasts` to contact
  lists are Plan 2. Segmenting old leads for `reactivation`
  campaigns is Plan 3.
- **Ads and studio are Plan 3 only** (`ads`, `roi`, `studio`) —
  Plan 1 and Plan 2 accounts see the upgrade prompt, not the tools.

## Rendering the matrix (ZenDev page)

`PLAN_MATRIX` is display-ready; the ZenDev page renders it grouped
by `category`, with `PLAN_TIER_SUMMARIES` as column headers:

```tsx
import {
  PLAN_MATRIX,
  PLAN_MATRIX_CATEGORY_LABELS,
  PLAN_TIER_SUMMARIES,
} from '@/lib/plan-matrix';

// Header: PLAN_TIER_SUMMARIES -> tier, label, tagline, description
// Body:   PLAN_MATRIX rows in order; start a section header
//         (PLAN_MATRIX_CATEGORY_LABELS[row.category]) whenever
//         row.category changes; render row.plan1 / row.plan2 /
//         row.plan3 as included / not-included cells.
```

Helpers in the same module: `planMatrixRow(feature)`,
`isFeatureIncluded(feature, tier)`, `featuresForPlan(tier)`,
`featuresUnlockedAt(tier)` (what upgrading to that tier adds), and
`upgradePromptFor(feature, tier)` (null when already included;
otherwise the no-pricing upgrade copy).

## Enforcement notes

- Features present in `FEATURE_MIN_PLAN` (`website`, `whatsapp`,
  `instagram`, `booking`, `calendar`, `studio`, `quotation`,
  `payments`, `dateHold`, `followupAutopilot`, `leadScore`,
  `missedCall`, `review`, `eventOps`, `roi`, `reactivation`,
  `portal`, `multiLanguage`, `ads`) are enforced with `canAccess` /
  `assertPlan` from `plan-gate.ts`, plus RLS for Plan 3 tables.
- Matrix-only features (`commentToDm`, `instantReply`, `contacts`,
  `notifications`, `qualification`, `followupLite`, `pipelines`,
  `broadcasts`) are declared in `plan-matrix.ts` with their tier —
  notably `followupLite` = Plan 2 — but are not keys of
  `FEATURE_MIN_PLAN` yet. Use `isFeatureIncluded` for display
  gating; before enforcing one server-side, promote it into
  `FEATURE_MIN_PLAN` at the same tier (and add its label to
  `FEATURE_LABELS`), then point its matrix row at
  `FEATURE_MIN_PLAN.<feature>` like the other gate rows.

## Changing the matrix

1. If the feature is in `FEATURE_MIN_PLAN`, change the tier there
   first — the matrix row follows automatically.
2. Update the row in `src/lib/plan-matrix.ts` (label, category,
   description, or the literal tier for a matrix-only feature).
3. Update the table above and `EXPECTED_MIN_PLAN` in
   `src/lib/plan-matrix.test.ts`, then run the tests:
   `npx vitest run src/lib/plan-matrix.test.ts src/lib/plan-gate.test.ts`.
4. Never add pricing to the matrix, docs or upgrade copy.
