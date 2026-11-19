import "../styles/tabbar.css";

import { useCallback, useEffect, useState } from "react";
import { NavLink } from "react-router";
import { Drawer } from "vaul";
import { useTheme } from "../lib/theme";
import { useCommandMenu } from "./CommandMenu";

const Icon = ({ d }: { d: string }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden>
    <path d={d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const TABS = [
  { to: "/swap", label: "Swap", d: "M7 4v16m0 0-4-4m4 4 4-4M17 20V4m0 0-4 4m4-4 4 4" },
  { to: "/dashboard", label: "Dashboard", d: "M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z" },
  { to: "/analytics", label: "Analytics", d: "M4 20V10m6 10V4m6 16v-7m4 7H3" },
];

/** Predictive back: an open sheet owns one history entry, so the back gesture closes the sheet, not the page. */
function useBackCloses(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    history.pushState({ sheet: true }, "");
    const onPop = () => close();
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      if (history.state?.sheet) history.back();
    };
  }, [open, close]);
}

export function MobileTabBar() {
  const [more, setMore] = useState(false);
  const close = useCallback(() => setMore(false), []); // stable, or the history effect would re-run every render
  useBackCloses(more, close);
  const { theme, toggle } = useTheme();
  const { open: openSearch } = useCommandMenu();

  return (
    <>
      <nav className="tabbar" aria-label="Main">
        {TABS.map((t) => (
          <NavLink key={t.to} to={t.to} viewTransition className="tab-link">
            <Icon d={t.d} />
            <span>{t.label}</span>
          </NavLink>
        ))}
        <button type="button" className="tab-link" onClick={() => setMore(true)} aria-haspopup="dialog" aria-expanded={more}>
          <Icon d="M5 12h.01M12 12h.01M19 12h.01" />
          <span>More</span>
        </button>
      </nav>
      <Drawer.Root open={more} onOpenChange={(o) => !o && close()}>
        <Drawer.Portal>
          <Drawer.Overlay className="tab-overlay" />
          <Drawer.Content className="tab-sheet" aria-describedby={undefined}>
            <div className="tab-grip" aria-hidden />
            <Drawer.Title className="tab-sheet-title">More</Drawer.Title>
            <div className="tab-sheet-list">
              <NavLink to="/docs" className="tab-sheet-item" onClick={close} viewTransition>
                Docs
              </NavLink>
              <button
                type="button"
                className="tab-sheet-item"
                onClick={() => {
                  close();
                  setTimeout(openSearch, 250);
                }}
              >
                Search and commands
              </button>
              <button type="button" className="tab-sheet-item" onClick={toggle}>
                {theme === "dark" ? "Light theme" : "Dark theme"}
              </button>
              <NavLink to="/" className="tab-sheet-item" onClick={close} viewTransition>
                Home
              </NavLink>
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </>
  );
}
