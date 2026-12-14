import { StrictMode, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import * as stylex from "@stylexjs/stylex";
import { Button, type ButtonProps } from "../../packages/ui/button.tsx";
import { lightTheme } from "../../packages/ui/tokens.stylex.ts";
import { selectionArchetype } from "./selection-archetype.tsx";
import "./component-lab.css";

const Note = selectionArchetype();
const notes = [
  {
    id: "opening",
    title: "Opening",
    index: "01",
    progress: 72,
    label: "Structure",
    description: "Give the opening one clear idea.",
    color: "var(--colorAccent)",
  },
  {
    id: "diagram",
    title: "Diagram",
    index: "02",
    progress: 45,
    label: "Illustration",
    description: "Connect the visual to its explanation.",
    color: "var(--colorViolet)",
  },
  {
    id: "ending",
    title: "Ending",
    index: "03",
    progress: 90,
    label: "Structure",
    description: "Bring the final sentence back to the opening.",
    color: "var(--colorSuccess)",
  },
];
type NoteData = (typeof notes)[number];

type NoteEditorProps = { note: NoteData; onUpdate: (next: NoteData) => void };

function NoteEditor({ note, onUpdate }: NoteEditorProps) {
  return (
    <form
      className="lab-editor"
      onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const title = values.get("title");
        const description = values.get("description");
        if (typeof title === "string" && title.trim() && typeof description === "string")
          onUpdate({ ...note, title: title.trim(), description: description.trim() });
      }}
    >
      <label>
        Title
        <input name="title" defaultValue={note.title} required maxLength={60} />
      </label>
      <label>
        Note
        <textarea name="description" defaultValue={note.description} rows={2} maxLength={240} />
      </label>
      <Button type="submit" variant="secondary" size="compact">
        Save annotation
      </Button>
    </form>
  );
}

function NoteCard({ note, onUpdate }: NoteEditorProps) {
  return (
    <Note.Item id={note.id}>
      <Note.Highlight className="lab-card" aria-label={`${note.title} card`}>
        <div className="lab-card-heading">
          <span className="mono">
            {note.index} / {note.label}
          </span>
          <Note.Status />
        </div>
        <h3>{note.title}</h3>
        <div className="lab-progress">
          <span style={{ width: `${note.progress}%`, background: note.color }} />
        </div>
        <Note.Trigger size="compact" variant="quiet">
          Inspect {note.title.toLowerCase()}
        </Note.Trigger>
        <details className="lab-edit-disclosure">
          <summary>Edit annotation</summary>
          <NoteEditor note={note} onUpdate={onUpdate} />
        </details>
      </Note.Highlight>
    </Note.Item>
  );
}

function NoteTable({ notes }: { notes: readonly NoteData[] }) {
  return (
    <div className="lab-table-wrap">
      <table className="lab-table" aria-label="Annotation table">
        <thead>
          <tr>
            <th scope="col">Annotation</th>
            <th scope="col">Type</th>
            <th scope="col">State</th>
          </tr>
        </thead>
        <tbody>
          {notes.map((note) => (
            <Note.Item key={note.id} id={note.id}>
              <tr>
                <td>
                  <Note.Trigger variant="quiet">{note.title}</Note.Trigger>
                </td>
                <td>{note.label}</td>
                <td>
                  <Note.Status />
                </td>
              </tr>
            </Note.Item>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// An ordinary input primitive: no Koota imports, target IDs or sibling callbacks.
function MapPoint({ className = "", variant: _variant, size: _size, ...props }: ButtonProps) {
  return <button type="button" {...props} className={`lab-map-point ${className}`} />;
}
function NoteMap({ notes }: { notes: readonly NoteData[] }) {
  return (
    <div className="lab-map" aria-label="Annotation map">
      <svg viewBox="0 0 600 110" preserveAspectRatio="none" aria-hidden="true">
        <path d="M70 55H530" />
      </svg>
      {notes.map((note) => (
        <Note.Item key={note.id} id={note.id}>
          <Note.Trigger component={MapPoint} aria-label={`${note.title} map point`}>
            <span style={{ background: note.color }} className="lab-map-dot" />
            <span>{note.title}</span>
          </Note.Trigger>
        </Note.Item>
      ))}
    </div>
  );
}

function Inspector({ notes }: { notes: readonly NoteData[] }) {
  return (
    <Note.Read>
      {({ selectedId, pinnedId }) => {
        const note = notes.find((item) => item.id === selectedId);
        return (
          <aside className="lab-inspector" aria-label="Shared inspector">
            <span className="eyebrow">Shared inspector</span>
            <h3>{note?.title ?? "Choose an annotation"}</h3>
            <p>{note?.description ?? "Hover, focus or activate any view."}</p>
            <output data-lab-selection>
              {selectedId ?? "none"} / {pinnedId ? "pinned" : selectedId ? "inspection" : "ready"}
            </output>
          </aside>
        );
      }}
    </Note.Read>
  );
}
function AnnotationWorkspace() {
  const [annotations, setAnnotations] = useState(notes);
  const [map, setMap] = useState(false);
  const [compact, setCompact] = useState(false);
  function updateNote(next: NoteData) {
    setAnnotations((current) => current.map((note) => (note.id === next.id ? next : note)));
  }
  return (
    <Note id="component-lab">
      <div className={compact ? "lab-compact" : undefined}>
        <div className="lab-toolbar">
          <span className="mono">ONE ARCHETYPE · INDEPENDENT COMPOSITIONS</span>
          <div>
            <Button
              variant="secondary"
              onClick={() => setMap((value) => !value)}
              aria-pressed={map}
            >
              {map ? "Remove map" : "Add map view"}
            </Button>
            <Button
              variant="secondary"
              onClick={() => setCompact((value) => !value)}
              aria-pressed={compact}
            >
              {compact ? "Expanded cards" : "Compact cards"}
            </Button>
            <Note.Clear />
          </div>
        </div>
        <div className="lab-cards">
          {annotations.map((note) => (
            <NoteCard key={note.id} note={note} onUpdate={updateNote} />
          ))}
        </div>
        <div className="lab-bottom">
          <NoteTable notes={annotations} />
          <Inspector notes={annotations} />
        </div>
        {map && <NoteMap notes={annotations} />}
        <p className="lab-footnote">
          {map
            ? "Map added. Cards and table code are unchanged."
            : "Pin an item, then add the map. It joins the same selection."}
        </p>
      </div>
    </Note>
  );
}

const light = window.matchMedia("(prefers-color-scheme: light)");
const subscribeTheme = (notify: () => void) => {
  light.addEventListener("change", notify);
  return () => light.removeEventListener("change", notify);
};
function ComponentLab() {
  const isLight = useSyncExternalStore(
    subscribeTheme,
    () => light.matches,
    () => false,
  );
  const theme = stylex.props(isLight && lightTheme);
  return (
    <div {...theme} className={[theme.className, "component-lab"].filter(Boolean).join(" ")}>
      <AnnotationWorkspace />
    </div>
  );
}
const mount = document.querySelector("#component-lab");
if (mount) {
  const root = createRoot(mount);
  root.render(
    <StrictMode>
      <ComponentLab />
    </StrictMode>,
  );
  window.addEventListener("pagehide", () => root.unmount(), { once: true });
}
