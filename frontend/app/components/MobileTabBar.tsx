import "../styles/tabbar.css";

import { NavLink } from "react-router";

const Icon = ({ d }: { d: string }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
    <path d={d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// One icon family: 24 px grid, 1.8 stroke, round caps and joins.
const TABS = [
  { to: "/swap", label: "Swap", d: "M7 4v16m0 0-4-4m4 4 4-4M17 20V4m0 0-4 4m4-4 4 4" },
  { to: "/pool", label: "Pool", d: "M12 3c3.5 4.2 6 7.4 6 10.5a6 6 0 0 1-12 0C6 10.4 8.5 7.2 12 3Z" },
  { to: "/portfolio", label: "Portfolio", d: "M4 7h16v12H4zM9 7V5h6v2M4 12h16" },
  { to: "/analytics", label: "Analytics", d: "M4 20V10m6 10V4m6 16v-7m4 7H3" },
];

/** Phones: the four app destinations, always one tap away, above the home indicator. */
export function MobileTabBar() {
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map((t) => (
        <NavLink key={t.to} to={t.to} viewTransition className="tab-link">
          {({ isActive }) => (
            <>
              {/* one pill behind the active icon, shared across pages: it glides to the new tab */}
              {isActive ? <span className="tab-indicator" aria-hidden /> : null}
              <Icon d={t.d} />
              <span>{t.label}</span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
}
