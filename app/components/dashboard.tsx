"use client";
import { Activity, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  Metric,
  SectionHeading,
  ReviewCard,
  KeyValue,
  ChartFrame,
  Button,
  IconButton,
  Surface,
  Stack,
  Cluster,
  Text,
  Status,
  Field,
  Amount,
  lightTheme,
} from "../../packages/ui";
import { AppProvider, useAppTheme } from "./app-state";
import { SelectionProvider, useInspection, useSelection } from "./selection";
import { Icon } from "./icons";
import { periods, dollars } from "./overview-data";
import { AllocationFlow } from "../../packages/charts";
import { RenderCoordinator, useRenderCoordinator } from "./render-coordinator";
import { GuidanceProvider, useGuidanceTarget } from "./guidance";
import { AssistantPanel } from "./assistant-panel";
import { useOverviewData } from "./use-overview-data";
import { s } from "./dashboard.stylex";
const colors = ["#ff784f", "#b49aff", "#d7de39"];
const labels = ["Bills reserved", "Savings", "Flexible spending"];
const explanations = [
  "Set aside for obligations due in this pay period.",
  "Earmarked for your savings goals.",
  "Available after the reservations shown here.",
];
function AllocationItem({
  allocation,
  index,
}: {
  allocation: (typeof periods)[0]["allocations"][number];
  index: number;
}) {
  const interaction = useInspection(allocation.id);
  const guided = useGuidanceTarget(allocation.id);
  return (
    <button
      {...stylex.props(s.allocation, interaction.selected && s.selected)}
      {...interaction.props}
      aria-pressed={interaction.pinned}
      data-highlighted={interaction.selected || guided}
      data-allocation={allocation.id}
      data-guide-target={allocation.id === "savings" ? "savings" : undefined}
    >
      <span>
        <span {...stylex.props(s.label)}>
          <span
            {...stylex.props(s.dot)}
            style={{ background: colors[index] }}
          />
          {labels[index]}
        </span>
        <span {...stylex.props(s.percent)} style={{ display: "block" }}>
          Inspect allocation
        </span>
      </span>
      <span {...stylex.props(s.money)}>{dollars(allocation.amount.minor)}</span>
    </button>
  );
}
function Flow({ data }: { data: (typeof periods)[0] }) {
  const { selectedId } = useSelection();
  const { theme } = useAppTheme();
  const scheduler = useRenderCoordinator();
  return (
    <AllocationFlow
      scheduler={scheduler}
      allocations={data.allocations.map((a, i) => ({
        id: a.id,
        minor: a.amount.minor,
        color: colors[i],
      }))}
      totalMinor={data.availableFunds.minor}
      selectedId={selectedId ?? null}
      theme={theme}
      ariaLabel="Paycheck allocation flow. Exact values and controls follow."
    />
  );
}
function AllocationTable({ data }: { data: (typeof periods)[0] }) {
  return (
    <details {...stylex.props(s.detail)}>
      <summary>View exact allocation data</summary>
      <table {...stylex.props(s.table)}>
        <caption>USD · synthetic pay-period allocation</caption>
        <thead>
          <tr>
            <th {...stylex.props(s.cell)}>Destination</th>
            <th {...stylex.props(s.cell)}>Amount</th>
          </tr>
        </thead>
        <tbody>
          {data.allocations.map((allocation, index) => (
            <AllocationRow
              key={allocation.id}
              allocation={allocation}
              index={index}
            />
          ))}
        </tbody>
      </table>
    </details>
  );
}
function AllocationRow({
  allocation,
  index,
}: {
  allocation: (typeof periods)[0]["allocations"][number];
  index: number;
}) {
  const x = useInspection(allocation.id);
  return (
    <tr data-highlighted={x.selected}>
      <td {...stylex.props(s.cell)}>
        <button className="table-inspect" {...x.props} aria-pressed={x.pinned}>
          {labels[index]}
        </button>
      </td>
      <td {...stylex.props(s.cell)}>{dollars(allocation.amount.minor)}</td>
    </tr>
  );
}
function AllocationPanel({ data }: { data: (typeof periods)[0] }) {
  const selection = useSelection();
  const guided = useGuidanceTarget("allocations");
  const index = data.allocations.findIndex(
    (a) => a.id === selection.selectedId,
  );
  return (
    <ChartFrame
      data-guide-target="allocations"
      data-guided={guided}
      title="This paycheck"
      detail={`${dollars(data.availableFunds.minor)} received · Example pay period`}
      action={<Status tone="info">USD</Status>}
    >
      <div {...stylex.props(s.chartGrid)}>
        <Flow data={data} />
        <div {...stylex.props(s.legend)}>
          {data.allocations.map((a, i) => (
            <AllocationItem allocation={a} index={i} key={a.id} />
          ))}
        </div>
      </div>
      <div
        aria-live="polite"
        {...stylex.props(s.detail)}
        style={{ minHeight: 44 }}
      >
        {index >= 0 ? (
          <Cluster justify="between">
            <span>{explanations[index]}</span>
            {selection.pinnedId && (
              <Button size="compact" variant="quiet" onClick={selection.clear}>
                Clear selection ×
              </Button>
            )}
          </Cluster>
        ) : (
          <span>Hover, focus, or tap a destination to inspect it.</span>
        )}
      </div>
      <AllocationTable data={data} />
    </ChartFrame>
  );
}
function Overview() {
  const [period, setPeriod] = useState(0);
  const [review, setReview] = useState(false);
  const source = useOverviewData();
  const guidedSpend = useGuidanceTarget("safe-to-spend");
  const guidedReview = useGuidanceTarget("review");
  if (!source.snapshot)
    return (
      <Surface padding="lg">
        <Text>
          {source.status === "error"
            ? "Example data could not load."
            : "Loading example budget…"}
        </Text>
      </Surface>
    );
  const data = source.snapshot.data.payPeriods[period];
  return (
    <>
      <div {...stylex.props(s.top)}>
        <div>
          <p {...stylex.props(s.overline)}>Good financial days ahead</p>
          <h1 {...stylex.props(s.heading)}>Overview</h1>
        </div>
        <label>
          <span className="sr-only">Pay period</span>
          <select
            aria-label="Pay period"
            {...stylex.props(s.select)}
            value={period}
            onChange={(e) => {
              setPeriod(Number(e.target.value));
              setReview(false);
            }}
          >
            <option value={0}>Jan 5 — 18, 2026</option>
            <option value={1}>Jan 19 — Feb 1, 2026</option>
          </select>
        </label>
      </div>
      <div {...stylex.props(s.notice)}>
        Example household · Synthetic data · No connected accounts
      </div>
      <div {...stylex.props(s.heroGrid)}>
        <section
          {...stylex.props(s.hero)}
          className={`${stylex.props(s.hero).className} reactive-sheen`}
          data-guide-target="safe-to-spend"
          data-guided={guidedSpend}
          key={period}
        >
          <span {...stylex.props(s.heroStripe)} />
          <div className="hero-composition">
            <Metric
              label="Safe to spend"
              value={
                <span
                  {...stylex.props(s.heroAmount)}
                  data-testid="safe-to-spend"
                >
                  {dollars(data.safeToSpend.minor)}
                </span>
              }
              context={`Through ${period === 0 ? "January 18" : "February 1"}`}
            />
            <div className="hero-reservations">
              <Metric
                label="Bills reserved"
                value={
                  <Amount size="display">{dollars(data.reserved.minor)}</Amount>
                }
                accent={
                  <span
                    className="signal-square"
                    style={{ background: colors[0] }}
                  />
                }
              />
              <Metric
                label="Savings"
                value={
                  <Amount size="display">{dollars(data.savings.minor)}</Amount>
                }
                accent={
                  <span
                    className="signal-square"
                    style={{ background: colors[1] }}
                  />
                }
              />
            </div>
          </div>
        </section>
        <ReviewCard
          data-guide-target="review"
          data-guided={guidedReview}
          icon={<Icon name="check" size={25} />}
          title="Paycheck received"
          description="Your example paycheck is allocated. Review the plan for this pay period."
        >
          <Button
            onClick={() => setReview(!review)}
            aria-expanded={review}
            aria-controls="paycheck-review"
          >
            {review ? "Close review" : "Review this pay period"}
            <Icon name="arrow" size={18} />
          </Button>
        </ReviewCard>
      </div>
      {review && (
        <Surface
          id="paycheck-review"
          padding="lg"
          className={stylex.props(s.section).className}
        >
          <Stack>
            <h2 {...stylex.props(s.cardTitle)}>Pay-period review</h2>
            <Text tone="muted">
              {dollars(data.availableFunds.minor)} received ={" "}
              {dollars(data.reserved.minor)} bills +{" "}
              {dollars(data.savings.minor)} savings +{" "}
              {dollars(data.safeToSpend.minor)} flexible spending.
            </Text>
            <Text size="sm">
              This preview explains the allocation. Approval and persistence
              arrive with the authenticated budget workflow.
            </Text>
          </Stack>
        </Surface>
      )}
      <div {...stylex.props(s.section)}>
        <SelectionProvider id={`allocation-${period}`} key={period}>
          <AllocationPanel data={data} />
        </SelectionProvider>
      </div>
      <div {...stylex.props(s.bottomGrid)}>
        <Surface padding="lg">
          <p {...stylex.props(s.overline)}>02 / More options ahead</p>
          <Cluster justify="between">
            <h2 {...stylex.props(s.cardTitle)} style={{ marginTop: 12 }}>
              Mortgage coverage
            </h2>
            <span {...stylex.props(s.bigRatio)}>
              42<span style={{ fontSize: 26 }}>%</span>
            </span>
          </Cluster>
          <div
            {...stylex.props(s.bar)}
            role="meter"
            aria-label="Eligible assets relative to mortgage balance"
            aria-valuenow={42}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div {...stylex.props(s.barFill)} />
          </div>
          <div {...stylex.props(s.line)}>
            <span>Eligible after-tax assets</span>
            <strong>$84,000</strong>
          </div>
          <div {...stylex.props(s.line)}>
            <span>Mortgage balance</span>
            <strong>$200,000</strong>
          </div>
          <p {...stylex.props(s.detail)}>
            Illustrative goal snapshot. This is asset coverage, not mortgage
            paid off. Projections come in the goals wave.
          </p>
        </Surface>
        <Surface padding="lg">
          <p {...stylex.props(s.overline)}>03 / Know what you know</p>
          <h2 {...stylex.props(s.cardTitle)} style={{ marginTop: 12 }}>
            Data sources
          </h2>
          <div {...stylex.props(s.line)}>
            <span>Source</span>
            <Status tone="info">Demo fixture</Status>
          </div>
          <div {...stylex.props(s.line)}>
            <span>Market prices</span>
            <span>Not connected</span>
          </div>
          <div {...stylex.props(s.line)}>
            <span>Account sync</span>
            <span>Not connected</span>
          </div>
          <p {...stylex.props(s.detail)}>
            Connectors and authenticated imports arrive in a later wave.
          </p>
        </Surface>
      </div>
    </>
  );
}
function Workshop() {
  const [sample, setSample] = useState("");
  return (
    <div {...stylex.props(s.workshop)}>
      <div>
        <p {...stylex.props(s.overline)}>Yacht Club / Component workshop</p>
        <h1 {...stylex.props(s.heading)}>Small pieces. Better together.</h1>
      </div>
      <Text tone="muted">
        The same primitives used in Overview. Visual composition stays in React;
        shared inspection behavior is attached through traits.
      </Text>
      <Surface padding="lg">
        <Stack gap="xl">
          <h2 {...stylex.props(s.cardTitle)}>Action & feedback</h2>
          <Cluster>
            <Button onClick={() => setSample("Primary action selected")}>
              Primary action <Icon name="arrow" />
            </Button>
            <Button
              variant="secondary"
              onClick={() => setSample("Secondary action selected")}
            >
              Secondary
            </Button>
            <Button
              variant="quiet"
              onClick={() => setSample("Quiet action selected")}
            >
              Quiet
            </Button>
            <Button disabled>Unavailable</Button>
            <IconButton
              label="Show example information"
              onClick={() => setSample("Icon action selected")}
            >
              <Icon name="info" />
            </IconButton>
          </Cluster>
          <p role="status">{sample || "Try an action to see its feedback."}</p>
          <Cluster>
            <Status tone="success">Reconciled</Status>
            <Status tone="warning">Needs review</Status>
            <Status tone="danger">Import failed</Status>
            <Status tone="info">Read only</Status>
          </Cluster>
        </Stack>
      </Surface>
      <Surface padding="lg">
        <Stack gap="xl">
          <h2 {...stylex.props(s.cardTitle)}>Forms & amounts</h2>
          <Field
            label="Example goal name"
            hint="This field preserves its value when you switch views."
          >
            <input placeholder="A little more freedom" />
          </Field>
          <Cluster gap="xl">
            <Amount size="hero">$1,280</Amount>
            <Amount tone="positive">+$360</Amount>
            <Amount tone="negative">−$40</Amount>
          </Cluster>
        </Stack>
      </Surface>
      <Surface padding="lg">
        <Stack gap="lg">
          <SectionHeading
            kicker="Behavior composition"
            title="One ability. Multiple surfaces."
          />
          <Text tone="muted">
            Focus, hover, or pin an allocation below. The chart, buttons, and
            table share a selection scope; each keeps its own markup.
          </Text>
          <pre className="component-api">
            <code>{`const allocation = useInspection(id);

<Button {...allocation.props}
  aria-pressed={allocation.pinned}>
  <Amount>{formattedAmount}</Amount>
</Button>

// The adapter attaches these Koota traits:
scope.attach(id, [
  Inspectable, Selectable, HighlightTarget
]);`}</code>
          </pre>
          <Text size="sm">
            React composes the view. Traits declare capabilities. The selection
            system resolves hover, focus, and pinned state. Cleanup belongs to
            the scope.
          </Text>
        </Stack>
      </Surface>
      <SelectionProvider id="workshop-allocation">
        <AllocationPanel data={periods[0]} />
      </SelectionProvider>
    </div>
  );
}
function Shell() {
  const { theme } = useAppTheme();
  const [view, setView] = useState<"overview" | "workshop">("overview");
  return (
    <div
      {...stylex.props(s.app, theme === "light" && lightTheme)}
      data-theme={theme}
    >
      <div {...stylex.props(s.frame)}>
        <aside {...stylex.props(s.rail)}>
          <div {...stylex.props(s.brand)}>
            <span {...stylex.props(s.brandLabel)}>
              Yacht Club<span style={{ color: "#ff784f" }}>.</span>
            </span>
          </div>
          <nav {...stylex.props(s.nav)} aria-label="Workspace">
            <button
              {...stylex.props(s.navButton, view === "overview" && s.navActive)}
              aria-label="Overview"
              aria-current={view === "overview" ? "page" : undefined}
              onClick={() => setView("overview")}
            >
              <Icon name="overview" />
              <span {...stylex.props(s.navLabel)}>Overview</span>
            </button>
            <button
              {...stylex.props(s.navButton, view === "workshop" && s.navActive)}
              aria-label="Components"
              aria-current={view === "workshop" ? "page" : undefined}
              onClick={() => setView("workshop")}
            >
              <Icon name="grid" />
              <span {...stylex.props(s.navLabel)}>Components</span>
            </button>
          </nav>
          <div {...stylex.props(s.railFoot)}>
            LESS NOISE.
            <br />
            MORE POSSIBILITY.
            <br />
            <br />
            WAVE 01 / FOUNDATION
          </div>
        </aside>
        <main {...stylex.props(s.content)}>
          <div {...stylex.props(s.top)}>
            <Status tone="info">Design preview / 01</Status>

          </div>
          <GuidanceProvider viewId={view}>
            <Activity mode={view === "overview" ? "visible" : "hidden"}>
              <Overview />
            </Activity>
            <Activity mode={view === "workshop" ? "visible" : "hidden"}>
              <Workshop />
            </Activity>
            <AssistantPanel />
          </GuidanceProvider>
          <footer {...stylex.props(s.footer)}>
            <span>YACHT CLUB / A LITTLE MORE FREEDOM</span>
            <span>EXAMPLE DATA · NOT A LIVE FINANCIAL PLAN</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
export default function Dashboard() {
  return (
    <AppProvider>
      <RenderCoordinator>
        <Shell />
      </RenderCoordinator>
    </AppProvider>
  );
}
