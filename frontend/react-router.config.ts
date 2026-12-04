import type { Config } from "@react-router/dev/config";

// Static SPA with pre-rendered marketing and docs routes: the landing page ships as HTML (fast first paint, no
// theme flash), and the app routes hydrate on the client, where the wallet providers live.
export default {
  ssr: false,
  prerender: ["/", "/docs", "/docs/faq", "/docs/mechanism", "/docs/integrating", "/docs/developer-tools", "/docs/contracts", "/docs/strategies", "/docs/audit", "/docs/deployments"],
} satisfies Config;
