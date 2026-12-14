import { useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { lightTheme } from "../../packages/ui/tokens.stylex";
import { BehaviorDisclosure } from "../../packages/ui/behavior-disclosure";
import { useReportTheme } from "./use-report-theme";

/** Exact composition used by Approved agents, with an independent synthetic fixture. */
export function ProductShowcase() {
  const [loads, setLoads] = useState(0);
  const [checks, setChecks] = useState(0);
  const theme = useReportTheme();
  return (
    <article
      className={["product-showcase", stylex.props(theme === "light" && lightTheme).className]
        .filter(Boolean)
        .join(" ")}
      aria-labelledby="product-showcase-title"
    >
      <div>
        <span className="eyebrow">In Yacht Club / shared component</span>
        <h3 id="product-showcase-title">Ship the composition.</h3>
        <p>The app’s token disclosure, with synthetic content here.</p>
      </div>
      <BehaviorDisclosure>
        <BehaviorDisclosure.Disclosure
          id="sample-inventory"
          disabled={false}
          label="Manage sample tokens"
          expandedLabel="Hide sample tokens"
          onExpand={() => setLoads((count) => count + 1)}
          className="product-disclosure"
          triggerClassName="product-disclosure-trigger"
          panelClassName="product-disclosure-panel"
        >
          <div className="product-inventory-item">
            <div>
              <strong>Local reviewer</strong>
              <span>Read only · synthetic</span>
            </div>
            <button
              type="button"
              className="button"
              onClick={() => setChecks((count) => count + 1)}
            >
              Check sample
            </button>
          </div>
          <output aria-label="Sample checks">{checks} checks</output>
        </BehaviorDisclosure.Disclosure>
      </BehaviorDisclosure>
      <output className="product-open-count" aria-label="Inventory opens">
        {loads} opens
      </output>
    </article>
  );
}
