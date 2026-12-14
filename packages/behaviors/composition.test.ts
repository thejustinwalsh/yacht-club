import { strict as assert } from "node:assert";
import test from "node:test";
import { createWorld, trait } from "koota";
import { actions, behavior, createComposition } from "./composition.ts";
import { Selectable, TargetPresentation } from "./schema.ts";

const Balance = trait({ cents: 0 });
const Label = trait({ value: "" });
const Left = trait({ value: 0 });
const Right = trait({ value: 0 });
const Joined = trait({ total: 0 });

test("independently authored schemas join by canonical trait identity and derive conjunctions", () => {
  const derive = behavior({
    query: [Left, Right],
    writes: Joined,
    derive: ([left, right]) => ({ total: left.value + right.value }),
  });
  const composition = createComposition(
    {
      traits: [Left, Right],
      commands: [],
      behaviors: [derive],
    },
    "independent-schema-join",
  );
  const logical = composition.entity("goal");
  composition.transact(() => {
    logical.set(Left, { value: 17 });
    logical.set(Right, { value: 25 });
  });
  assert.equal(logical.get(Joined)?.total, 42);
  assert.deepEqual(composition.read(logical, Joined), { total: 42 });
  composition.dispose();
});

test("derived conjunctions deduplicate shared traits and only run when all query traits exist", () => {
  const Shared = trait({ value: 1 });
  const First = trait({ value: 2 });
  const Second = trait({ value: 3 });
  const Combined = trait({ value: 0 });
  const derive = behavior({
    query: [Shared, First, Second],
    writes: Combined,
    derive: ([shared, first, second]) => ({ value: shared.value + first.value + second.value }),
  });
  const composition = createComposition({
    traits: [Shared, Shared, First, Second],
    commands: [],
    behaviors: [derive],
  });
  const entity = composition.entity("conjunction");
  assert.equal(entity.get(Combined)?.value, 6);
  composition.transact(() => {
    entity.set(Shared, { value: 1 });
    entity.set(First, { value: 2 });
    entity.set(Second, { value: 8 });
  });
  assert.equal(entity.get(Combined)?.value, 11);
  composition.dispose();
});

test("action families update only their declared trait and expose immutable reducer input", () => {
  const increment = actions(Balance, {
    add: (value) => ({ cents: value.cents + 5 }),
  });
  const composition = createComposition({
    traits: [Balance, Label],
    commands: [increment.add],
    behaviors: [],
  });
  const entity = composition.entity("cash");
  composition.transact(() => {
    entity.set(Balance, { cents: 10 });
    entity.set(Label, { value: "reserve" });
  });
  composition.send(entity, increment.add);
  assert.deepEqual(entity.get(Balance), { cents: 15 });
  assert.deepEqual(entity.get(Label), { value: "reserve" });
  composition.dispose();
});

test("scopes sharing a world remain isolated and disposing one preserves the other", () => {
  const world = createWorld({ traits: [] });
  const first = createComposition(
    { traits: [Selectable], commands: [], behaviors: [] },
    "first",
    world,
  );
  const second = createComposition(
    { traits: [Selectable], commands: [], behaviors: [] },
    "second",
    world,
  );
  const firstEntity = first.entity("same-id");
  const secondEntity = second.entity("same-id");
  assert.notEqual(firstEntity, secondEntity);
  assert.equal([...world.query(Selectable)].length, 2);
  first.dispose();
  assert.equal(world.isInitialized, true);
  const later = second.entity("still-here");
  assert.equal(later.isAlive(), true);
  second.dispose();
  world.destroy();
});

test("invalid requirements, duplicate writers, and dependency cycles are rejected", () => {
  const Missing = trait();
  const Output = trait({ value: 0 });
  const requiresMissing = behavior({
    query: [Missing],
    writes: Output,
    derive: () => ({ value: 1 }),
  });
  assert.throws(
    () => createComposition({ traits: [], commands: [], behaviors: [requiresMissing] }),
    /absent/,
  );

  const writerA = actions(Balance, { one: (value) => ({ cents: value.cents + 1 }) });
  const writerB = actions(Balance, { two: (value) => ({ cents: value.cents + 2 }) });
  assert.throws(
    () =>
      createComposition({ traits: [Balance], commands: [writerA.one, writerB.two], behaviors: [] }),
    /Two behaviors claim/,
  );

  const CycleA = trait({ value: 0 });
  const CycleB = trait({ value: 0 });
  const toA = behavior({
    query: [CycleB],
    writes: CycleA,
    derive: ([value]) => ({ value: value.value }),
  });
  const toB = behavior({
    query: [CycleA],
    writes: CycleB,
    derive: ([value]) => ({ value: value.value }),
  });
  assert.throws(
    () => createComposition({ traits: [CycleA, CycleB], commands: [], behaviors: [toA, toB] }),
    /cycle/,
  );
});

test("a repeated canonical trait in a query is rejected at declaration", () => {
  const Repeated = trait({ value: 0 });
  const Output = trait({ value: 0 });
  assert.throws(
    () =>
      behavior({
        query: [Repeated, Repeated],
        writes: Output,
        derive: ([first, second]) => ({ value: first.value + second.value }),
      }),
    /cannot repeat/,
  );
});

test("committed snapshots are readonly and subscriptions target selected traits", () => {
  const composition = createComposition({ traits: [Balance, Label], commands: [], behaviors: [] });
  const entity = composition.entity("snapshot");
  composition.transact(() => {
    entity.set(Balance, { cents: 100 });
    entity.set(Label, { value: "goal" });
  });
  const snapshot = composition.read(entity, Balance)!;
  assert.equal(Object.isFrozen(snapshot), true);
  assert.equal(Reflect.set(snapshot, "cents", 0), false);
  assert.equal(snapshot.cents, 100);
  let balanceEvents = 0;
  let labelEvents = 0;
  composition.subscribe(entity, [Balance], () => balanceEvents++);
  composition.subscribe(entity, [Label], () => labelEvents++);
  composition.transact(() => entity.set(Balance, { cents: 200 }));
  assert.equal(balanceEvents, 1);
  assert.equal(labelEvents, 0);
  assert.equal(composition.read(entity, Balance)?.cents, 200);
  composition.dispose();
});

test("subscriber actions are safely settled after reentrant notification", () => {
  const commands = actions(Balance, {
    add: (value) => ({ cents: value.cents + 1 }),
  });
  const composition = createComposition({
    traits: [Balance],
    commands: [commands.add],
    behaviors: [],
  });
  const entity = composition.entity("reentrant");
  composition.transact(() => entity.set(Balance, { cents: 0 }));
  let calls = 0;
  composition.subscribe(entity, [Balance], () => {
    calls++;
    if (calls === 1) composition.send(entity, commands.add);
  });
  composition.send(entity, commands.add);
  assert.equal(entity.get(Balance)?.cents, 2);
  assert.equal(composition.read(entity, Balance)?.cents, 2);
  assert.equal(calls, 2);
  composition.dispose();
});

test("remounting a representation preserves its logical entity state", () => {
  const composition = createComposition({
    traits: [Balance, TargetPresentation],
    commands: [],
    behaviors: [],
  });
  const logical = composition.entity("persisted-target");
  logical.set(Balance, { cents: 900 });
  const firstMount = composition.bind(logical, [Selectable]);
  firstMount.dispose();
  const secondMount = composition.bind(logical, [Selectable]);
  assert.equal(secondMount.target, logical);
  assert.equal(logical.get(Balance)?.cents, 900);
  secondMount.dispose();
  composition.dispose();
});

test("component schemas do not grant unrelated traits to every entity", () => {
  let evaluations = 0;
  const Combined = trait({ value: 0 });
  const rule = behavior({
    query: [Left, Right],
    writes: Combined,
    derive: ([left, right]) => {
      evaluations++;
      return { value: left.value + right.value };
    },
  });
  const runtime = createComposition({ traits: [Left, Right], commands: [], behaviors: [rule] });
  const a = runtime.entity("only-a", [Left]);
  assert.equal(a.has(Right), false);
  assert.equal(evaluations, 0);
  const both = runtime.entity("a-plus-b", [Left, Right]);
  assert.equal(both.has(Combined), true);
  assert.equal(evaluations, 1);
  runtime.transact(() => a.set(Left, { value: 10 }));
  assert.equal(evaluations, 1);
  runtime.dispose();
});

test("derived records are immutable copies, not mutable Koota backing storage", () => {
  const Result = trait({ value: 0 });
  const rule = behavior({
    query: [Left],
    writes: Result,
    derive: ([left]) => {
      assert.equal(Object.isFrozen(left), true);
      assert.equal(Reflect.set(left, "value", 999), false);
      return { value: left.value + 1 };
    },
  });
  const runtime = createComposition({ traits: [Left], commands: [], behaviors: [rule] });
  const entity = runtime.entity("copy");
  runtime.transact(() => entity.set(Left, { value: 5 }));
  assert.equal(entity.get(Left)?.value, 5);
  assert.equal(runtime.read(entity, Result)?.value, 6);
  runtime.dispose();
});

test("direct transactions during notification are rejected without corrupting the commit", () => {
  const change = actions(Balance, { increase: (value) => ({ cents: value.cents + 1 }) });
  const runtime = createComposition({
    traits: [Balance],
    commands: [change.increase],
    behaviors: [],
  });
  const entity = runtime.entity("protected");
  runtime.subscribe(entity, [Balance], () =>
    assert.throws(
      () => runtime.transact(() => entity.set(Balance, { cents: 999 })),
      /declared action/,
    ),
  );
  runtime.send(entity, change.increase);
  assert.equal(runtime.read(entity, Balance)?.cents, 1);
  runtime.dispose();
});

test("representation cleanup is safe after the owner destroys its Koota world", () => {
  const runtime = createComposition({ traits: [Selectable], commands: [], behaviors: [] });
  const entity = runtime.entity("late-cleanup");
  const binding = runtime.bind(entity, [Selectable]);
  runtime.dispose();
  assert.doesNotThrow(() => binding.dispose());
  assert.doesNotThrow(() => binding.dispose());
});

test("captured render snapshots remain stable when later trait revisions commit", () => {
  const change = actions(Balance, { increase: (value) => ({ cents: value.cents + 1 }) });
  const runtime = createComposition({
    traits: [Balance],
    commands: [change.increase],
    behaviors: [],
  });
  const entity = runtime.entity("compiler");
  const previous = runtime.snapshot(entity, [Balance]);
  runtime.send(entity, change.increase);
  const current = runtime.snapshot(entity, [Balance]);
  assert.equal(previous.read(Balance)?.cents, 0);
  assert.equal(current.read(Balance)?.cents, 1);
  assert.throws(() => current.read(Label), /Undeclared/);
  assert.equal(Object.isFrozen(current.read(Balance)), true);
  runtime.dispose();
});

test("React observation returns the same immutable snapshot until its selected traits commit", () => {
  const change = actions(Balance, { increase: (value) => ({ cents: value.cents + 1 }) });
  const runtime = createComposition({
    traits: [Balance, Label],
    commands: [change.increase],
    behaviors: [],
  });
  const entity = runtime.entity("react-snapshot");
  const reader = runtime.observe(entity, [Balance]);
  const first = reader.getSnapshot();
  assert.equal(reader.getSnapshot(), first);
  runtime.transact(() => entity.set(Label, { value: "unrelated" }));
  assert.equal(reader.getSnapshot(), first);
  runtime.send(entity, change.increase);
  const second = reader.getSnapshot();
  assert.notEqual(second, first);
  assert.equal(first?.read(Balance)?.cents, 0);
  assert.equal(second?.read(Balance)?.cents, 1);
  runtime.dispose();
  assert.equal(reader.getSnapshot(), undefined);
});
