import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("swap", "routes/swap.tsx"),
  route("dashboard/:address?", "routes/dashboard.tsx"),
  route("analytics", "routes/analytics.tsx"),
  route("docs/:slug?", "routes/docs.tsx"),
] satisfies RouteConfig;
