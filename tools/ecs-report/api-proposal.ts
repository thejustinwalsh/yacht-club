import "./api-proposal.css";

// Code explorer only. Proposed examples are displayed, never evaluated.
const explorer = document.querySelector("#composition");
if (explorer) {
  const tabs = Array.from(explorer.querySelectorAll<HTMLButtonElement>("[data-proposal-tab]"));
  const panels = Array.from(explorer.querySelectorAll<HTMLElement>("[data-proposal-panel]"));
  const lifetime = new AbortController();
  function select(tab: HTMLButtonElement) {
    for (const candidate of tabs) {
      const active = candidate === tab;
      candidate.setAttribute("aria-selected", String(active));
      candidate.tabIndex = active ? 0 : -1;
    }
    for (const panel of panels)
      panel.hidden = panel.dataset.proposalPanel !== tab.dataset.proposalTab;
  }
  for (const tab of tabs) {
    tab.addEventListener("click", () => select(tab), { signal: lifetime.signal });
    tab.addEventListener(
      "keydown",
      (event) => {
        const index = tabs.indexOf(tab);
        let next: number;
        switch (event.key) {
          case "ArrowRight":
            next = (index + 1) % tabs.length;
            break;
          case "ArrowLeft":
            next = (index + tabs.length - 1) % tabs.length;
            break;
          case "Home":
            next = 0;
            break;
          case "End":
            next = tabs.length - 1;
            break;
          default:
            return;
        }
        event.preventDefault();
        const target = tabs[next];
        if (target) {
          select(target);
          target.focus();
        }
      },
      { signal: lifetime.signal },
    );
  }
  window.addEventListener("pagehide", () => lifetime.abort(), { once: true });
}
