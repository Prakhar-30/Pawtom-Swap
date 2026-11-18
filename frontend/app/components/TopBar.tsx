import { useEffect, useState } from "react";
import { Link, NavLink } from "react-router";
import { usePool, useNow } from "../lib/usePool";
import { PawGlyph } from "./PawGlyph";

const NAV = [
  { to: "/swap", label: "Swap" },
  { to: "/dashboard", label: "Dashboard" },
  { to: "/analytics", label: "Analytics" },
  { to: "/docs", label: "Docs" },
];

function useTheme() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  useEffect(() => {
    setTheme((document.documentElement.dataset.theme as "light" | "dark") ?? "light");
  }, []);
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    const apply = () => {
      document.documentElement.dataset.theme = next;
      try {
        localStorage.setItem("pawtom-theme", next);
      } catch {
        /* private mode: the choice lasts for this page */
      }
      setTheme(next);
    };
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (doc.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) doc.startViewTransition(apply);
    else apply();
  };
  return { theme, toggle };
}

function NetworkPill() {
  const { data, dataUpdatedAt, isError } = usePool();
  const now = useNow();
  const age = dataUpdatedAt ? Math.max(0, now - Math.floor(dataUpdatedAt / 1000)) : null;
  const stale = isError || (age !== null && age > 20);
  return (
    <div className="network-pill" data-stale={stale || undefined} title="Data read from the public Unichain Sepolia RPC">
      <span className="network-dot" aria-hidden />
      <span className="network-text">
        <span>Unichain Sepolia</span>
        <span className="num network-age">
          {data ? (stale ? `data ${age} s old` : `block ${data.block.toString()}`) : "connecting"}
        </span>
      </span>
    </div>
  );
}

export function TopBar() {
  const { theme, toggle } = useTheme();
  return (
    <header className="topbar">
      <Link to="/" className="brand" aria-label="Pawtom home">
        <PawGlyph size={24} />
        <span className="wordmark">Pawtom</span>
      </Link>
      <nav className="topnav" aria-label="Main">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} viewTransition className="topnav-link">
            {n.label}
          </NavLink>
        ))}
      </nav>
      <div className="topbar-right">
        <NetworkPill />
        <button type="button" className="icon-btn" onClick={toggle} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}>
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
            {theme === "dark" ? (
              <path d="M12 4V2M12 22v-2M4 12H2m20 0h-2M6.3 6.3 4.9 4.9m14.2 14.2-1.4-1.4M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
            ) : (
              <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
            )}
          </svg>
        </button>
        <Link to="/swap" className="btn btn-primary btn-sm">
          Launch app
        </Link>
      </div>
    </header>
  );
}
