"use client";

import { createContext, use, useEffect, useState, type ReactNode } from "react";
import type { AssistantHelp } from "./assistant-panel";

export type RouteAssistantRegistration = {
  help?: AssistantHelp;
  available: boolean;
};

const RouteAssistantContext = createContext<{
  registration: RouteAssistantRegistration;
  setRegistration: (registration: RouteAssistantRegistration) => void;
}>({
  registration: { available: false },
  setRegistration: () => undefined,
});

export function RouteAssistantProvider({
  children,
  registration,
}: {
  children: ReactNode;
  registration: RouteAssistantRegistration;
}) {
  const [current, setCurrent] = useState(registration);
  return (
    <RouteAssistantContext
      value={{ registration: current, setRegistration: setCurrent }}
    >
      {children}
    </RouteAssistantContext>
  );
}

export function RouteAssistant({
  help,
  available = true,
}: {
  help?: AssistantHelp;
  available?: boolean;
}) {
  const { setRegistration } = use(RouteAssistantContext);
  useEffect(() => {
    setRegistration({ help, available });
    return () => setRegistration({ available: false });
  }, [available, help, setRegistration]);
  return null;
}

export function useRouteAssistant() {
  return use(RouteAssistantContext).registration;
}

export const useRouteAssistantRegistration = useRouteAssistant;
