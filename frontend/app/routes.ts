import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("swap", "routes/swap.tsx"),
  route("portfolio/:address?", "routes/portfolio.tsx"),
  route("dashboard/:address?", "routes/dashboard-redirect.tsx"),
  route("analytics", "routes/analytics.tsx"),
  route("docs/:slug?", "routes/docs.tsx"),
] satisfies RouteConfig;
