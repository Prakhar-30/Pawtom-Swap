import "@fontsource-variable/schibsted-grotesk";
import "@fontsource-variable/jetbrains-mono";
import "./styles/base.css";
import "./styles/shell.css";
import "./styles/wallet.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type CSSProperties, type ReactNode } from "react";
import { Links, Meta, Outlet, Scripts, ScrollRestoration, isRouteErrorResponse, useLocation } from "react-router";
import type { Route } from "./+types/root";
import * as Tooltip from "@radix-ui/react-tooltip";
import { Toaster } from "sonner";
import { toastIcons } from "./lib/notify";
import { GlobalTxLoader } from "./components/tx/GlobalTxLoader";
import { TopBar } from "./components/TopBar";
import { WalletProviders } from "./components/wallet/Providers";
import { ChainBar } from "./components/wallet/AccountButton";
import { NotFound } from "./components/NotFound";
import { Companion } from "./components/companion/Companion";
import { useNavDirection } from "./lib/navDirection";
import { LandingHeader } from "./components/LandingHeader";
import { CommandProvider } from "./components/CommandMenu";
import { MobileTabBar } from "./components/MobileTabBar";
import { SiteFooter } from "./components/SiteFooter";

// Applied before first paint, in the pre-rendered HTML: stored choice, else the OS preference. No flash.
const THEME_SCRIPT = `document.documentElement.classList.add("js");if(!document.startViewTransition)document.documentElement.classList.add("no-vt");try{var t=localStorage.getItem("pawtom-theme");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){}`;

export const links: Route.LinksFunction = () => [
  { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
  // Home-screen icons are tiles (iOS and Android draw on an opaque square or circle), made from the same mark.
  { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
  { rel: "manifest", href: "/manifest.webmanifest" },
];

export const meta: Route.MetaFunction = () => [
  { title: "Pawtom: swaps pay for how far they move the price" },
  {
    name: "description",
    content:
      "A Uniswap v4 hook. Swaps near the last measured price pay the LP fee; moves away pay LPs. Live on Unichain Sepolia.",
  },
  // Sharing: the same promise, with a card made from the brand mark.
  { property: "og:type", content: "website" },
  { property: "og:site_name", content: "Pawtom" },
  { property: "og:title", content: "Pawtom: swaps pay for how far they move the price" },
  { property: "og:description", content: "A Uniswap v4 hook. Moves away from the measured price pay LPs, in the same swap. Live on Unichain Sepolia." },
  { property: "og:image", content: "https://pawtom-swap.vercel.app/og.png" },
  { property: "og:image:width", content: "1200" },
  { property: "og:image:height", content: "630" },
  { property: "og:image:alt", content: "Pawtom: swaps pay for how far they move the price." },
  { name: "twitter:card", content: "summary_large_image" },
];

export function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#f0f2f5" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#1b1f27" media="(prefers-color-scheme: dark)" />
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: true, retry: 2 } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <WalletProviders>
        <Tooltip.Provider>
        <CommandProvider>
          <AppChrome />
        </CommandProvider>
        </Tooltip.Provider>
        {/* Toasts in our own style (lib/notify): the loader's glass and marks, body type, one action at most. */}
        <Toaster
          position="bottom-center"
          icons={toastIcons}
          style={{ "--width": "420px" } as CSSProperties}
          gap={8}
          toastOptions={{
            unstyled: true,
            classNames: {
              toast: "toast",
              icon: "toast-icon",
              content: "toast-content",
              title: "toast-title",
              description: "toast-desc",
              actionButton: "toast-action",
              cancelButton: "toast-cancel",
            },
          }}
        />
        <GlobalTxLoader />
      </WalletProviders>
    </QueryClientProvider>
  );
}

/** Docs are a separate area with their own header; the app's top bar and tab bar stay out of it. */
function AppChrome() {
  const { pathname } = useLocation();
  useNavDirection();
  // Three areas, three shells: the landing (a front door with its own header), the docs (their own header), and
  // the app (top bar, network bar, phone tab bar).
  const docs = pathname === "/docs" || pathname.startsWith("/docs/");
  const landing = pathname === "/";
  const app = !docs && !landing;
  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      {landing ? <LandingHeader /> : null}
      {app ? <TopBar /> : null}
      {app ? <ChainBar /> : null}
      <Outlet />
      <SiteFooter withTabBar={app} />
      {app ? <MobileTabBar /> : null}
      {/* One companion for the landing and the app, kept mounted across both so it follows you between them. */}
      {docs ? null : <Companion shell={landing ? "landing" : "app"} />}
    </>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  return <NotFound crashed={!notFound} />;
}
