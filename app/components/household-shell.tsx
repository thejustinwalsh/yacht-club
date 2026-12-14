"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as stylex from "@stylexjs/stylex";
import { tokens, lightTheme } from "../../packages/ui/tokens.stylex";
import { useAppTheme } from "./app-state";
import { Reveal } from "../../packages/ui/page-reveal";
import { Icon } from "./icons";
import { useMortgageHouseholdSession } from "./mortgage-household-session";
import { loadPatchPlanningReviewCount, patchPlanningChangedEvent } from "./patch-planning-client";
const routes = [
  { href: "/plan", label: "Plan", icon: "overview" },
  { href: "/budget", label: "Budget", icon: "flow" },
  { href: "/investments", label: "Investments", shortLabel: "Investing", icon: "investmentChart" },
  { href: "/mortgages", label: "Mortgage", icon: "key" },
  {
    href: "/paycheck-reviews",
    label: "Reviews",
    shortLabel: "Reviews",
    icon: "clipboardCheck",
  },
  {
    href: "/accounts",
    label: "Accounts",
    shortLabel: "Accounts",
    icon: "wallet",
  },
  { href: "/setup", label: "Setup", icon: "sliders" },
] as const;
const s = stylex.create({
  headingRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: tokens.space4,
  },
  headingDetail: {
    flex: "0 1 32rem",
    minWidth: 0,
  },
  beforeTitle: { marginBlockEnd: tokens.space2 },
  page: {
    minHeight: "100dvh",
    backgroundColor: tokens.colorCanvas,
    color: tokens.colorText,
    fontFamily: tokens.fontUi,
    padding: "clamp(20px,4vw,56px)",
    paddingInlineStart: {
      default: "clamp(20px,4vw,56px)",
      "@media (min-width: 900px) and (max-width: 1279px)": "calc(104px + clamp(24px,4vw,48px))",
      "@media (min-width: 1280px)": "calc(216px + clamp(24px,4vw,64px))",
    },
    paddingBottom: "calc(100px + env(safe-area-inset-bottom))",
  },
  content: {
    maxWidth: 1240,
    marginInline: "auto",
    display: "grid",
    gap: tokens.space6,
  },
  rail: {
    position: "fixed",
    zIndex: 40,
    color: tokens.colorText,
    fontFamily: tokens.fontUi,
    backgroundColor: tokens.colorCanvas,
    borderColor: tokens.colorBorder,
    bottom: { default: 0, "@media (min-width: 900px)": "auto" },
    top: { default: "auto", "@media (min-width: 900px)": 0 },
    left: 0,
    width: {
      default: "100%",
      "@media (min-width: 900px) and (max-width: 1279px)": 104,
      "@media (min-width: 1280px)": 216,
    },
    height: { default: "auto", "@media (min-width: 900px)": "100dvh" },
    padding: {
      default:
        "6px max(4px, env(safe-area-inset-right)) calc(6px + env(safe-area-inset-bottom)) max(4px, env(safe-area-inset-left))",
      "@media (min-width: 900px) and (max-width: 1279px)": "24px 8px",
      "@media (min-width: 1280px)": "32px 16px",
    },
    borderTopStyle: { default: "solid", "@media (min-width: 900px)": "none" },
    borderTopWidth: 1,
    borderRightStyle: { default: "none", "@media (min-width: 900px)": "solid" },
    borderRightWidth: 1,
  },
  brand: {
    display: { default: "none", "@media (min-width: 1280px)": "block" },
    fontFamily: tokens.fontHeading,
    fontSize: 25,
    letterSpacing: "-0.07em",
    fontWeight: 700,
    padding: "0 12px 40px",
    color: tokens.colorText,
    textDecoration: "none",
  },
  links: {
    display: "flex",
    flexDirection: { default: "row", "@media (min-width: 900px)": "column" },
    gap: { default: 2, "@media (min-width: 900px)": 8 },
    justifyContent: {
      default: "space-around",
      "@media (min-width: 900px)": "start",
    },
  },
  link: {
    display: "flex",
    alignItems: "center",
    gap: { default: 4, "@media (min-width: 1280px)": 12 },
    flexDirection: { default: "column", "@media (min-width: 1280px)": "row" },
    justifyContent: {
      default: "center",
      "@media (min-width: 1280px)": "start",
    },
    flex: { default: "1 1 0", "@media (min-width: 900px)": "0 0 auto" },
    minWidth: 0,
    minHeight: 44,
    padding: { default: "8px 2px", "@media (min-width: 1280px)": "12px 12px 12px 20px" },
    borderRadius: tokens.radiusSm,
    color: tokens.colorTextMuted,
    textDecoration: "none",
    fontSize: {
      default: 10,
      "@media (min-width: 640px) and (max-width: 1279px)": 12,
      "@media (min-width: 1280px)": 13,
    },
    textAlign: "center",
    fontWeight: 600,
    backgroundColor: {
      default: "transparent",
      ":hover": tokens.colorSurfaceRaised,
    },
    outlineOffset: 3,
    position: "relative",
  },
  fullLabel: {
    display: { default: "none", "@media (min-width: 1280px)": "inline" },
  },
  shortLabel: {
    display: { default: "block", "@media (min-width: 1280px)": "none" },
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  routeLabel: {
    alignItems: "center",
    display: "inline-flex",
    gap: tokens.space1,
    minWidth: 0,
    maxWidth: "100%",
  },
  badge: {
    position: { default: "absolute", "@media (min-width: 1280px)": "static" },
    insetBlockStart: { default: 2, "@media (min-width: 1280px)": "auto" },
    insetInlineEnd: { default: 2, "@media (min-width: 1280px)": "auto" },
    pointerEvents: "none",
    alignItems: "center",
    backgroundColor: tokens.colorAccent,
    borderRadius: tokens.radiusPill,
    color: tokens.colorPrimaryText,
    display: "inline-flex",
    fontFamily: tokens.fontMono,
    fontSize: "0.62rem",
    fontVariantNumeric: "tabular-nums",
    height: 18,
    justifyContent: "center",
    lineHeight: 1,
    minWidth: 18,
    paddingInline: 4,
  },
  active: {
    color: tokens.colorText,
    backgroundColor: tokens.colorSurfaceRaised,
  },
  activeMarker: {
    display: { default: "none", "@media (min-width: 900px)": "block" },
    position: "absolute",
    insetBlock: 8,
    insetInlineStart: 8,
    width: 3,
    backgroundColor: tokens.colorAccent,
  },
  title: {
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(2rem,5vw,3.25rem)",
    lineHeight: 1.05,
    letterSpacing: "-0.045em",
    margin: 0,
  },
  body: { display: "grid", gap: tokens.space5, minWidth: 0 },
});
/** App-owned navigation stays outside the route transition snapshot. */
export function ApplicationNavigation() {
  const pathname = usePathname();
  const { theme } = useAppTheme();
  const mortgageSession = useMortgageHouseholdSession();
  const [planRequestCount, setPlanRequestCount] = useState<number | null>(null);
  const countRequestInFlight = useRef(false);
  const refreshPlanRequestCount = useCallback(async () => {
    if (document.visibilityState !== "visible" || countRequestInFlight.current) return;
    countRequestInFlight.current = true;
    try {
      setPlanRequestCount(await loadPatchPlanningReviewCount());
    } catch {
      setPlanRequestCount(null);
    } finally {
      countRequestInFlight.current = false;
    }
  }, []);
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | undefined;
    const stop = () => {
      if (interval !== undefined) clearInterval(interval);
      interval = undefined;
    };
    const onVisible = () => {
      stop();
      if (document.visibilityState === "visible") {
        void refreshPlanRequestCount();
        interval = setInterval(() => void refreshPlanRequestCount(), 60_000);
      }
    };
    const onPlanningChange = () => {
      if (document.visibilityState === "visible") void refreshPlanRequestCount();
    };
    onVisible();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(patchPlanningChangedEvent, onPlanningChange);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(patchPlanningChangedEvent, onPlanningChange);
    };
  }, [refreshPlanRequestCount]);
  return (
    <aside
      {...stylex.props(s.rail, theme === "light" && lightTheme)}
      data-app-navigation
      data-theme={theme}
    >
      <Link href="/plan" {...stylex.props(s.brand)}>
        Yacht Club.
      </Link>
      <nav {...stylex.props(s.links)} aria-label="Household">
        {routes.map((route) => {
          const isReviews = route.href === "/paycheck-reviews";
          const actionableRequests = isReviews ? planRequestCount : null;
          const href = actionableRequests && actionableRequests > 0 ? "/plan-requests" : route.href;
          const isActive =
            (route.href === "/accounts" && pathname === "/spending") ||
            pathname === href ||
            (isReviews &&
              ["/paycheck-reviews", "/month-end-reviews", "/plan-requests"].includes(pathname));
          return (
            <Link
              key={route.href}
              href={href}
              aria-label={
                actionableRequests && actionableRequests > 0
                  ? `${route.label}, ${actionableRequests} pending plan ${actionableRequests === 1 ? "request" : "requests"}. Opens plan requests.`
                  : route.label
              }
              aria-current={isActive ? "page" : undefined}
              onPointerEnter={
                route.href === "/mortgages" ? () => void mortgageSession?.prefetch?.() : undefined
              }
              onFocus={
                route.href === "/mortgages" ? () => void mortgageSession?.prefetch?.() : undefined
              }
              {...stylex.props(s.link, isActive && s.active)}
            >
              {isActive ? <span {...stylex.props(s.activeMarker)} aria-hidden="true" /> : null}
              <Icon name={route.icon} size={18} />
              <span {...stylex.props(s.routeLabel)}>
                <span {...stylex.props(s.fullLabel)}>{route.label}</span>
                <span {...stylex.props(s.shortLabel)}>
                  {"shortLabel" in route ? route.shortLabel : route.label}
                </span>
                {actionableRequests && actionableRequests > 0 ? (
                  <span {...stylex.props(s.badge)} aria-hidden="true">
                    {actionableRequests > 99 ? "99+" : actionableRequests}
                  </span>
                ) : null}
              </span>
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
export function HouseholdShell({
  title,
  header,
  beforeTitle,
  children,
}: {
  title: string;
  header?: ReactNode;
  beforeTitle?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}) {
  const { theme } = useAppTheme();
  return (
    <main {...stylex.props(s.page, theme === "light" && lightTheme)} data-theme={theme}>
      <div {...stylex.props(s.content)}>
        <Reveal stage={0}>
          {beforeTitle ? <div {...stylex.props(s.beforeTitle)}>{beforeTitle}</div> : null}
          <div {...stylex.props(s.headingRow)}>
            <h1 {...stylex.props(s.title)}>{title}</h1>
            {header && <div {...stylex.props(s.headingDetail)}>{header}</div>}
          </div>
        </Reveal>
        <div {...stylex.props(s.body)} data-page-composition>
          {children}
        </div>
      </div>
    </main>
  );
}
