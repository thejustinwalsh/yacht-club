import type { ReactNode } from "react";
import "./global.css";
import { StylexDevRuntime } from "./components/stylex-dev-runtime";
import { ApplicationRuntime } from "./components/application-runtime";
import { PwaRegistration } from "./components/pwa-registration";
export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};
export const metadata = {
  title: "Yacht Club",
  description: "A clearer view of your next financial decision.",
};
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" href="/icons/yacht-club-192.png" />
        <meta name="theme-color" content="#F4F1E9" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#111014" media="(prefers-color-scheme: dark)" />
        {import.meta.env.DEV && <link rel="stylesheet" href="/virtual:stylex.css" />}
        <link
          rel="preload"
          href="/fonts/inter-latin-wght-normal.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/anton-latin-400-normal.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/space-grotesk-latin-wght-normal.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/ibm-plex-mono-latin-400-normal.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body>
        {import.meta.env.DEV ? <StylexDevRuntime /> : null}
        <ApplicationRuntime>{children}</ApplicationRuntime>
        <PwaRegistration />
      </body>
    </html>
  );
}
