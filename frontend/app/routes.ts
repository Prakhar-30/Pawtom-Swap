import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("swap", "routes/swap.tsx"),
  route("pool", "routes/pool.tsx"),
  route("pool/new", "routes/pool-new.tsx"),
  route("pool/:id", "routes/pool-position.tsx"),
  route("portfolio/:address?", "routes/portfolio.tsx"),
  route("dashboard/:address?", "routes/dashboard-redirect.tsx"),
  route("analytics", "routes/analytics.tsx"),
  route("docs/:slug?", "routes/docs.tsx"),
  route("*", "routes/not-found.tsx"),
] satisfies RouteConfig;
