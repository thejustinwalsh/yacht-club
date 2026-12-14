"use client";
import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import { IconButton } from "./button";
import { tokens } from "./tokens.stylex";
import { tableRowsToCsv } from "./table-csv";

export const dataTableStyles = stylex.create({
  table: {
    width: "100%",
    borderCollapse: "collapse",
    fontVariantNumeric: "tabular-nums",
    fontSize: "0.8125rem",
    lineHeight: 1.5,
  },
  caption: {
    textAlign: "start",
    paddingBlock: tokens.space3,
    color: tokens.colorTextMuted,
  },
  cell: {
    paddingBlock: tokens.space3,
    paddingInline: tokens.space3,
    borderBottom: `1px solid ${tokens.colorBorder}`,
    textAlign: "end",
    whiteSpace: "nowrap",
  },
  rowLabel: { textAlign: "start", fontWeight: 500 },
  header: {
    position: "sticky",
    top: 0,
    backgroundColor: tokens.colorSurface,
    color: tokens.colorTextMuted,
    fontWeight: 600,
  },
});

const styles = stylex.create({
  root: { minWidth: 0 },
  disclosure: {
    color: tokens.colorTextMuted,
    fontFamily: "inherit",
    fontSize: "inherit",
    fontWeight: "inherit",
    minWidth: 0,
    width: "100%",
  },
  summary: {
    cursor: "pointer",
    minHeight: 44,
    paddingBlock: tokens.space3,
    color: tokens.colorText,
  },
  body: {
    paddingBlock: tokens.space3,
    borderTop: `1px solid ${tokens.colorBorder}`,
  },
  head: { position: "sticky", top: 0, zIndex: 2, backgroundColor: tokens.colorSurface },
  actions: {
    position: "sticky",
    right: 0,
    backgroundColor: tokens.colorSurface,
    minWidth: 96,
    padding: 0,
    borderBottom: `1px solid ${tokens.colorBorder}`,
  },
  tools: { display: "flex", justifyContent: "flex-end", alignItems: "center" },
  scroll: { overflow: "auto", maxWidth: "100%", maxHeight: "24rem", position: "relative" },
  status: { position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)" },
});

/** Adds consistent data actions while preserving the caller's semantic table. */
export type DataTableCsvData = Readonly<{
  headers: readonly string[];
  rows: readonly (readonly string[])[];
  fileName: string;
}>;

export function DataTableControl({
  children,
  csvData,
}: {
  children: ReactNode;
  csvData?: DataTableCsvData;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState("");
  const read = () => {
    if (csvData)
      return {
        csv: tableRowsToCsv([csvData.headers, ...csvData.rows]),
        title: csvData.fileName,
      };
    const table = container.current?.querySelector("table");
    if (!table) throw new Error("Table data is unavailable.");
    const rows = Array.from(table.rows, (row) =>
      Array.from(row.cells)
        .filter((cell) => !cell.hasAttribute("data-table-actions"))
        .map((cell) => cell.textContent?.trim() ?? ""),
    );
    return {
      csv: tableRowsToCsv(rows),
      title: table.caption?.textContent?.trim() || "chart-data",
    };
  };
  const copy = async () => {
    try {
      const { csv } = read();
      await navigator.clipboard.writeText(csv);
      setStatus("CSV copied.");
    } catch {
      setStatus("Could not copy. You can export the CSV instead.");
    }
  };
  const download = () => {
    try {
      const { csv, title } = read();
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${
        title
          .replace(/[^a-zA-Z0-9 _-]/g, "")
          .trim()
          .slice(0, 80) || "chart-data"
      }.csv`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus("CSV exported.");
    } catch {
      setStatus("Could not export this table. Try again.");
    }
  };
  return (
    <TableActions.Provider value={{ copy, download }}>
      <div {...stylex.props(styles.root)}>
        <span role="status" {...stylex.props(styles.status)}>
          {status}
        </span>
        <div
          ref={container}
          {...stylex.props(styles.scroll)}
          tabIndex={0}
          role="region"
          aria-label="Table data"
        >
          {children}
        </div>
      </div>
    </TableActions.Provider>
  );
}

const TableActions = createContext<{ copy: () => void; download: () => void } | null>(null);

/** Column labels and CSV actions share one sticky header in the table scrollport. */
export function DataTableHeader({ children }: { children: ReactNode }) {
  const actions = useContext(TableActions);
  return (
    <thead {...stylex.props(styles.head)}>
      <tr>
        {children}
        {actions ? (
          <th
            data-table-actions=""
            scope="col"
            aria-label="Table actions"
            {...stylex.props(styles.actions)}
          >
            <div {...stylex.props(styles.tools)}>
              <IconButton label="Copy CSV" title="Copy CSV" onClick={actions.copy}>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  aria-hidden="true"
                >
                  <rect x="8" y="8" width="12" height="13" rx="2" />
                  <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" />
                </svg>
              </IconButton>
              <IconButton label="Export CSV" title="Export CSV" onClick={actions.download}>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 3v12m-4-4 4 4 4-4M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" />
                </svg>
              </IconButton>
            </div>
          </th>
        ) : null}
      </tr>
    </thead>
  );
}

export function DataTableDisclosure({
  children,
  label = "View data",
}: {
  children: ReactNode;
  label?: string;
}) {
  return (
    <details {...stylex.props(styles.disclosure)}>
      <summary {...stylex.props(styles.summary)}>{label}</summary>
      <div {...stylex.props(styles.body)}>
        <DataTableControl>{children}</DataTableControl>
      </div>
    </details>
  );
}
