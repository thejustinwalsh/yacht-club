import { createElement } from "react";
import { trait } from "koota";
import { actions, behavior } from "./composition.ts";
import { component, compose, collection, input } from "./composition-react.tsx";

const Balance = trait({ cents: 0 });
const Caption = trait({ text: "" });
const Total = trait({ cents: 0 });

const balanceActions = actions(Balance, {
  increase: (current) => ({ cents: current.cents + 1 }),
});
void balanceActions;

// Reducers receive readonly declared records and must return the declared schema.
actions(Balance, {
  readonlyInput: (current) => {
    // @ts-expect-error reducer input records are readonly
    current.cents = 0;
    return { cents: current.cents };
  },
  // @ts-expect-error reducer output must match Balance's schema
  invalid: (current) => {
    return { amount: current.cents };
  },
});

const totalBehavior = behavior({
  query: [Balance],
  writes: Total,
  derive: ([balance]) => {
    // @ts-expect-error a derived query receives readonly records
    balance.cents = 0;
    return { cents: balance.cents };
  },
});
void totalBehavior;

// The query tuple supplies declared read records and the writer supplies output.
behavior({
  query: [Balance],
  writes: Total,
  derive: ([balance]) => {
    // @ts-expect-error a query record exposes only Balance's declared fields
    return { cents: balance.amount };
  },
});

behavior({
  query: [Balance],
  writes: Total,
  // @ts-expect-error derive output must match the declared Total trait
  derive: ([balance]) => {
    return { amount: balance.cents };
  },
});

const Badge = component({
  traits: [Caption],
  render(props: { tone: "quiet" | "loud" }, view) {
    const record = view.read(Caption);
    const caption: string | undefined = record?.text;
    // @ts-expect-error Badge declared Caption only
    view.read(Balance);
    // @ts-expect-error committed primitive records are readonly
    if (record) record.text = "changed";
    return createElement("span", view.bind, `${props.tone}:${caption ?? ""}`);
  },
});

const BalanceCard = component({
  // This independently authored parent and Badge both declare Caption; compose
  // merges the canonical Koota trait once for their shared logical entity.
  traits: [Balance, Caption],
  components: { badge: Badge },
  render(props: { title: string }, view) {
    const record = view.read(Balance);
    const amount: number | undefined = record?.cents;
    const badge = createElement(view.badge, { tone: "quiet" });
    // Optional explicit IDs select another entity within the same owner.
    createElement(view.badge, { id: "separate-caption", tone: "quiet" });
    // @ts-expect-error identity keys remain strings on bound components
    createElement(view.badge, { id: 42, tone: "quiet" });
    const id: string = view.id;
    void id;
    // @ts-expect-error bound child props are inferred from Badge's renderer props
    createElement(view.badge, { tone: "urgent" });
    return createElement("article", view.bind, props.title, amount, badge);
  },
});

const Household = compose({ components: { BalanceCard, Badge } });
void Household;

const candlesInput = input<readonly number[]>();
const themeInput = input<"light" | "dark">();
const MarketPlot = component({
  traits: [],
  inputs: { candles: candlesInput, theme: themeInput },
  render(props: { candles: readonly number[]; theme: "light" | "dark"; ariaLabel: string }) {
    const count: number = props.candles.length;
    const theme: "light" | "dark" = props.theme;
    void count;
    void theme;
    return createElement("div", { "aria-label": props.ariaLabel });
  },
});
const MarketSummary = component({
  traits: [],
  inputs: { candles: candlesInput },
  render(props: { candles: readonly number[]; currency: string }) {
    const count: number = props.candles.length;
    void count;
    return createElement("span", null, props.currency);
  },
});
const MarketDemo = compose({
  components: { Plot: MarketPlot, Summary: MarketSummary },
  render(props, views) {
    const theme: "light" | "dark" = props.theme;
    const candles: readonly number[] = props.candles;
    void theme;
    void candles;
    return createElement(
      "section",
      null,
      createElement(views.Plot, { ariaLabel: "Market" }),
      createElement(views.Summary, { currency: "USD" }),
    );
  },
});
createElement(MarketDemo, { candles: [1, 2], theme: "dark" });
// @ts-expect-error the owner must provide each explicitly declared shared input
createElement(MarketDemo, { candles: [1, 2] });
const OptionalScheduler = input.optional<object | null>();
const ScheduledView = component({
  traits: [],
  inputs: { scheduler: OptionalScheduler },
  render(props: { scheduler?: object | null }) {
    return createElement("span", null, props.scheduler ? "scheduled" : "idle");
  },
});
const OptionalSchedulerOwner = compose({
  components: { ScheduledView },
  render(props, views) {
    void props.scheduler;
    return createElement(views.ScheduledView, {});
  },
});
createElement(OptionalSchedulerOwner, {});
compose({
  components: { Plot: MarketPlot },
  render(_props, views) {
    // @ts-expect-error the default arrangement still requires local child props
    return createElement(views.Plot, {});
  },
});
// Bound component inputs are supplied by the composition, but an explicit local
// input prop remains a safe child-level override.
compose({
  components: { Plot: MarketPlot },
  render(_props, views) {
    return createElement(views.Plot, { candles: [9], theme: "light", ariaLabel: "Override" });
  },
});
const ConflictingCandles = component({
  traits: [],
  inputs: { candles: input<string>() },
  render(props: { candles: string }) {
    return createElement("span", null, props.candles);
  },
});
// @ts-expect-error incompatible declarations for one shared key fail at composition creation
const ConflictingMarket = compose({
  components: { Plot: MarketPlot, Conflict: ConflictingCandles },
  render(props, views) {
    void props;
    return createElement(views.Plot, { ariaLabel: "Market" });
  },
});
// @ts-expect-error conflicting shared declarations leave no valid owner value
createElement(ConflictingMarket, { candles: "not candles", theme: "light" });

const WrongInputValue = component({
  traits: [],
  inputs: { label: input<number>() },
  render(props: { label: string }) {
    return createElement("span", null, props.label);
  },
});
// @ts-expect-error shared schema values must fit the renderer prop
compose({ components: { WrongInputValue } });
const UnknownInputProp = component({
  traits: [],
  inputs: { missing: input<string>() },
  render(props: { label: string }) {
    return createElement("span", null, props.label);
  },
});
// @ts-expect-error an input must name a declared renderer prop
compose({ components: { UnknownInputProp } });
const ReservedInput = component({
  traits: [],
  inputs: { children: input<string>() },
  render(props: { children: string }) {
    return createElement("span", null, props.children);
  },
});
// @ts-expect-error children is the layout override, not a shared data slot
compose({ components: { ReservedInput } });

// Standalone components require an explicit stable logical ID.
// @ts-expect-error `id` is required for standalone component use
createElement(BalanceCard, { title: "Reserve" });
createElement(BalanceCard, { id: "reserve", title: "Reserve" });
// @ts-expect-error renderer props are inferred from BalanceCard's render callback
createElement(BalanceCard, { id: "reserve", title: 42 });

// Trait types encode their record shape. If two authoring modules create traits
// with the same shape, TypeScript cannot distinguish their runtime identities;
// composition therefore deduplicates and joins by the actual Koota trait value.
const SameShapeElsewhere = trait({ cents: 0 });
void SameShapeElsewhere;

const CandleItems = collection({
  traits: [],
  keys: (props: { times: readonly number[] }): readonly `candle:${number}`[] =>
    props.times.map((time): `candle:${number}` => `candle:${time}`),
});
const Chart = component({
  traits: [],
  collections: { candles: CandleItems },
  render(props: { times: readonly number[] }, view) {
    const selected: `candle:${number}` | null = view.candles.selectedId;
    void selected;
    view.candles.select("candle:42");
    // @ts-expect-error keys retain the literal domain, not a plain string
    view.candles.select("account:42");
    // @ts-expect-error collection declaration names remain inferred
    view.accounts.clear();
    return createElement("span", null, props.times.length);
  },
});
createElement(Chart, { id: "chart", times: [42] });
// @ts-expect-error collection and renderer props remain required
createElement(Chart, { id: "chart" });
