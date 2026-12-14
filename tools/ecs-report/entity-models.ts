import { createWorld, relation, trait, type Entity, type World } from "koota";
import { createNotificationBatch, createTraitChannel } from "@yacht-club/behaviors";

// Independent canonical schema identities. A view does not recreate them.
export const Selection = trait({ selected: false });
export const Expansion = trait({ expanded: false });
export const Preview = trait({ active: false });
export const Viewport = trait({ width: 0, height: 0 });
export const Shows = relation({ exclusive: true });

export function derivePreview(world: World) {
  world.query(Selection, Expansion, Preview).readEach(([selection, expansion], entity) => {
    entity.set(Preview, { active: selection.selected && expansion.expanded });
  });
}

export function createEntityModel() {
  const world = createWorld();
  // Shared state belongs to the note, independently of its representations.
  const note = world.spawn(Selection, Expansion, Preview);
  const other = world.spawn(Selection, Expansion, Preview);
  // Local state has separate identity and lifetime. Both views reference note.
  const chart = world.spawn(Shows(note), Viewport({ width: 800, height: 240 }));
  const map = world.spawn(Shows(note), Viewport({ width: 300, height: 300 }));
  const notifications = createNotificationBatch();
  const previews = createTraitChannel(world, Preview, notifications);
  const viewports = createTraitChannel(world, Viewport, notifications);

  function connect(item: Entity, surface: Entity) {
    if (surface.targetFor(Shows) !== item) throw new Error("Surface represents a different note.");
    if (!item.has(Preview) || !surface.has(Viewport))
      throw new Error("Binding lacks required traits.");
    return { preview: previews.observe(item), viewport: viewports.observe(surface) };
  }
  return {
    world,
    note,
    other,
    chart,
    map,
    connect,
    update(run: () => void) {
      notifications.batch(() => {
        run();
        derivePreview(world);
      });
    },
    dispose() {
      previews.dispose();
      viewports.dispose();
      world.destroy();
    },
  };
}
export type ChartBindings = ReturnType<ReturnType<typeof createEntityModel>["connect"]>;
