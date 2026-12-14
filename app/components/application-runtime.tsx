"use client";

// Namespace access avoids vinext’s canary transform rewriting every React import
// in this module; React 19.3 already supplies ViewTransition.
import * as React from "react";
import { PendingFeedbackProvider, PendingSignal } from "../../packages/ui/pending-feedback";
import { useId, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { AppProvider, useAppTheme } from "./app-state";
import * as stylex from "@stylexjs/stylex";
import { lightTheme } from "../../packages/ui/tokens.stylex";
import { RenderCoordinator } from "./render-coordinator";
import { AssistantPanel } from "./assistant-panel";
import { RouteAssistantProvider, useRouteAssistant } from "./route-assistant";
import { ApplicationNavigation } from "./household-shell";
import { MortgageHouseholdSessionProvider } from "./mortgage-household-session";
import { AuthSessionBoundary } from "./auth-session-boundary";

function PersistentAssistant() {
  const pathname = usePathname();
  const registration = useRouteAssistant();
  const excluded =
    pathname.startsWith("/design-preview") ||
    pathname.startsWith("/workshop") ||
    pathname === "/sign-in" ||
    pathname === "/join";

  if (excluded) return null;
  return (
    <AssistantPanel
      help={registration.help}
      available={registration.available}
      routeKey={pathname}
    />
  );
}

function RuntimeFrame({ children }: { children: ReactNode }) {
  const { theme } = useAppTheme();
  const pathname = usePathname();
  const runtimeId = useId();
  const showNavigation =
    pathname !== "/sign-in" &&
    pathname !== "/join" &&
    !pathname.startsWith("/setup") &&
    !pathname.startsWith("/design-preview") &&
    !pathname.startsWith("/workshop");

  return (
    <div
      {...stylex.props(theme === "light" && lightTheme)}
      data-theme={theme}
      data-application-runtime
      data-runtime-instance={runtimeId}
    >
      <PendingFeedbackProvider>
        <AuthSessionBoundary />
        {showNavigation ? (
          <React.ViewTransition name="yacht-mobile-navigation">
            <ApplicationNavigation />
          </React.ViewTransition>
        ) : null}
        <React.ViewTransition name="yacht-route" default="yc-route">
          <div data-route-content>
            <React.Suspense fallback={<PendingSignal />}>{children}</React.Suspense>
          </div>
        </React.ViewTransition>
        <PersistentAssistant />
      </PendingFeedbackProvider>
    </div>
  );
}

export function ApplicationRuntime({ children }: { children: ReactNode }) {
  return (
    <AppProvider>
      <MortgageHouseholdSessionProvider>
        <RenderCoordinator>
          <RouteAssistantProvider registration={{ available: false }}>
            <RuntimeFrame>{children}</RuntimeFrame>
          </RouteAssistantProvider>
        </RenderCoordinator>
      </MortgageHouseholdSessionProvider>
    </AppProvider>
  );
}
