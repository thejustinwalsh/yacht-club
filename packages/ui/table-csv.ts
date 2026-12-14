/** RFC 4180 rows, with spreadsheet formulas treated as literal cell text. */
export function tableRowsToCsv(rows: readonly (readonly string[])[]): string {
  return (
    rows
      .map((row) =>
        row
          .map((value) => {
            const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim());
            const safe = !numeric && /^[\s\u0000-\u001f]*[=+@-]/.test(value) ? `'${value}` : value;
            return `"${safe.replaceAll('"', '""')}"`;
          })
          .join(","),
      )
      .join("\r\n") + "\r\n"
  );
}
