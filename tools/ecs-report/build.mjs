import { readFile, writeFile, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import stylex from "@stylexjs/unplugin";
import typegpu from "unplugin-typegpu/vite";

const root = resolve(import.meta.dirname, "../..");
const reactMode =
  process.env.YACHT_BEHAVIOR_REACT_MODE === "development" ? "development" : "production";
const read = (path) => readFile(resolve(root, path), "utf8");
const escape = (text) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const inline = (text) =>
  escape(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(
      /\[([^\]]+)\]\((https:\/\/[^)]+)\)/g,
      '<a href="$2" target="_blank" rel="noreferrer">$1</a>',
    );
const copyIcon =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 8V3H3v13h5"/></svg>';

// Tokenize repository-authored examples before escaping. Highlight spans cannot
// introduce executable markup; copied text remains the original source.
function highlight(source) {
  const tokens =
    /\/\/[^\n]*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b(?:import|from|export|const|function|return|type|for|of|if|new|true|false|null|undefined|void)\b/g;
  let html = "",
    end = 0;
  for (const token of source.matchAll(tokens)) {
    html += escape(source.slice(end, token.index));
    const kind = token[0].startsWith("//")
      ? "comment"
      : /^["']/.test(token[0])
        ? "string"
        : "keyword";
    html += `<span class="syntax-${kind}">${escape(token[0])}</span>`;
    end = token.index + token[0].length;
  }
  return html + escape(source.slice(end));
}

// Small renderer for this repository-authored report. All prose/code is escaped;
// no arbitrary HTML, executable code, or financial data is accepted.
function render(markdown) {
  const lines = markdown.split("\n");
  let html = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("```")) {
      const language = line.slice(3);
      let code = "";
      while (++i < lines.length && !lines[i].startsWith("```")) code += lines[i] + "\n";
      if (language === "mermaid") {
        html +=
          '<p class="diagram-note">See the live architecture composition above: domain → behavior → semantic and presentation adapters.</p>';
        continue;
      }
      html += `<div class="code-block"><div class="code-head">${escape(language || "CODE")}</div><button data-copy aria-label="Copy code">${copyIcon}</button><pre><code>${highlight(code.trimEnd())}</code></pre></div>`;
    } else if (line.startsWith("|")) {
      const rows = [];
      do {
        rows.push(
          lines[i]
            .split("|")
            .slice(1, -1)
            .map((cell) => cell.trim()),
        );
        i++;
      } while (i < lines.length && lines[i].startsWith("|"));
      i--;
      const header = rows.shift();
      rows.shift();
      html += `<div class="table-wrap"><table><thead><tr>${header.map((cell) => `<th scope="col">${inline(cell)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${inline(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    } else if (/^## /.test(line)) html += `<h2>${inline(line.slice(3))}</h2>`;
    else if (/^### /.test(line)) html += `<h3>${inline(line.slice(4))}</h3>`;
    else if (/^- |^\d+\. /.test(line)) {
      const ordered = /^\d+\. /.test(line);
      let list = "";
      while (i < lines.length && /^- |^\d+\. /.test(lines[i])) {
        list += `<li>${inline(lines[i].replace(/^- |^\d+\. /, ""))}</li>`;
        i++;
      }
      i--;
      html += `<${ordered ? "ol" : "ul"}>${list}</${ordered ? "ol" : "ul"}>`;
    } else if (line.trim() && !line.startsWith("# ")) {
      let paragraph = line;
      while (
        i + 1 < lines.length &&
        lines[i + 1].trim() &&
        !/^(#|\||```|- |\d+\. )/.test(lines[i + 1])
      )
        paragraph += " " + lines[++i];
      html += `<p>${inline(paragraph)}</p>`;
    }
  }
  return html;
}
const markdown = await read("docs/engineering/ECS-LIBRARY-ASSESSMENT.md");
const testTotal = markdown.match(/passed \*\*(\d+) of \1\*\*/)?.[1];
if (!testTotal) throw new Error("Report requires an explicit dated passing-test count.");
const chapters = markdown.split(/\n(?=## )/);
const intro = chapters.shift();
const headings = chapters.map((chapter) => chapter.split("\n")[0].slice(3));
const tokens = await read("packages/ui/tokens.stylex.ts");
const vars = (source) =>
  Array.from(source.matchAll(/\s+(color\w+|shadowSurface): "([^"]+)"/g))
    .map(([, name, value]) => `--${name}:${value};`)
    .join("");
const [dark, light] = tokens.split("export const lightTheme");
let fonts = "";
for (const [name, file, weight] of [
  ["Anton", "anton-latin-400-normal.woff2", "400"],
  ["Space Grotesk", "space-grotesk-latin-wght-normal.woff2", "300 700"],
  ["Inter", "inter-latin-wght-normal.woff2", "100 900"],
  ["IBM Plex Mono", "ibm-plex-mono-latin-400-normal.woff2", "400"],
]) {
  const bytes = await readFile(resolve(root, "public/fonts", file));
  fonts += `@font-face{font-family:'${name}';font-weight:${weight};font-style:normal;font-display:swap;src:url(data:font/woff2;base64,${bytes.toString("base64")}) format('woff2')}\n`;
}
const compilerEvents = [];
const compilerLogger = {
  logEvent(filename, event) {
    if (
      filename?.endsWith("composition-react.tsx") ||
      filename?.endsWith("market-series.tsx") ||
      filename?.endsWith("follow-y.tsx") ||
      filename?.endsWith("market-showcase.tsx") ||
      filename?.endsWith("composition-proof.tsx") ||
      filename?.endsWith("behavior-disclosure.tsx") ||
      filename?.endsWith("product-showcase.tsx")
    ) {
      compilerEvents.push({
        file: filename.slice(root.length + 1),
        kind: event.kind,
        name: event.fnName,
        line: event.fnLoc?.start.line,
        memoSlots: event.memoSlots,
        reason: event.reason ?? event.detail?.reason,
      });
    }
  },
};
const buildDir = await mkdtemp("/private/tmp/yacht-ecs-report-");
let script, css;
try {
  const built = await build({
    configFile: false,
    root,
    publicDir: false,
    plugins: [
      stylex.vite(),
      typegpu(),
      react({
        babel: {
          plugins: [["babel-plugin-react-compiler", { target: "19", logger: compilerLogger }]],
        },
      }),
    ],
    define: { "process.env.NODE_ENV": JSON.stringify(reactMode) },
    build: {
      outDir: buildDir,
      emptyOutDir: true,
      minify: true,
      lib: {
        entry: resolve(root, "tools/ecs-report/report.ts"),
        formats: ["es"],
        fileName: "report",
      },
    },
  });
  const outputs = Array.isArray(built) ? built : [built];
  script = outputs.flatMap((output) => output.output).find((chunk) => chunk.type === "chunk")?.code;
  if (!script) throw new Error("The behavior showcase bundle was not produced.");
  const cssFiles = (await readdir(buildDir, { recursive: true })).filter((file) =>
    file.endsWith(".css"),
  );
  css = (await Promise.all(cssFiles.map((file) => readFile(resolve(buildDir, file), "utf8")))).join(
    "\n",
  );
} finally {
  await rm(buildDir, { recursive: true, force: true });
}
if (!css.includes("container"))
  throw new Error("The report bundle must include the real StyleX layout CSS.");
const repairProof = await read("tools/ecs-report/verification.html");
const launchHero = (await read("tools/ecs-report/launch-hero.html")).replaceAll(
  "{{testTotal}}",
  escape(testTotal),
);
const showcaseStory = await read("tools/ecs-report/showcase-story.html");
const usage = render(await read("tools/ecs-report/launch-usage.md"));
const extensionDemo = await read("tools/ecs-report/extension-demo.html");
const componentSource = await read("tools/ecs-report/component-lab.tsx");
function componentExample(start, end) {
  const first = componentSource.indexOf(start);
  const last = componentSource.indexOf(end, first + start.length);
  if (first < 0 || last < 0) throw new Error(`Missing component example: ${start}`);
  return `\`\`\`tsx\n${componentSource.slice(first, last).trim()}\n\`\`\``;
}
const componentStory = render(
  (await read("tools/ecs-report/component-lab.md"))
    .replace("{{CARD_EXAMPLE}}", componentExample("function NoteCard(", "function NoteTable("))
    .replace("{{EDITOR_EXAMPLE}}", componentExample("function NoteEditor(", "function NoteCard("))
    .replace(
      "{{WORKSPACE_EXAMPLE}}",
      componentExample("function AnnotationWorkspace(", "const light ="),
    ),
);
// Show actual typechecked source, not a parallel pseudocode API.
const proofSource = await read("tools/ecs-report/composition-proof.tsx");
const extractProof = (start, end) => {
  const from = proofSource.indexOf(start);
  const to = proofSource.indexOf(end, from);
  if (from < 0 || to < 0) throw new Error(`Missing composition example: ${start}`);
  return `Example\n\n\`\`\`tsx\n${proofSource.slice(from, to).trim()}\n\`\`\``;
};
const proposalExamples = [
  extractProof("export const Note =", "// Another independently authored"),
  extractProof("export const Choose =", "// Component B:"),
  extractProof("export const Toggle =", "// Component C"),
  extractProof("export const Reveal =", "// A reusable composition"),
  extractProof("export const ZoomLevel =", "export const Note ="),
  'Example\n\n```tsx\nconst Notebook = compose({ components: { Note, Point: Choose } });\n\n<Notebook>\n  <Notebook.Note id="diagram" title="Diagram">Details</Notebook.Note>\n  <Notebook.Point id="diagram">Diagram on map</Notebook.Point>\n</Notebook>\n```',
];
const proposalSteps = [
  {
    id: "compose",
    label: "Compose C",
    file: "composition-proof.tsx",
    title: "A + B → C",
    rows: [
      ["Own schema", "Preview"],
      ["Components", "Choose + Toggle + Details + Lens"],
      ["Derived interaction", "Selected AND expanded"],
    ],
    note: "Choose, Toggle and Details inherit the note ID. Lens receives its own ID. The query composes shared state without sibling callbacks.",
  },
  {
    id: "card",
    label: "Component A",
    file: "composition-proof.tsx",
    title: "A · Selection",
    rows: [
      ["Traits", "Interactive + Inspectable + Selectable + TargetPresentation"],
      ["Reads", "selected: boolean, pinned: boolean"],
      ["Writer", "Existing selection kernel"],
    ],
    note: "Native button semantics stay in React. bind routes input; read is restricted to the component’s declared traits.",
  },
  {
    id: "details",
    label: "Component B",
    file: "composition-proof.tsx",
    title: "B · Disclosure",
    rows: [
      ["Trait", "Expanded"],
      ["Action", "Disclosure.toggle"],
      ["DOM contract", "Stable panel ID + aria-controls + aria-expanded"],
    ],
    note: "The action family owns expansion. Opening details does not activate selection. The primitives know nothing about Preview.",
  },
  {
    id: "schema",
    label: "Behavior query",
    file: "composition-proof.tsx",
    title: "Intersection → interaction",
    rows: [
      ["Query", "Interactive + TargetPresentation + Expanded"],
      ["Writes", "Preview"],
      ["Tuple inference", "Koota omits tags; record types come from traits"],
    ],
    note: "Real scope-local Koota queries run on affected entities. Writer conflicts and dependency cycles fail at owner creation.",
  },
  {
    id: "ownership",
    label: "Own another identity",
    file: "composition-proof.tsx",
    title: "A component can use several entities",
    rows: [
      ["No child ID", "Inherit the parent identity"],
      ["Explicit child ID", "Use another identity within this owner"],
      ["Nested children", "Inherit Lens identity; share ZoomLevel"],
    ],
    note: "Note uses shared selection/disclosure plus separately keyed zoom state. The same Scale primitive can read that zoom from the map. Entities persist until the owner is disposed.",
  },
  {
    id: "use",
    label: "Use it",
    file: "composition-proof.tsx",
    title: "One owner",
    rows: [
      ["Notebook", "Owns world + systems + cleanup"],
      ["Notebook.Note", "Composed component + stable ID"],
      ["Notebook.Point", "Independent representation, same ID"],
    ],
    note: "Declaration keys become callable components. No .Root or .View. Another Notebook owns isolated state.",
  },
];
if (proposalExamples.length !== proposalSteps.length)
  throw new Error("Proposal steps and examples must match.");
const proposalPanels = proposalSteps
  .map((step, index) => {
    const example = proposalExamples[index].slice(proposalExamples[index].indexOf("\n") + 1);
    const source = render(example).replace(
      '<div class="code-head">tsx</div>',
      `<div class="code-head">${escape(step.file)} · compiled source</div>`,
    );
    return `<div class="proposal-panel" role="tabpanel" id="proposal-${step.id}" aria-labelledby="proposal-tab-${step.id}" data-proposal-panel="${step.id}"${index ? " hidden" : ""} tabindex="0"><div class="proposal-source">${source}</div><aside class="proposal-contract" aria-label="${escape(step.label)} contract"><div class="eyebrow">Composition contract</div><h3>${escape(step.title)}</h3>${index === 0 ? '<div class="proposal-equation" aria-label="Component A plus component B becomes component C"><b>A</b><span>+</span><b>B</b><span>→</span><b>C</b></div><div class="proposal-trace"><div>Choose → TargetPresentation</div><div>Toggle → Expanded</div><div>Note → Preview query</div></div>' : ""}<dl>${step.rows.map(([label, value]) => `<dt>${escape(label)}</dt><dd>${escape(value).replaceAll("\n", "<br>")}</dd>`).join("")}</dl><p>${escape(step.note)}</p></aside></div>`;
  })
  .join("");
const compositionMeasurement = JSON.parse(
  await read("docs/engineering/reports/composition-benchmark.json"),
);
const compositionTimings = render(`## Measured local run

${compositionMeasurement.runtime}; ${compositionMeasurement.measuredRuns} measured runs after ${compositionMeasurement.warmupRuns} warmups. 1,000 entities × 1,000 actions. Same final states and notification totals.

| Variant | Median milliseconds per 1,000 actions |
| --- | --- |
${compositionMeasurement.results.map((result) => `| ${result.variant} | ${result.medianMsPerRun} |`).join("\n")}

Microbenchmark only. Indexed manual events win on raw dispatch speed.`);
const apiProposal = `<section class="api-proposal section" id="composition" aria-labelledby="proposal-title"><div class="proposal-heading"><div><div class="eyebrow">Working proof / 02</div><h2 id="proposal-title">Your components. One composition.</h2><p>A brings selection. B brings disclosure. C inherits both. You write the arrangement.</p></div><span class="proposal-badge">IMPLEMENTED · EXPERIMENTAL</span></div><div class="proposal-tabs" role="tablist" aria-label="Composition code examples">${proposalSteps.map((step, index) => `<button type="button" role="tab" id="proposal-tab-${step.id}" aria-controls="proposal-${step.id}" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}" data-proposal-tab="${step.id}"><span>0${index + 1}</span>${escape(step.label)}</button>`).join("")}</div>${proposalPanels}<div class="proposal-foot"><span><strong>Schema → state types.</strong> No duplicate behavior interfaces.</span><span><strong>Explicit components → inherited requirements.</strong> No magic JSX inference.</span><a href="#composition-live">Try the composition ↘</a></div></section>`;
await writeFile(
  resolve(root, "docs/engineering/reports/composition-compiler.json"),
  JSON.stringify(compilerEvents, null, 2) + "\n",
);
const expectedCompiled = [
  "CollectionContent",
  "MarketSeries",
  "MarketSeriesPlot",
  "MarketSeriesPlotContent",
  "FollowY",
  "MarketShowcase",
  "MarketDemoHost",
  "ViewComponent",
  "Public",
  "Part",
  "CompositionOwner",
  "Proof",
  "PrimitiveExample",
  "ProductShowcase",
];
if (
  compilerEvents.some((event) =>
    ["CompileError", "CompileSkip", "PipelineError"].includes(event.kind),
  ) ||
  expectedCompiled.some(
    (name) =>
      !compilerEvents.some((event) => event.kind === "CompileSuccess" && event.name === name),
  )
) {
  throw new Error(
    "Composition proof must compile its adapter, owner and demo without skips; inspect composition-compiler.json.",
  );
}
const marketSource = await read("packages/charts/market-series.tsx");
const marketExample = marketSource.slice(
  marketSource.indexOf("export const Market ="),
  marketSource.indexOf("function formatTime"),
);
const candleSchemaExample = marketSource.slice(
  marketSource.indexOf("export function candleId"),
  marketSource.indexOf("function presentationWorldStore"),
);
const plotReadoutExample = marketSource.slice(
  marketSource.indexOf("export const Plot ="),
  marketSource.indexOf("export const CandleRow ="),
);
const shortcutSource = await read("tools/ecs-report/market-showcase.tsx");
const shortcutExample = shortcutSource.slice(
  shortcutSource.indexOf("export const CandleShortcut ="),
  shortcutSource.indexOf("export const MarketDemo ="),
);
const marketDemoExample = shortcutSource.slice(
  shortcutSource.indexOf("export const MarketDemo ="),
  shortcutSource.indexOf("function MarketDemoHost"),
);
const marketDemoHostExample = shortcutSource.slice(
  shortcutSource.indexOf("function MarketDemoHost"),
  shortcutSource.indexOf("import { useReportTheme"),
);
const showcaseOwnerStart = shortcutSource.indexOf("  const alternateArrangement =");
const showcaseOwnerEnd = shortcutSource.indexOf("\n\n  return (", showcaseOwnerStart);
const showcaseOwnerExample = shortcutSource.slice(showcaseOwnerStart, showcaseOwnerEnd);
const marketCompositionCode =
  "## The owner authors its default arrangement\n\n```tsx\n" +
  marketDemoExample.trim() +
  "\n```\n\n## Default self-closing use and lifecycle override\n\n```tsx\n" +
  marketDemoHostExample.trim() +
  "\n```\n\n## Hide the plot while keeping the same owner\n\n```tsx\n" +
  showcaseOwnerExample.trim() +
  "\n```";
const marketProofCode = render(
  "## Typed candle identities\n\n```tsx\n" +
    candleSchemaExample +
    "\n```\n\n## Independent chart components\n\n```tsx\n" +
    plotReadoutExample +
    "\n```\n\n## The actual chart composition\n\n```tsx\n" +
    marketExample +
    "\n```\n\n## Add a view. Change no chart primitive.\n\n```tsx\n" +
    shortcutExample +
    "\n```\n\n" +
    marketCompositionCode,
);
const fontLicenses = JSON.stringify(
  await Promise.all(
    ["anton", "inter", "space-grotesk", "ibm-plex-mono"].map(async (name) => ({
      name,
      license: await read(`public/fonts/${name}-LICENSE.txt`),
    })),
  ),
).replaceAll("<", "\\u003c");
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="description" content="Composable Koota behaviors. Shared identity, directed input, typed extensions, demand rendering."><title>Behaviors — One intent. Every surface. | Yacht Club</title><style>${fonts}:root{${vars(light)}}@media(prefers-color-scheme:dark){:root{${vars(dark)}}}${css}</style></head><body>
<header class="masthead"><div class="wrap"><a class="brand" href="#top">Behaviors<span class="brand-by"> by Yacht Club</span></a><nav aria-label="Library"><a href="#composition-live">Play</a><a href="#market">BTC</a><a href="#composition">Compose</a><a href="#api">API</a><a href="#repair-proof">Proof</a></nav></div></header>
<main id="top">${launchHero}<div class="wrap">
${showcaseStory}
<section class="section" id="composition-live"><div class="section-heading"><h2>Shared interaction. Independent state.</h2><span class="eyebrow">component · behavior · compose</span></div><div id="composition-proof"></div><details class="engineering-notes"><summary>What the proof establishes <span>Evidence, comparison and limits</span></summary>${render(await read("tools/ecs-report/composition-evidence.md"))}${compositionTimings}</details></section>
<section class="section" id="market"><div id="market-showcase"></div><p class="section-note">From Yacht Club: the actual Koota + TypeGPU chart, with synthetic candles. Plot, readout and table now use the public component / compose API. Three independent shortcut buttons join the same candle identities without callbacks. GPU animation retains its dedicated presentation world.</p><details class="market-code"><summary>See the compiled chart code</summary>${marketProofCode}</details></section>
${apiProposal}
<section class="section" id="product"><div id="product-showcase"></div></section>
<details class="engineering-notes" id="kernel-examples"><summary>Earlier kernel examples <span>Low-level adapters and diagnostics</span></summary>
<section class="section" id="live"><div class="section-heading"><h2>Add a view. Keep the composition.</h2><span class="eyebrow">Experimental component API / real Koota engine</span></div><p class="section-note">Pin an annotation. Add the map. Change the card layout. Every view keeps the same identity.</p><div id="component-lab"></div><details class="engineering-notes"><summary>How these components compose <span>Working prototype · API under review</span></summary>${componentStory}</details></section>
<section class="section" id="linked-selection"><div class="section-heading"><h2>One target. Three views.</h2><span class="eyebrow">Actual Koota behavior / synthetic targets</span></div><p class="section-note">Hover, focus or select any target. The chart, legend and table share identity—not sibling callbacks. Pinned selection wins; Escape clears it.</p><div class="surface"><div class="linked"><div class="flow-chart" aria-label="Behavior capability chart">
<button class="orange" data-target="selection" aria-pressed="false"><span><b>Selection</b><span>01</span></span></button><button class="violet" data-target="inspection" aria-pressed="false"><span><b>Inspection</b><span>02</span></span></button><button class="acid" data-target="scheduler" aria-pressed="false"><span><b>Scheduler</b><span>03</span></span></button></div><div><div class="binding-labels" aria-label="Linked legend"><button data-target="selection" aria-pressed="false">Selection</button><button data-target="inspection" aria-pressed="false">Inspection</button><button data-target="scheduler" aria-pressed="false">Scheduler</button></div><table class="binding-table"><thead><tr><th scope="col">Shared target</th><th scope="col">Binding</th></tr></thead><tbody><tr><td><button data-target="selection" aria-pressed="false">Selection</button></td><td>TABLE ROW</td></tr><tr><td><button data-target="inspection" aria-pressed="false">Inspection</button></td><td>TABLE ROW</td></tr><tr><td><button data-target="scheduler" aria-pressed="false">Scheduler</button></td><td>TABLE ROW</td></tr></tbody></table></div></div><div class="demo-footer"><span class="mono" id="selection-state" role="status">No target</span><span class="mono">Semantic updates <span id="selection-count">0</span></span><button class="button" id="clear-selection">Clear selection</button></div></div></section>
<section class="section"><div class="section-heading"><h2>Meaning ≠ motion.</h2><span class="eyebrow">Two independent subscription paths</span></div><div class="chart-grid"><article class="surface"><div class="eyebrow">Geometry-driven inspection</div><div class="plot" id="line-plot" tabindex="0" role="img" aria-label="Synthetic line. Hover near the line, touch, or use left and right arrow keys to inspect a sample."><svg viewBox="0 0 1000 300" preserveAspectRatio="none" aria-hidden="true"><path class="grid-line" d="M0 75H1000 M0 150H1000 M0 225H1000 M250 0V300 M500 0V300 M750 0V300"/><path class="series-line" id="inspection-path" d="M0 240L1000 75"/><line class="leader" id="line-leader" x1="0" x2="0" y1="0" y2="0"/><circle id="line-dot" cx="0" cy="240" r="4" visibility="hidden"/></svg><div class="tooltip" id="line-tip" hidden>Sample</div></div><div class="plot-caption"><span id="sample-label" role="status">Hover or touch the line</span><span>Position notifications <span id="position-count">0</span></span></div></article><article class="surface scheduler"><div><div class="eyebrow">Demand scheduler / actual counters</div><h3 style="margin-top:8px">Twenty updates.<br>One scheduled draw.</h3></div><div class="metrics"><div><div class="count" id="request-count">0</div><div class="eyebrow">Invalidations</div></div><div><div class="count" id="draw-count">0</div><div class="eyebrow">Draws</div></div></div><span class="mono" id="scheduler-state" role="status">Settled · no scheduled frame</span><div class="actions"><button id="invalidate" class="button primary">Send 20 updates</button><button id="surface-visibility" class="button" aria-pressed="false">Hide surface</button></div></article></div></section>
${extensionDemo}</details><section class="section" id="api"><div class="section-heading"><h2>Small API. Big coordination.</h2><span class="eyebrow">Public package exports / typechecked examples</span></div><div class="usage-grid">${usage}</div></section>
${repairProof}<details class="engineering-notes" id="audit"><summary>Go deeper: the engineering audit <span>12 chapters · tradeoffs · measurements</span></summary><section class="section"><div class="section-heading"><h2>The code audit.</h2><span class="eyebrow">Strengths, evidence and limits</span></div><div class="report-body"><nav class="toc" aria-label="Audit chapters">${headings.map((heading, index) => `<a href="#chapter-${index}">${escape(heading.replace(/^Best example \d+ — /, ""))}</a>`).join("")}</nav><div><article class="chapter">${render(intro)}</article>${chapters.map((chapter, index) => `<article class="chapter" id="chapter-${index}">${render(chapter)}</article>`).join("")}</div></div></section></details>
<section class="summary-strip" id="roadmap"><p><strong>Give your interface a shared language.</strong> Start with linked targets. Extend with your own traits.</p><a href="#api">Build a behavior →</a></section></div></main><footer><div class="wrap"><span>@yacht-club/behaviors · workspace preview</span><span>Private source package · distribution in progress</span></div></footer><script type="module">${script.replaceAll("</script", "<\\/script")}</script></body></html>`;
await mkdir(resolve(root, "docs/engineering/reports"), { recursive: true });
await writeFile(
  resolve(root, "docs/engineering/reports/ecs-library.html"),
  html.replace(
    "</body>",
    `<script type="application/json" id="font-licenses">${fontLicenses}</script></body>`,
  ),
);
console.log(
  `Report written: ${Buffer.byteLength(html)} bytes. ${headings.length} audit chapters. Embedded fonts and behavior bundle.`,
);
