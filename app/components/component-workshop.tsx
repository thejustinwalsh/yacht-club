"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";

import { AllocationFlow } from "../../packages/charts";
import {
  Amount,
  AllocationKey,
  Button,
  Cluster,
  FieldGroup,
  MoneyField,
  ReviewRow,
  Stack,
  Status,
  Surface,
  Text,
  SaleOutcome,
  ReviewCard as PaycheckPrompt,
  Bento,
  BentoItem,
} from "../../packages/ui";
import type { LotSaleEconomicsDto } from "../../packages/domain/src/lot-sale-economics";
import type { SaleTaxEstimateResult } from "../../packages/domain/src/sale-tax-estimate";
import { CalendarDateField } from "../../packages/ui/date-picker";
import { SelectField } from "../../packages/ui/select";
import { Reveal } from "../../packages/ui/page-reveal";
import { SelectionProvider, useInspection, useSelection } from "./selection";
import { useAppTheme } from "./app-state";
import { useRenderCoordinator } from "./render-coordinator";
import { SavedPlanSummary } from "../../packages/ui/saved-plan-summary";
import { WorkshopFinancial } from "./workshop-financial";
import { WorkshopOperations } from "./workshop-operations";
import { AssistantPanel, type AssistantHelp } from "./assistant-panel";
import { GuidanceProvider } from "./guidance";
import { s } from "./component-workshop.stylex";

const allocations = [
  { id: "bills", label: "Bills reserved", minor: "194000", color: "#ff784f" },
  { id: "savings", label: "Savings", minor: "36000", color: "#b49aff" },
  { id: "flexible", label: "Flexible", minor: "128000", color: "#d7de39" },
] as const;

const saleWorkshopEconomics: LotSaleEconomicsDto = {
  lotId: "workshop-lot",
  quantity: { atoms: "3", scale: 0 },
  grossProceeds: { currency: "USD", minor: "60000" },
  allocatedBasis: { currency: "USD", minor: "40000" },
  remainingBasis: { currency: "USD", minor: "126000" },
  fees: { currency: "USD", minor: "5000" },
  proceedsAfterFees: { currency: "USD", minor: "55000" },
  gainAfterFees: { currency: "USD", minor: "15000" },
  rounding: { grossProceeds: "down", allocatedBasis: "exact" },
};
const saleWorkshopEstimate: SaleTaxEstimateResult = {
  kind: "estimated",
  currency: "USD",
  components: [
    {
      id: "federal",
      jurisdiction: "Synthetic federal",
      rateBps: 2000,
      tax: { currency: "USD", minor: "3000" },
      rounding: "exact",
    },
  ],
  totalTax: { currency: "USD", minor: "3000" },
  afterTaxProceeds: { currency: "USD", minor: "52000" },
  assumptionsId: "workshop-assumptions",
  lossBenefitExcluded: false,
};

const spanStyles = {
  span4: s.span4,
  span5: s.span5,
  span7: s.span7,
  span8: s.span8,
  spanField: s.spanField,
  full: s.full,
} as const;

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";
function subscribeReducedMotion(onChange: () => void) {
  const media = window.matchMedia(reducedMotionQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}
function useReducedMotion() {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia(reducedMotionQuery).matches,
    () => true,
  );
}

function WorkshopCard({
  title,
  number,
  children,
  span = "span4",
}: {
  title: string;
  number: string;
  children: ReactNode;
  span?: "span4" | "span5" | "span7" | "span8" | "spanField" | "full";
}) {
  return (
    <Surface as="article" padding="lg" {...stylex.props(s.card, spanStyles[span])}>
      <Stack gap="lg">
        <div {...stylex.props(s.cardHeader)}>
          <h2 {...stylex.props(s.cardTitle)}>{title}</h2>
          <span {...stylex.props(s.cardNumber)}>{number}</span>
        </div>
        {children}
      </Stack>
    </Surface>
  );
}

function ActionCard() {
  const [disabled, setDisabled] = useState(false);
  const [pressed, setPressed] = useState(false);
  return (
    <WorkshopCard title="Actions" number="Button">
      <Cluster>
        <Button aria-pressed={pressed} disabled={disabled} onClick={() => setPressed(!pressed)}>
          {pressed ? "Selected" : "Select"}
        </Button>
        <Button variant="secondary" onClick={() => setDisabled(!disabled)}>
          {disabled ? "Enable action" : "Disable action"}
        </Button>
        <Button
          variant="quiet"
          onClick={() => {
            setDisabled(false);
            setPressed(false);
          }}
        >
          Reset
        </Button>
      </Cluster>
      <Status tone={disabled ? "info" : "success"}>
        {disabled ? "Disabled" : pressed ? "Selected" : "Ready"}
      </Status>
    </WorkshopCard>
  );
}

function InputCard() {
  const [minor, setMinor] = useState<string | null>("128000");
  const [date, setDate] = useState("2026-01-16");
  const [frequency, setFrequency] = useState("biweekly");
  return (
    <WorkshopCard title="Pay period" number="MoneyField · Calendar" span="spanField">
      <FieldGroup legend="Synthetic values" description="Safe sample inputs for a pay period.">
        <div {...stylex.props(s.controls)}>
          <MoneyField label="Take-home pay" currency="USD" minor={minor} onChange={setMinor} />
          <CalendarDateField
            label="Deposit date"
            value={date}
            onChange={setDate}
            hint="Date-only, timezone safe"
          />
        </div>
        <SelectField
          label="Pay frequency"
          value={frequency}
          onChange={setFrequency}
          options={[
            { id: "biweekly", label: "Every two weeks" },
            { id: "monthly", label: "Monthly" },
            { id: "weekly", label: "Weekly" },
          ]}
        />
      </FieldGroup>
      <Text size="meta" tone="muted">
        {minor ? "USD amount captured" : "Enter an amount"} · {date || "No date"} · {frequency}
      </Text>
    </WorkshopCard>
  );
}

function ReviewCard() {
  const [complete, setComplete] = useState(false);
  return (
    <WorkshopCard title="Review" number="ReviewRow" span="spanField">
      <ul {...stylex.props(s.rows)}>
        <ReviewRow
          title="Bills reserved"
          description="Due before the next deposit"
          amount="$640.00"
          source="Plan"
          status={<Status tone="success">Ready</Status>}
          state="complete"
          leading="●"
        />
        <ReviewRow
          title="Emergency reserve"
          description="Target is still in progress"
          amount="$380.00"
          source="Goal"
          status={<Status tone="warning">Review</Status>}
          action={
            <Button size="compact" variant="quiet" onClick={() => setComplete(!complete)}>
              {complete ? "Done" : "Inspect"}
            </Button>
          }
          leading="◆"
        />
      </ul>
    </WorkshopCard>
  );
}

function RevealCard() {
  const [replay, setReplay] = useState(0);
  return (
    <WorkshopCard title="Reveal" number="Reveal">
      <Reveal key={replay} stage={0} shine>
        <div {...stylex.props(s.amountRail)}>
          <div>
            <Text size="meta" tone="muted">
              Safe to spend
            </Text>
            <span {...stylex.props(s.largeAmount)}>$1,280</span>
          </div>
          <Status tone="success">Settled</Status>
        </div>
      </Reveal>
      <div {...stylex.props(s.actions)}>
        <Button size="compact" variant="secondary" onClick={() => setReplay((value) => value + 1)}>
          Replay
        </Button>
        <Text size="meta" tone="muted">
          Compositor reveal
        </Text>
      </div>
    </WorkshopCard>
  );
}

function AllocationChoice({ item }: { item: (typeof allocations)[number] }) {
  const inspection = useInspection(item.id);
  return (
    <AllocationKey
      label={item.label}
      amount={`$${(Number(item.minor) / 100).toFixed(2)}`}
      color={item.color}
      selected={inspection.selected}
      size="compact"
      {...inspection.props}
      aria-pressed={inspection.pinned}
    />
  );
}

function AllocationCard() {
  const { theme } = useAppTheme();
  const scheduler = useRenderCoordinator();
  const { selectedId, pinnedId, clear, hover, focus, pin } = useSelection();
  const reducedMotion = useReducedMotion();
  const selected = allocations.find((item) => item.id === (selectedId ?? pinnedId));
  return (
    <WorkshopCard title="This paycheck" number="AllocationFlow + Inspectable" span="full">
      <div {...stylex.props(s.selectionGrid)}>
        <AllocationFlow
          allocations={allocations}
          totalMinor="358000"
          selectedId={selectedId ?? null}
          theme={theme}
          ariaLabel="Synthetic allocation flow"
          reducedMotion={reducedMotion}
          scheduler={scheduler}
          onHover={hover}
          onFocus={focus}
          onActivate={pin}
        />
        <div {...stylex.props(s.choices)}>
          {allocations.map((item) => (
            <AllocationChoice item={item} key={item.id} />
          ))}
          {pinnedId ? (
            <Button size="compact" variant="quiet" onClick={clear}>
              Clear pinned selection
            </Button>
          ) : null}
        </div>
      </div>
      <p {...stylex.props(s.detail)} aria-live="polite">
        {selected
          ? `${selected.label} · $${(Number(selected.minor) / 100).toFixed(2)} synthetic allocation`
          : "Focus or tap a destination to inspect it."}
      </p>
    </WorkshopCard>
  );
}

function AmountMotionCard() {
  const [value, setValue] = useState(1280);
  return (
    <WorkshopCard title="Amount motion" number="06" span="span8">
      <Amount size="hero">{`$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}</Amount>
      <Cluster>
        <Button onClick={() => setValue((previous) => previous + 360.25)}>Increase amount</Button>
        <Button variant="quiet" onClick={() => setValue((previous) => previous - 240.75)}>
          Decrease amount
        </Button>
      </Cluster>
    </WorkshopCard>
  );
}

function SaleOutcomeCard() {
  const [blocked, setBlocked] = useState(false);
  return (
    <WorkshopCard title="Sale outcome" number="07 / planning" span="full">
      <Text tone="muted">
        Synthetic lot economics keep gross, fees, tax, and net distinct while missing assumptions
        remain explicit.
      </Text>
      <Cluster>
        <Button variant={blocked ? "secondary" : "primary"} onClick={() => setBlocked(false)}>
          Approved assumptions
        </Button>
        <Button variant={blocked ? "primary" : "quiet"} onClick={() => setBlocked(true)}>
          Missing assumptions
        </Button>
      </Cluster>
      <SaleOutcome
        economics={saleWorkshopEconomics}
        estimate={
          blocked
            ? {
                kind: "blocked",
                reasons: ["missing-assumptions", "holding-period-unknown"],
              }
            : saleWorkshopEstimate
        }
        provenance={
          blocked
            ? null
            : {
                assumptionsRevision: 2,
                metadataRevision: 3,
                evaluatedAt: "2026-09-30T14:00:00Z",
              }
        }
        taxSetupHref="/investments"
      />
    </WorkshopCard>
  );
}

const workshopHelp: AssistantHelp = {
  description: "Component workshop with synthetic figures",
  suggestions: [
    { label: "Explain this paycheck", prompt: "Explain this paycheck" },
    { label: "Explain savings", prompt: "Explain savings" },
  ],
  answer(input) {
    return input.toLowerCase().includes("saving")
      ? "This example sets aside 360 dollars for savings. The remaining 1,280 dollars is available after commitments and savings."
      : "This example paycheck is 3,580 dollars. Commitments use 1,940 dollars, savings gets 360 dollars, and 1,280 dollars remains available.";
  },
};

function PlanSpecimen() {
  const [reviewed, setReviewed] = useState(false);
  return (
    <section
      id="plan-composition"
      aria-labelledby="workshop-plan-title"
      {...stylex.props(s.section)}
    >
      <div {...stylex.props(s.sectionHeading)}>
        <h2 id="workshop-plan-title" {...stylex.props(s.sectionTitle)}>
          The pay-period plan
        </h2>
        <Text size="meta" tone="muted">
          Summary → allocation → review
        </Text>
      </div>
      <Bento>
        <BentoItem span={8}>
          <Reveal stage={0} shine>
            <div data-guide-target="safe-to-spend">
              <SavedPlanSummary
                label="Available this period"
                amount="USD 1,280.00"
                reserved="USD 1,940.00"
                nextPayday="Oct 9, 2026"
                status={
                  <Text size="sm" tone="muted">
                    Sep 25 – Oct 8
                  </Text>
                }
              />
            </div>
          </Reveal>
        </BentoItem>
        <BentoItem span={4} mediumSpan={6}>
          <Reveal stage={1} shine>
            <div data-guide-target="review">
              <PaycheckPrompt
                icon={<span aria-hidden="true">✓</span>}
                title={reviewed ? "Plan reviewed" : "Paycheck received"}
                description="USD 3,580.00"
              >
                <Button
                  variant={reviewed ? "secondary" : "primary"}
                  onClick={() => setReviewed(!reviewed)}
                >
                  {reviewed ? "Reset review" : "Review this period"}
                </Button>
              </PaycheckPrompt>
            </div>
          </Reveal>
        </BentoItem>
        <BentoItem span={12}>
          <Reveal stage={2} shine>
            <div data-guide-target="allocations">
              <AllocationCard />
            </div>
          </Reveal>
        </BentoItem>
      </Bento>
    </section>
  );
}

function Workshop() {
  return (
    <main {...stylex.props(s.page)}>
      <div {...stylex.props(s.frame)}>
        <header {...stylex.props(s.header)}>
          <div {...stylex.props(s.sectionHeading)}>
            <span {...stylex.props(s.eyebrow)}>Yacht Club</span>
            <Status tone="info">Synthetic component lab</Status>
          </div>
          <h1 {...stylex.props(s.title)}>Component workshop</h1>
          <nav aria-label="Component groups" {...stylex.props(s.navigation)}>
            <a href="#plan-composition" {...stylex.props(s.navLink)}>
              Plan
            </a>
            <a href="#financial-compositions" {...stylex.props(s.navLink)}>
              Mortgage & investing
            </a>
            <a href="#operations-compositions" {...stylex.props(s.navLink)}>
              Accounts & access
            </a>
            <a href="#primitives" {...stylex.props(s.navLink)}>
              Primitives & motion
            </a>
            <a href="#patch-specimen" {...stylex.props(s.navLink)}>
              Patch
            </a>
          </nav>
        </header>
        <PlanSpecimen />
        <div id="financial-compositions" {...stylex.props(s.section)}>
          <WorkshopFinancial />
        </div>
        <div id="operations-compositions" {...stylex.props(s.section)}>
          <WorkshopOperations />
        </div>
        <section
          id="primitives"
          aria-labelledby="workshop-primitives-title"
          {...stylex.props(s.section)}
        >
          <h2 id="workshop-primitives-title" {...stylex.props(s.sectionTitle)}>
            Primitives & motion
          </h2>
          <div {...stylex.props(s.grid)}>
            <InputCard />
            <ReviewCard />
            <ActionCard />
            <RevealCard />
            <AmountMotionCard />
            <SaleOutcomeCard />
          </div>
        </section>
        <section id="patch-specimen" {...stylex.props(s.section)}>
          <h2 {...stylex.props(s.sectionTitle)}>Patch</h2>
          <Text tone="muted">
            Pull the cat tab at the edge. Questions, responses, and the composer float over the
            page.
          </Text>
          <details {...stylex.props(s.codeDisclosure)}>
            <summary>Composition API</summary>
            <pre {...stylex.props(s.code)}>{`<SelectionProvider id="paycheck">
  <Bento>
    <BentoItem span={8}><SavedPlanSummary {...summary} /></BentoItem>
    <BentoItem span={4} mediumSpan={6}><ReviewCard {...review} /></BentoItem>
    <BentoItem span={12}><AllocationFlow {...flow} /></BentoItem>
  </Bento>
</SelectionProvider>

// A legend button and chart mark attach to the same identity.
const inspection = useInspection(destination.id);
<Button {...inspection.props} aria-pressed={inspection.pinned}>
  <Amount>{destination.formattedAmount}</Amount>
</Button>`}</pre>
          </details>
        </section>
      </div>
      <AssistantPanel help={workshopHelp} routeKey="workshop" />
    </main>
  );
}

export default function ComponentWorkshop() {
  return (
    <GuidanceProvider viewId="workshop">
      <SelectionProvider id="component-workshop-allocation">
        <Workshop />
      </SelectionProvider>
    </GuidanceProvider>
  );
}
