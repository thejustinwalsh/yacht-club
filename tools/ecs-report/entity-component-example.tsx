import { useTraitSnapshot } from "@yacht-club/behaviors/react";
import type { ChartBindings } from "./entity-models.ts";

// This is an ordinary React component using TWO entities through typed stores.
// Bindings are created and disposed by an external owner, not during rendering.
export function NoteChart({ preview, viewport }: ChartBindings) {
  const state = useTraitSnapshot(preview);
  const size = useTraitSnapshot(viewport);
  return (
    <section data-preview={state?.active ?? false}>
      <output>{size ? `${size.width} × ${size.height}` : ""}</output>
    </section>
  );
}
