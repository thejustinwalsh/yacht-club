# Component composition in Yacht Club

The current app composes semantic DOM primitives in React, keeps exact values in
domain DTOs, and adds a small scoped interaction layer only where two rendered
surfaces need to agree. This document records the APIs that exist today. It is
not a component workshop or a proposal for a general UI framework.

## Fixed inspection hook

[`useInspection`](../../app/components/selection.tsx) is the current React API
for an allocation choice. It attaches the same target ID with the fixed set of
`Inspectable`, `Selectable`, and `HighlightTarget` behavior traits, and returns
ordinary DOM event props. It must be rendered beneath a
[`SelectionProvider`](../../app/components/selection.tsx).

```tsx
import { Button } from "../../packages/ui";
import { useInspection } from "./selection";

function AllocationChoice({
  id,
  label,
  amount,
}: {
  id: string;
  label: string;
  amount: string;
}) {
  const behavior = useInspection(id);

  return (
    <Button
      variant={behavior.selected ? "primary" : "secondary"}
      {...behavior.props}
      aria-pressed={behavior.pinned}
    >
      {label} <strong>{amount}</strong>
    </Button>
  );
}
```

This is the API used by
[`AllocationChoice`](../../app/components/plan-allocation.tsx). Hover and focus
select temporarily, native button activation pins, and <kbd>Escape</kbd> clears
the scope. A pinned choice takes precedence over a focused or hovered choice.
The provider creates and disposes its Koota world in an effect, so each mounted
allocation visualization has an isolated stable-ID namespace.

The lower-level
[`AllocationSelectionScope.attach`](../../packages/behaviors/selection.ts)
does accept an explicit list of traits. That is the behavior implementation
API, not a second React component API. A future *proposed* hook such as
`useSelectionTarget(id, capabilities)` is not exported today; code should use
the fixed `useInspection` hook unless it also owns the scope lifecycle.

## Shared allocation rendering

The selected ID is shared by the controls and the renderer; values and chart
geometry are still supplied explicitly. The following is the pattern in
[`plan-allocation.tsx`](../../app/components/plan-allocation.tsx):

```tsx
import { AllocationFlow, type AllocationFlowInput } from "../../packages/charts";
import { Cluster } from "../../packages/ui";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { useAppTheme } from "./app-state";
import { useRenderCoordinator } from "./render-coordinator";
import { SelectionProvider, useSelection } from "./selection";

// Keep AllocationChoice from the preceding example in this module.

function AllocationContent({ allocations, currency, totalMinor }: {
  allocations: readonly AllocationFlowInput[];
  currency: string;
  totalMinor: string;
}) {
  const { selectedId } = useSelection();
  const scheduler = useRenderCoordinator();
  const { theme } = useAppTheme();

  return (
    <>
      <AllocationFlow
        allocations={allocations}
        totalMinor={totalMinor}
        selectedId={selectedId ?? null}
        theme={theme}
        ariaLabel="Saved balance allocation"
        scheduler={scheduler}
      />
      <Cluster>
        {allocations.map((item) => (
          <AllocationChoice
            key={item.id}
            id={item.id}
            label={item.label}
            amount={formatMoneyValue({ currency, minor: item.minor })}
          />
        ))}
      </Cluster>
    </>
  );
}

function OneAllocation({ allocations, currency, totalMinor }: {
  allocations: readonly AllocationFlowInput[];
  currency: string;
  totalMinor: string;
}) {
  return (
    <SelectionProvider id="household-plan-allocation">
      <AllocationContent
        allocations={allocations}
        currency={currency}
        totalMinor={totalMinor}
      />
    </SelectionProvider>
  );
}
```

`AllocationFlow` receives a nullable `DemandScheduler`; without it, its
accessible SVG data view remains available. With it, the TypeGPU surface
registers with the shared scheduler and invalidates only after a semantic input
changes. It has no independent idle animation loop. The renderer and fallback
are defined in [`allocation-flow.tsx`](../../packages/charts/allocation-flow.tsx).

Two domain-facing wrappers reuse this composition rather than creating separate
chart behavior:

| Wrapper | Input | Stable provider ID | Allocation groups |
| --- | --- | --- | --- |
| [`PlanAllocation`](../../app/components/plan-allocation.tsx) | `SetupPayPeriodPreviewDto` | `household-plan-allocation` | Commitments, remaining |
| [`PaycheckAllocation`](../../app/components/plan-allocation.tsx) | `PaycheckReviewDto` | `paycheck-allocation-${review.id}` | Commitments, savings, flexible |

The wrappers only adapt verified DTO amounts, labels, and colors. They do not
recalculate money or own the selection state.

## Forms are primitive composition

The controlled editors accept an async `onSubmit`; they never call a route
directly. [`ManualEntryEditor`](../../packages/ui/ledger.tsx) composes
native controls through `Field`, exact decimal input through `MoneyField`, and
form-level state through `FieldGroup` and `DecisionActions`:

```tsx
<FieldGroup
  legend="Manual ledger entry"
  state={pending ? "loading" : "default"}
>
  <Field label="Account" required>
    <select value={value.accountId} onChange={changeAccount}>
      {/* authoritative account options */}
    </select>
  </Field>
  <MoneyField
    label="Amount"
    currency={selectedAccount?.currency ?? ""}
    minor={value.amountMinor}
    onChange={changeAmount}
  />
  <Field label="Direction" required>
    <select value={value.direction ?? ""} onChange={changeDirection} />
  </Field>
</FieldGroup>
<DecisionActions
  state={pending ? "loading" : "ready"}
  primary={<Button type="submit">Add entry</Button>}
/>
```

The same composition is reused by
[`AccountEditor`](../../packages/ui/ledger.tsx),
[`TransferMatchEditor`](../../packages/ui/ledger.tsx),
[`LedgerCsvImport`](../../packages/ui/ledger-csv.tsx), and
[`ReviewConfigurationEditor`](../../packages/ui/paycheck-review.tsx). `Field`
adds label association and `aria-required`; the containing forms use
`noValidate` and preserve incomplete drafts until their own submit validation.
`MoneyField` emits integer-minor strings or `null`, leaving signed amount and
financial rules to the caller's authorized domain boundary.

## Existing evidence

The selection state machine has focused tests in
[`packages/behaviors/selection.test.ts`](../../packages/behaviors/selection.test.ts):

- linked target IDs share hover and pin state;
- pin wins over a later hover and <kbd>Escape</kbd> clears the scope;
- focus is inspectable, peer targets retain selection through one unmount, and
  separate scopes do not leak;
- parent-first cleanup is harmless.

The browser journeys use the same exported UI and behavior rather than a mock
surface:

- [`verify-setup.mjs`](../../tools/patch-preview/verify-setup.mjs) saves and
  reloads setup, waits for a scheduled allocation canvas to draw, activates the
  `Remaining` button and checks `aria-pressed`, then verifies the draw count
  settles. It also checks narrow/tablet overflow, read-only controls, and page
  errors.
- [`verify-ledger.mjs`](../../tools/patch-preview/verify-ledger.mjs) creates
  accounts and entries, stages and commits CSV, matches a transfer, reloads the
  persisted record, opens a paycheck review, activates the `Savings` allocation
  button and checks `aria-pressed`. It captures 1180, 820, and 390 pixel
  layouts, verifies no horizontal review overflow, covers read-only controls,
  and calls `assertNoErrors()`.

Those browser scripts require the existing authenticated fixture and running
application; they are evidence definitions, not synthetic replacements for
route, permission, or persistence tests.

## Real input composition now integrated

`CalendarDateField` composes React Aria's segmented date entry, calendar grid,
month navigation, dialog, and popover. `InstantField` composes that primitive
with a real time input, emitting an explicit UTC instant only when both parts
are entered. Setup consumes the same calendar as date-only data without any
UTC conversion. `SelectField` supplies the actual focus/typeahead/listbox behavior
for setup frequency and review income mapping. Exact money stays in MoneyField.

```tsx
<FieldGroup legend="When it happened">
  <CalendarDateField label="Entry date" value={date} onChange={setDate} />
  <Field label="Time (UTC)">
    <input type="time" step="1" value={time} onChange={onTimeChange} />
  </Field>
</FieldGroup>
```

This is the shape implemented in `packages/ui/instant-field.tsx`, with explicit
controlled-value and partial-input handling. React Aria owns calendar/select
focus and keyboard behavior; Koota does not duplicate those state machines.
The shared setup journey now clicks real select options and calendar dates and
navigates months. The shared ledger journey uses these controls to save records
and a paycheck proposal through the authenticated API and verifies reload.

## Reusing the same behavior for investment inspection

`app/components/investment-price-ladder.tsx` uses the same `SelectionProvider`
and `useInspection` as the allocation composition. The reusable ability supplies
focus, pointer inspection, activation/pinning and keyboard events; the component
supplies its semantic ID, content and selected appearance.

```tsx
const inspection = useInspection(mark.id);
return (
  <Button
    {...inspection.props}
    variant={inspection.selected ? "primary" : "secondary"}
    aria-pressed={inspection.pinned}
  >
    {mark.label}: {formatUnitPrice(mark.price)}
  </Button>
);
```

The sibling `PriceLadder` reads the scope's selected ID and invalidates the same
shared demand scheduler used by AllocationFlow. Both canvas components reuse
`useSlugSurface` for visibility, resizing, drawing and disposal. Financial data
is never written into selection traits. `InvestmentDecision` accepts the chart
through its `chart` slot and separate exact domain evidence. Its editors compose
the existing Field, MoneyField, CalendarDateField, InstantField and SelectField.
The authenticated investment browser journey verifies real saves and a pinned
threshold in the rendered chart. This is reuse across two financial workflows,
not a proposed generic ECS replacement for React form state.
