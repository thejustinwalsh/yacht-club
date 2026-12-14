# Setup with Patch

Status: implementation contract, not a shipped flow. Visual reference:
[setup and paycheck review](08-onboarding-paycheck.png). Generated dates, font
shapes, chart widths and wording are illustrative; tested components implement
the rules here. In particular, a fortnight beginning on a payday ends the day
before the next payday, savings reservations are not bank transfers, and Patch
must never cover controls as the reference's oversized tablet cat does.

## Entry and trust

An operator configures the Access issuer/audience and initial owner subject
outside the repository. First visitor never becomes owner automatically. Access
login authenticates identity; application membership authorizes the household.
An unassigned signed-in identity gets a calm access-request explanation, not a
household picker that leaks names. Invitations bind to a verified subject via a
single-use, expiring acceptance flow; owners approve membership and role.

New owner enters `/setup`; an existing household member enters Overview or the
last authorized route. Setup is resumable and server persisted. A read-only
member can see permitted progress but cannot edit the owner's setup. Every save
has a revision check and audit actor; conflicting tabs offer reload/review.

## Progressive setup

The first session earns one useful answer: a trustworthy spending plan through
the next payday. Completing every investment field is not required to start.

| Step | Product composition | Inputs and truthful result | Patch's role |
| --- | --- | --- | --- |
| 1. Household | SetupShell + ProgressRail + FieldGroup | Display name, base currency, timezone. Currency changes after records exist require an explicit migration, not relabeling numbers. | One floating welcome, “We can start small.” Optional explain / dismiss. |
| 2. Pay | IncomeSourceEditor + PaySchedulePreview | Take-home amount, frequency, next expected date, source; monthly, twice-monthly, fortnightly, weekly and irregular schedules. Optional gross salary and payroll deductions are a separate detail group. | Explain take-home versus gross; point at the schedule on request. |
| 3. Money today | AccountEditor + OpeningBalanceForm + SourceStamp | Manual opening balances with as-of date, or CSV staging and reconciliation. Opening balance is not new income. No provider password fields. | Explain balance date and why pending transactions matter. |
| 4. Commitments | ObligationEditor + DueDateTimeline + ReserveSummary | Bills, debt minimums, pending commitments, essential spending and reserve floor. Known / estimated / not entered are distinct. Amount, cadence, next due date and source account. | Explain what is protected; never infer a missing bill is zero. |
| 5. Priorities | GoalPicker + AllocationEditor | Optional goals and earmarks; configurable savings target, debt, mortgage, investments. No private-plan percentages supplied as defaults. Unknown investment details can wait. | Define reserve vs investment; no prescriptive asset recommendation. |
| 6. First plan | AllocationSummary + AllocationFlow + ReviewRows + DecisionActions | Preview exact funded obligations, savings reservations and flexible spending. Show missing prerequisites. Save a plan distinct from confirming that a paycheck arrived. | Highlight one amount and explain its contributing facts; proposed edits open explicit forms. |
| 7. Make it yours | PreferenceGroup + DeviceSetup | Optional household invite, install instructions, notification detail, local unlock/recovery, voice model download with size and capability disclosure. These can be deferred. | Speaks after interaction by default, respects the saved device mute preference, and explains each permission when relevant. |

Steps 1–6 are W2. Device features land through their W6 acceptance gates; do not
render a fake install, passkey, notification or recovery success before then.
Future setup modules are progressive tasks on Goals/Portfolio/Settings, not
required steps in an endless wizard: liabilities and mortgage terms; benefits
and match; grants/vests/lots; tax assumptions; concentration/rules; connections.

Net-pay mode does not subtract payroll deductions twice. Gross-pay estimates
require explicit taxes/deductions and remain estimated until reconciled. Multiple
income sources have separate schedules. Unexpected, split, late and early
paychecks require reconciliation; merely reaching a date does not create income.

## Completion and recovery

Persist draft by explicit save/continue with a visible saved state. Never put
financial drafts in plaintext localStorage. On session expiry, lock sensitive UI,
reauthenticate, then recover the last server draft. The service worker caches no
authenticated responses until the encrypted snapshot feature is accepted.
Leaving setup is allowed; Overview shows the missing next step and withholds
safe-to-spend if essential inputs are incomplete. Zero is a real value, not a
placeholder for unknown. Show a negative remainder plainly with editable
commitments and options, without red panic animations or reassuring fiction.

The completion action records configuration and its version atomically. It does
not fabricate account transactions, confirm imported records, or transfer money.
First actual paycheck creates one review by event identity, even on retry.

## Floating Patch composition

Use PatchDock, CompanionSurface, PromptCluster, SpeechBubble, ComposerPill and
ConversationHistory as independently positioned compositions. No giant enclosing
chat panel. Tap the small monochrome head tab, drawer slides out at Patch's
height, Patch emerges, release snaps the drawer closed; holding keeps it open.
Tap Patch to toggle controls. A floating question can explain, point, or open the
small composer. Each answer is a readable bubble; longer history opens only on
request with bounded scrolling and accessible reading order. Dismiss and stop
are always reachable. Financial forms stay ordinary accessible forms.

Patch can explain the current step without an LLM using clearly authored help.
It may not pass scripted financial answers off as live account analysis. Grounded
personal conversation waits for W5's authorized data tools. No model approval
clicks, autonomous setup writes or surprise voice downloads.

At narrow widths prompts stack in a free viewport region; relocate Patch when
the keyboard opens and collapse to his tab if space is insufficient. Never cover
focused fields, submit actions, bottom navigation or chart inspection. No forced
focus jumps when the cat moves. Reduced motion uses state changes without hops.

## Component-first visual gates

Build form fields, cadence picker, validation, review rows and action clusters
in isolation first, in both themes and all interaction states. Compose a single
step from those parts, then reuse the structure for remaining steps. Use the
same review rows, source stamps and allocation summary in ongoing reviews.

Acceptance: empty database -> owner setup -> reload/resume -> opening balance
and real manual/imported facts -> plan -> confirmed paycheck review; denied
member/expired session/conflicting tab; invalid amounts and period boundaries;
missing obligations withhold certainty; no narration required. Test 320px phone,
507px Split View, 820px and 1180px tablet, desktop, keyboard and reduced motion.
Real iPad keyboard/voice/PWA tests remain separate from viewport emulation.
