import type { CSSProperties } from "react";
export function Icon({
  name,
  size = 20,
  style,
}: {
  name: string;
  size?: number;
  style?: CSSProperties;
}) {
  const paths: Record<string, string> = {
    overview: "M3 10 12 3 21 10M5 9v12h5v-7h4v7h5V9",
    flow: "M4 5h5v14H4zM15 3h5v6h-5zM15 15h5v6h-5zM9 8h3l3-2M9 16h3l3 2",
    investmentChart: "M4 20V5m0 15h16M7 16l4-5 3 2 6-8m-4 0h4v4",
    key: "M14 10a5 5 0 1 1-10 0 5 5 0 0 1 10 0Zm0 0h7m-3 0v3m-3-3v2",
    clipboardCheck: "M9 5H6v16h12V5h-3M9 5a3 3 0 0 1 6 0v2H9V5Zm0 10 2 2 4-4",
    wallet:
      "M4 6h15a2 2 0 0 1 2 2v12H5a2 2 0 0 1-2-2V6Zm0 0 13-3v3m4 6h-6a2 2 0 0 0 0 4h6m-5-2h.01",
    sliders: "M4 6h8m4 0h4M4 12h3m4 0h9M4 18h10m4 0h2m-6-2v4m-7-10v4m8-10v4",
    arrow: "M5 12h14m-6-6 6 6-6 6",
    check: "m5 12 4 4L19 6",
    sun: "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
    grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
    anchor: "M12 8v13M4 12H1c0 5 5 9 11 9s11-4 11-9h-3M8 10h8M15 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
    close: "m5 5 14 14M5 19 19 5",
    info: "M12 11v6m0-10v1M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0",
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style}
    >
      <path d={paths[name] || paths.info} />
    </svg>
  );
}
