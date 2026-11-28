// Bundle the SDK into one ESM file for the Supabase Edge Function (Deno). viem stays external: the function's
// deno.json maps it to npm:viem.
import { build } from "esbuild";
await build({
  entryPoints: ["src/index.ts"],
  bundle: true,
  format: "esm",
  platform: "neutral",
  target: "es2022",
  external: ["viem"],
  outfile: "../../supabase/functions/pawtom-api/_sdk.js",
  banner: { js: "// Generated from packages/sdk by `npm run bundle:edge`. Do not edit." },
});
console.log("bundled");
