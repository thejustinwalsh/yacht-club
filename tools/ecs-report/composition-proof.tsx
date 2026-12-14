import { StrictMode, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { trait } from "koota";
import { actions, behavior } from "@yacht-club/behaviors/composition";
import { component, compose } from "@yacht-club/behaviors/composition/react";
import { Inspectable, Selectable, TargetPresentation } from "@yacht-club/behaviors/selection";
import "./composition-proof.css";

// Canonical identities are imported by independent authors, not recreated by shape.
export const Interactive = trait();
export const Expanded = trait({ expanded: false });
export const Preview = trait({ active: false });
export const Disclosure = actions(Expanded, {
  toggle: (value) => ({ expanded: !value.expanded }),
});

// Component A: selection input and its presentation contract.
export const Choose = component({
  traits: [Interactive, Inspectable, Selectable, TargetPresentation],
  render(
    { children, variant = "chip" }: { children: ReactNode; variant?: "chip" | "tile" | "point" },
    { bind, read },
  ) {
    return (
      <button
        type="button"
        className={`composition-choice composition-choice--${variant}`}
        {...bind}
        data-chosen={read(TargetPresentation)?.selected ?? false}
      >
        {children}
        <span className="composition-choice-mark" aria-hidden="true">
          ↗
        </span>
      </button>
    );
  },
});

// Component B: independent disclosure state and action. No selection knowledge.
export const Toggle = component({
  traits: [Interactive, Expanded],
  activate: Disclosure.toggle,
  controls: "details",
  attributes: ({ read }) => ({ "aria-expanded": read(Expanded)?.expanded ?? false }),
  render({ children }: { children: ReactNode }, { bind }) {
    return (
      <button type="button" className="composition-disclosure" {...bind}>
        {children}
        <span aria-hidden="true">＋</span>
      </button>
    );
  },
});
export const Details = component({
  traits: [Expanded],
  panel: "details",
  render({ children }: { children: ReactNode }, { bind, read }) {
    return (
      <section className="composition-details" {...bind} hidden={!read(Expanded)?.expanded}>
        {children}
      </section>
    );
  },
});

// Component C adds a rule from the intersection. Koota infers this record tuple.
export const Reveal = behavior({
  query: [Interactive, TargetPresentation, Expanded],
  writes: Preview,
  derive: ([selection, disclosure]) => ({
    active: selection.selected && disclosure.expanded,
  }),
});

// A reusable composition with independently owned state. Its nested children
// inherit its identity, just as Choose/Toggle/Details inherit the note identity.
export const ZoomLevel = trait({ scale: 1 });
const Magnify = actions(ZoomLevel, {
  toggle: ({ scale }) => ({ scale: scale === 1 ? 2 : 1 }),
});
export const Zoom = component({
  traits: [ZoomLevel],
  activate: Magnify.toggle,
  render({ label }: { label: string }, { bind }) {
    return (
      <button type="button" className="composition-zoom" {...bind}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="10" cy="10" r="6" />
          <path d="m15 15 6 6M7 10h6m-3-3v6" />
        </svg>
        Zoom {label}
      </button>
    );
  },
});
export const Scale = component({
  traits: [ZoomLevel],
  render({ label }: { label: string }, { read }) {
    return <output aria-label={`${label} scale`}>{read(ZoomLevel)?.scale ?? 1}×</output>;
  },
});
export const Lens = component({
  traits: [],
  components: { Zoom, Scale },
  render({ label }: { label: string }, { Zoom, Scale }) {
    return (
      <div className="composition-lens">
        <Zoom label={label} />
        <Scale label={label} />
      </div>
    );
  },
});
export const Note = component({
  traits: [Preview],
  components: { Choose, Toggle, Details, Lens },
  behaviors: [Reveal],
  render(
    { title, children, lens = true }: { title: string; children: ReactNode; lens?: boolean },
    view,
  ) {
    const { Choose, Toggle, Details, Lens, id, bind, read } = view;
    const active = read(Preview)?.active ?? false;
    return (
      <article {...bind} className="composition-note" data-preview={active} aria-label={title}>
        <div className="composition-note-heading">
          <span className="eyebrow">Annotation / {title === "Ending" ? "02" : "01"}</span>
          <span className="composition-dot" aria-hidden="true" />
        </div>
        <div className="composition-note-art" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </div>
        <div className="composition-note-title">
          <h3>{title}</h3>
          <span>Draft</span>
        </div>
        <div className="actions">
          <Choose>Choose {title}</Choose>
          <Toggle>{title} details</Toggle>
        </div>
        <Details>{children}</Details>
        <output className="composition-result">
          {active ? "Selected + expanded" : "Preview inactive"}
        </output>
        {lens && <Lens id={`${id}/lens`} label={title} />}
      </article>
    );
  },
});

// Another independently authored representation consumes the same canonical
// traits. It neither receives selection props nor imports the Note component.
export const Row = component({
  traits: [Interactive, Inspectable, Selectable, TargetPresentation, Preview],
  render({ title }: { title: string }, { bind, read }) {
    const selected = read(TargetPresentation)?.selected ?? false;
    return (
      <tr data-chosen={selected}>
        <th scope="row">
          <button type="button" {...bind} aria-label={`Inspect ${title} row`}>
            {title}
            <span aria-hidden="true">↗</span>
          </button>
        </th>
        <td>{read(Preview)?.active ? "Preview active" : "Draft"}</td>
        <td>
          <span className="composition-table-status">{selected ? "Selected" : "Ready"}</span>
        </td>
      </tr>
    );
  },
});
export const Notebook = compose({ components: { Note, Point: Choose, Scale, Row } });

const Picker = compose({ components: { Option: Choose } });
function PrimitiveExample() {
  return (
    <Picker>
      <div className="composition-tiles">
        {[
          {
            id: "structure",
            title: "Structure",
            detail: "Keep the narrative clear",
            tone: "orange",
          },
          { id: "diagram", title: "Diagram", detail: "Make the idea visible", tone: "violet" },
          { id: "ending", title: "Ending", detail: "Leave one clear next step", tone: "acid" },
        ].map(({ id, title, detail, tone }) => (
          <Picker.Option id={id} variant="tile" key={id}>
            <span
              className={`composition-tile-glyph composition-tile-glyph--${tone}`}
              aria-hidden="true"
            >
              <i />
              <i />
              <i />
            </span>
            <span className="composition-tile-copy">
              <strong>{title}</strong>
              <small>{detail}</small>
            </span>
          </Picker.Option>
        ))}
      </div>
    </Picker>
  );
}

function Proof() {
  const [map, setMap] = useState(true);
  const [cards, setCards] = useState(true);
  const [mounted, setMounted] = useState(true);
  const [bubbled, setBubbled] = useState(0);
  return (
    <div className="composition-proof">
      <section className="composition-step" aria-label="Reusable primitive">
        <div className="composition-step-heading">
          <span>01 / Component</span>
          <h3>A choice with presence.</h3>
          <p>Hover, focus, or choose. One primitive owns the interaction.</p>
        </div>
        <PrimitiveExample />
      </section>
      <section className="composition-step" aria-label="Composed interaction">
        <div className="composition-step-heading">
          <span>02 / Behavior</span>
          <h3>Combine the intent.</h3>
          <p>Choose Studio, then open its details. Preview derives from both traits.</p>
        </div>
        <div className="composition-pair">
          <Notebook>
            <Notebook.Note id="studio" title="Studio" lens={false}>
              <strong>Scene notes</strong>
              <p>Selection and disclosure are independent. Together they activate this preview.</p>
            </Notebook.Note>
          </Notebook>
          <div className="composition-equation">
            <span>Selection</span>
            <b>＋</b>
            <span>Disclosure</span>
            <b>↓</b>
            <strong>Derived preview</strong>
            <small>One query. No sibling callbacks.</small>
          </div>
        </div>
      </section>
      <section className="composition-step" aria-label="Linked composition">
        <div className="composition-step-heading">
          <span>03 / Compose</span>
          <h3>One item. Every view.</h3>
          <p>Cards, map, and table share the note. Zoom has its own identity.</p>
        </div>
        <details className="composition-lifecycle">
          <summary>Lifecycle checks</summary>
          <div className="composition-toolbar actions">
            <button className="button" onClick={() => setMap((value) => !value)}>
              {map ? "Remove map" : "Add map"}
            </button>
            <button className="button" onClick={() => setCards((value) => !value)}>
              {cards ? "Unmount cards" : "Remount cards"}
            </button>
            <button className="button" onClick={() => setMounted((value) => !value)}>
              {mounted ? "Dispose owner" : "Create owner"}
            </button>
            <span className="mono">
              Native clicks observed: <output data-bubbled>{bubbled}</output>
            </span>
          </div>
        </details>
        <div onClick={() => setBubbled((value) => value + 1)}>
          {mounted && (
            <Notebook>
              {cards && (
                <div className="composition-cards">
                  <Notebook.Note id="diagram" title="Diagram">
                    <strong>Explain the system</strong>
                    <p>Show the relationship before the implementation.</p>
                  </Notebook.Note>
                  <Notebook.Note id="ending" title="Ending">
                    <strong>Close the loop</strong>
                    <p>One practical next step for the reader.</p>
                  </Notebook.Note>
                </div>
              )}
              {map && (
                <div className="composition-map" aria-label="Linked map">
                  <div className="composition-map-heading">
                    <span className="eyebrow">Linked nodes / DOM</span>
                    <Notebook.Scale id="diagram/lens" label="Diagram map" />
                  </div>
                  <div className="composition-map-nodes">
                    <Notebook.Point id="diagram" variant="point">
                      Diagram on map
                    </Notebook.Point>
                    <span className="composition-map-edge" aria-hidden="true" />
                    <Notebook.Point id="ending" variant="point">
                      Ending on map
                    </Notebook.Point>
                  </div>
                </div>
              )}
              <div className="composition-table-wrap">
                <table aria-label="Linked annotations">
                  <thead>
                    <tr>
                      <th scope="col">Annotation</th>
                      <th scope="col">Preview</th>
                      <th scope="col">Selection</th>
                    </tr>
                  </thead>
                  <tbody>
                    <Notebook.Row id="diagram" title="Diagram" />
                    <Notebook.Row id="ending" title="Ending" />
                  </tbody>
                </table>
              </div>
            </Notebook>
          )}
        </div>
        <details className="composition-isolation">
          <summary>Independent owner</summary>
          <Notebook>
            <Notebook.Note id="diagram" title="Other diagram">
              Identical ID. Isolated state.
            </Notebook.Note>
          </Notebook>
        </details>
      </section>
    </div>
  );
}
const element = document.querySelector("#composition-proof");
if (element) {
  const root = createRoot(element);
  root.render(
    <StrictMode>
      <Proof />
    </StrictMode>,
  );
  window.addEventListener("pagehide", () => root.unmount(), { once: true });
}
