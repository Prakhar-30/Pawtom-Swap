// Smoke test of the deployed Pawtom read API.
//   PAWTOM_API_KEY=<publishable key> node supabase/functions/pawtom-api/smoke.mjs [baseUrl]
const base = process.argv[2] ?? "https://hgyrwfwdixdjgywudodl.supabase.co/functions/v1/pawtom-api";
const key = process.env.PAWTOM_API_KEY;
if (!key) throw new Error("set PAWTOM_API_KEY to the project's publishable key");
const get = async (p) => {
  const r = await fetch(`${base}/${p}`, { headers: { apikey: key } });
  return { status: r.status, body: await r.json() };
};
const checks = [
  ["v1/health", (s, b) => s === 200 && b.indexer.some((x) => x.stream.endsWith("pawtom-v8") && x.blocksBehind < 600)],
  ["v1/pools", (s, b) => s === 200 && b[0].hookVersion === 8],
  ["v1/pools/default", (s, b) => s === 200 && b.params.priorityRate === "1000000" && Number(b.asOfBlock) > 0],
  ["v1/pools/default/quote?tokenIn=USDC&amount=1000&priorityFeeGwei=0.8", (s, b) => s === 200 && Math.abs(b.priority.bps - 7) < 1e-9],
  ["v1/pools/default/swaps?limit=3", (s, b) => s === 200 && Array.isArray(b.swaps)],
  ["v1/pools/default/analytics?hours=24", (s, b) => s === 200 && typeof b.volumeUsdc === "number"],
  ["v1/tx/0x7df4177a9573189f61f69abff7e80cec8caa2147dcba990460054b541ff46e13", (s, b) => s === 200 && b[0].priority === "396397629106812"],
  ["v1/benchmark?dataset=pooled", (s, b) => s === 200 && b.results.some((r) => r.mechanism.includes("v8") && r.ratio_ci90[0] > 1)],
  ["v1/pools/default/quote?tokenIn=DOGE&amount=1", (s) => s === 400],
  ["v1/tx/0x12", (s) => s === 400],
];
let failed = 0;
for (const [p, ok] of checks) {
  const { status, body } = await get(p);
  const pass = ok(status, body);
  if (!pass) failed++;
  console.log(`${pass ? "ok  " : "FAIL"} ${status} ${p}`);
}
process.exit(failed ? 1 : 0);
