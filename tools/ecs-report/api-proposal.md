Historical API sketch. Superseded by the compiled examples extracted from `composition-proof.tsx`; retained only as design history.

## Compose

```tsx
type InspectorProps = {
  title: string;
  children: ReactNode;
};

export const Inspector = compose<InspectorProps>({
  entity: "Note", // Your noun → Inspector.Note
  components: {
    Card: SelectableCard,      // carries Selection
    Details: ExpandableDetails, // carries Disclosure
  },

  render({ Card, Details, props }) {
    return (
      <Card>
        <h3>{props.title}</h3>
        <Selection.Trigger>Choose</Selection.Trigger>
        <Disclosure.Trigger>Details</Disclosure.Trigger>
        <Details>{props.children}</Details>
      </Card>
    );
  },
});
```

## Component A

```tsx
// Card is your existing visual component.
type CardProps = ComponentProps<typeof Card>;

export const SelectableCard = component<CardProps>({
  behavior: Selection.Highlight,

  render({ props, state }) {
    return (
      <Card
        {...props}
        emphasized={state.selection.selected}
      />
    );
  },
});

// Inferred from TargetPresentation, not another interface:
// state.selection.selected → boolean, read-only
// state.selection.pinned   → boolean, read-only
```

## Component B

```tsx
type DetailsProps = { children: ReactNode };

export const ExpandableDetails = component<DetailsProps>({
  behavior: Disclosure.Panel,

  render({ props, state, bind }) {
    return (
      <section
        {...bind}
        hidden={!state.disclosure.expanded}
      >
        {props.children}
      </section>
    );
  },
});

// state.disclosure.expanded → boolean, read-only
// bind → typed panel attributes, including its stable ID
// Disclosure.Trigger supplies aria-controls / aria-expanded.
```

## Behavior schema

```tsx
// These are the canonical Koota trait identities.
// selectionSystem and selectionInput are reusable recipes.
export const Selection = behavior({
  scope: [SelectionState],
  entity: [SelectionTarget, TargetPresentation],
  systems: [selectionSystem],

  roles: {
    Trigger: {
      traits: [Inspectable, Selectable, HighlightTarget],
      reads: { selection: TargetPresentation },
      input: selectionInput,
    },
    Highlight: {
      traits: [HighlightTarget],
      reads: { selection: TargetPresentation },
    },
  },
});

const DisclosureState = trait({ expanded: false });

export const Disclosure = behavior({
  entity: [DisclosureState],
  systems: [disclosureSystem],
  roles: {
    Trigger: {
      reads: { disclosure: DisclosureState },
      input: disclosureInput,
    },
    Panel: {
      reads: { disclosure: DisclosureState },
      bind: disclosurePanelAttributes,
    },
  },
});
```

## Use it

```tsx
// Inspector = owner. Note = entity. View = your composition.
<Inspector>
  <Inspector.Note id="diagram">
    <Inspector.View title="System diagram">
      <DiagramEditor />
    </Inspector.View>
  </Inspector.Note>

  <Inspector.Note id="ending">
    <Inspector.View title="Closing note">
      <NoteEditor />
    </Inspector.View>
  </Inspector.Note>

  <Inspector.Note id="diagram">
    <Selection.Trigger>Diagram on the map</Selection.Trigger>
  </Inspector.Note>
</Inspector>

// The map trigger shares selection with the diagram card.
// Opening details does not change the selected target.
// A second Inspector owner starts an independent scope.
```
