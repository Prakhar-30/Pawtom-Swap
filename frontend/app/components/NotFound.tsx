import { Link } from "react-router";
import { PawtomEmpty, PawtomNotFound } from "./art/Scenes";

/** The 404 and the crash page: the cat stays unmeasured, and the way out is the first thing under it. */
export function NotFound({ crashed = false }: { crashed?: boolean }) {
  return (
    <main id="main" className="error-page">
      {crashed ? <PawtomEmpty size={160} /> : <PawtomNotFound size={320} title="404" />}
      <h1>{crashed ? "Something broke" : "Nothing measured here"}</h1>
      <p>{crashed ? "Reload the page. If it keeps happening, the network's RPC may be down." : "This page doesn’t exist, or it moved."}</p>
      <div className="empty-actions">
        <Link viewTransition to="/swap" className="btn btn-primary">
          Go to Swap
        </Link>
        <Link viewTransition to="/" className="btn">
          Home
        </Link>
      </div>
    </main>
  );
}
