import { Navigate, useParams } from "react-router";

/** /dashboard was renamed to /portfolio; keep old links working. */
export default function DashboardRedirect() {
  const { address } = useParams();
  return <Navigate to={address ? `/portfolio/${address}` : "/portfolio"} replace />;
}
