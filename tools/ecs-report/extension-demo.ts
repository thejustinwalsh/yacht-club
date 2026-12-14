import { trait } from "koota";
import {
  createInteractionScope,
  HighlightTarget,
  InScope,
  Inspectable,
  Represents,
  Selectable,
  SelectionTarget,
} from "@yacht-club/behaviors";

const Emphasis = trait({ strength: 0 });
const notes: readonly { id: string; title: string; body: string }[] = [
  {
    id: "opening",
    title: "Opening",
    body: "Let the first paragraph land before introducing the second idea.",
  },
  {
    id: "diagram",
    title: "Diagram",
    body: "Keep the label close to the connector so the relationship reads at a glance.",
  },
  {
    id: "ending",
    title: "Ending",
    body: "Bring the final sentence back to the question raised at the start.",
  },
];

const list = document.querySelector<HTMLElement>("#annotation-list");
const title = document.querySelector<HTMLElement>("#annotation-title");
const body = document.querySelector<HTMLElement>("#annotation-body");
const emphasis = document.querySelector<HTMLOutputElement>("#annotation-emphasis");
const eventCount = document.querySelector<HTMLOutputElement>("#annotation-events");
const status = document.querySelector<HTMLElement>("#annotation-status");

if (list && title && body && emphasis && eventCount && status) {
  const scope = createInteractionScope("annotation-editor");
  const channel = scope.createChannel(Emphasis);
  const bindings = notes.map((note) => {
    const target = scope.target(note.id);
    const binding = scope.attachTarget(target, [
      Inspectable,
      Selectable,
      HighlightTarget,
      Emphasis({ strength: 0 }),
    ]);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button";
    button.style.textAlign = "left";
    button.style.display = "flex";
    button.style.justifyContent = "space-between";
    button.style.width = "100%";
    button.setAttribute("aria-pressed", "false");
    const label = document.createElement("span");
    label.textContent = note.title;
    const indicator = document.createElement("span");
    indicator.className = "mono";
    indicator.setAttribute("aria-label", "Emphasis 0.0");
    indicator.textContent = "0.0";
    button.append(label, indicator);
    button.addEventListener("pointerenter", () => binding.inspectable?.events.pointerEnter());
    button.addEventListener("pointerleave", () => binding.inspectable?.events.pointerLeave());
    button.addEventListener("focus", () => binding.inspectable?.events.focus());
    button.addEventListener("blur", () => binding.inspectable?.events.blur());
    button.addEventListener("click", () => binding.selectable?.events.activate());
    list.append(button);

    const store = channel.observe(binding.entity);
    const unsubscribe = store.subscribe(() => {
      const strength = store.getSnapshot()?.strength ?? 0;
      button.dataset.emphasis = String(strength);
      indicator.textContent = strength.toFixed(1);
      indicator.setAttribute("aria-label", `Emphasis ${strength.toFixed(1)}`);
      if (scope.getSnapshot().selectedId === note.id) emphasis.value = strength.toFixed(1);
    });
    return { note, target, binding, button, unsubscribe };
  });

  let committedEvents = 0;
  const stopSystem = scope.addSystem((event, current) => {
    committedEvents++;
    eventCount.value = String(committedEvents);
    const selectedId = current.getSnapshot().selectedId;
    for (const item of bindings) {
      for (const mounted of current.world.query(
        InScope(current.entity),
        Represents(item.target),
        Emphasis,
      )) {
        const targetId = mounted.targetFor(Represents)?.get(SelectionTarget)?.targetId;
        mounted.set(Emphasis, { strength: targetId === selectedId ? 0.8 : 0 });
      }
    }
    const selected = bindings.find(({ note }) => note.id === selectedId);
    for (const item of bindings) {
      item.button.setAttribute(
        "aria-pressed",
        String(item.note.id === current.getSnapshot().pinnedId),
      );
      item.button.dataset.selected = String(item.note.id === selectedId);
      item.button.style.borderColor = item.note.id === selectedId ? "var(--colorAccent)" : "";
    }
    title.textContent = selected?.note.title ?? "Choose a note";
    body.textContent =
      selected?.note.body ?? "The same target can drive editor chrome and its inspector.";
    emphasis.value = selected
      ? (selected.binding.entity.get(Emphasis)?.strength ?? 0).toFixed(1)
      : "0.0";
    status.textContent = selected
      ? `${selected.note.title} selected · ${event.kind}`
      : "No note selected";
  });

  window.addEventListener(
    "pagehide",
    () => {
      stopSystem();
      for (const { binding, button, unsubscribe, note } of bindings) {
        unsubscribe();
        button.remove();
        binding.dispose();
        scope.releaseTarget(note.id);
      }
      scope.dispose();
    },
    { once: true },
  );
}
