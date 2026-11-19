import { Link } from "react-router";
import { CatO, Wordmark } from "./art/Logo";
import { ThemeToggle } from "./ThemeToggle";

/**
 * The landing page's own header. The landing is a front door, kept apart from the app like the docs: no app
 * navigation, search, wallet or tab bar here. One way in ("Launch app"), the docs beside it, and the theme.
 * It floats over the live map as frosted glass, the one place glass shows something specific behind it.
 */
export function LandingHeader() {
  return (
    <header className="landing-header">
      <Link viewTransition to="/" className="brand" aria-label="Pawtom home">
        <Wordmark />
        <span className="brand-icon">
          <CatO size={32} />
        </span>
      </Link>
      <nav className="landing-header-right" aria-label="Site">
        <Link to="/docs" className="landing-link" viewTransition>
          Docs
        </Link>
        <ThemeToggle />
        <Link to="/swap" className="btn btn-primary btn-sm" viewTransition>
          Launch app
        </Link>
      </nav>
    </header>
  );
}
