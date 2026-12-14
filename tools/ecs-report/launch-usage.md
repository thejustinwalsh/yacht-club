## Build the behavior component

`component` declares the Koota traits a view uses, then renders ordinary React markup. Its `view` provides the stable identity, typed `read` access to declared traits, and `bind` attributes for input and accessibility. This is a minimal version of the live selection component.

```tsx
import type { ReactNode } from "react";
import { component } from "@yacht-club/behaviors/composition/react";
import { Inspectable, Selectable, TargetPresentation } from "@yacht-club/behaviors/selection";

export const Choose = component({
  traits: [Inspectable, Selectable, TargetPresentation],
  render({ children }: { children: ReactNode }, { bind }) {
    return (
      <button type="button" {...bind}>
        {children}
      </button>
    );
  },
});
```

## Compose behavior and view state

`behavior` derives a declared output trait from a query. In the live example, `Reveal` writes `Preview` when selection and disclosure are both active. The derived record is read by its owning `Note` component; disclosure retains its own action and state.

```tsx
export const Reveal = behavior({
  query: [Interactive, TargetPresentation, Expanded],
  writes: Preview,
  derive: ([selection, disclosure]) => ({
    active: selection.selected && disclosure.expanded,
  }),
});
```

`component` can declare named child components and behaviors. `compose` creates the owner used by those components; child IDs identify logical targets within that owner.

```tsx
export const Note = component({
  traits: [Preview],
  components: { Choose, Toggle, Details },
  behaviors: [Reveal],
  render({ title, children }: { title: string; children: ReactNode }, view) {
    const { Choose, Toggle, Details, read } = view;
    return (
      <article>
        <h3>{title}</h3>
        <Choose>Choose {title}</Choose>
        <Toggle>{title} details</Toggle>
        <Details>{children}</Details>
        <output>{read(Preview)?.active ? "Selected + expanded" : "Preview inactive"}</output>
      </article>
    );
  },
});

export const Notebook = compose({ components: { Note, Point: Choose } });
```

These excerpts use the current `composition/react` exports and the same component roles as the typechecked live proof. The complete example shows shared identity across card and map views, separate state for zoom, and an independent owner with the same target ID.
