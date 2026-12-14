# Accounts and activity

Reference: [accounts/activity board](09-accounts-activity.png), generated with the
built-in image tool. Preserve existing Afterhours tokens and component grammar.
The board is illustrative: do not implement its slogans, invented navigation,
provider descriptions, local dates, giant drawer tab or implied account balance.
Posted state and matching state are separate; an unmatched transfer may already
be posted. Real data must distinguish those states.

Compose an account list, an activity list, and explicit add forms from the shared
FieldGroup, MoneyField, ReviewRow, Status and DecisionActions primitives. Use
actual account names/currencies and source dates. Account setup stores no bank
password. Exact entered amounts and classification remain visible for review.
No total balance is shown until opening observations and reconciliation support
a defensible account balance. Imports and pending observations do not fabricate
paychecks. Error responses retain local edits; repeat submissions reuse their
request identity. Read-only members can inspect but never mutate.

Mobile stacks the same components; forms have reachable labels and actions.

## Imported transaction review contract

Use the activity rows in the desktop reference as the composition: description
and source date first, exact signed amount aligned opposite, posting state and
explicit classification alongside. Reuse ReviewRow, Timestamp, SelectField and
DecisionActions. On narrow containers these same slots stack; amounts and controls
must remain readable without horizontal scrolling. Keep the paired system themes
and existing rim/focus styles. No inferred category selection, aggregate balance,
raw provider IDs, or routine subtitle. Batch confirmation is a real authorized
import action. Source changes require refresh; failures preserve decisions for a
retry. Verify the connected state after saved mapping at phone/tablet/desktop
widths, including keyboard selection and reduced motion.
Patch remains the existing small floating drawer, voice enabled by default with a saved device mute preference. No new enclosing
assistant panel. Follow system appearance; do not add a theme toggle.

## Generation prompt

Create a polished product UI reference board for Yacht Club, a personal finance app for ordinary people taking control of money, NOT luxury, no anchors, no boats. Modern editorial near-future design with subtle cyberpunk edge. Show desktop dark accounts/activity workspace left and mobile light manual-entry screen right. Carbon #111014 graphite surfaces bone text violet #B49AFF orange #FF784F acid yellow action, light bone #F4F1E9 ink #17151B violet #6435D7. Locked typographic intent Space Grotesk headings, Inter UI, Anton money, sparse IBM Plex Mono metadata. Purposeful crisp rules and subtle rim lighting, no neon overload. Desktop title 'Accounts & activity', compact account rows Everyday checking and Savings with USD badges, source timestamp and manual provenance. Activity rows opening balance, paycheck, purchase, transfer awaiting match, with clear posted vs pending pills and signed amounts. No invented overall available balance: say recorded activity, not live balance. Top actions 'Add account' and 'Add entry'. Mobile shows composed form with Account, Classification (Purchase), Amount (42.50 USD), Recorded at, Status (Posted), Save entry button. No charts without purpose, no tech reports, no source code, no provider logos, no third party logins, no banking passwords. Small monochrome robo-cat head drawer tab at right edge, not giant chatbot panel. Recursive grid/stack layouts, well-spaced controls, clean touch targets. All numbers and names synthetic illustrative. Render high fidelity UI mockups, not device photography.

## Connected layout pass — September 30

Board09 establishes the reading order: account summaries, then activity, then
connection management. These sections now use natural DOM order, not CSS ordering.
AccountSummary uses a kind marker, complete name, currency, and explicitly labeled
last-entry date. It does not present a transaction amount as an account balance.
Below 36rem container width, the date moves below the name. The activity region
has bounded height and keyboard scrolling; all entries remain available. This is
not virtualization—large-ledger rendering remains an outstanding performance task.
Opening an editor focuses its own region and scrolls it into view, honoring reduced
motion. Phone/tablet/desktop checks covered keyboard scrolling, editor opening and
closing, and horizontal fit at 390/820/1180px. Phone visual review caught and fixed
name truncation; the populated fixture still has many test accounts, so this is not
full visual acceptance of a representative household composition.
