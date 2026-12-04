// Explain what each Pawtom swap in a transaction paid, and why.
//   node explain.mjs <txHash>
import { PawtomClient, formatAmount } from "@pawtom/sdk";

const hash = process.argv[2] ?? "0x7df4177a9573189f61f69abff7e80cec8caa2147dcba990460054b541ff46e13";
const pawtom = new PawtomClient();

for (const s of await pawtom.explainTx(hash)) {
  const t = s.chargedToken;
  console.log(`Block ${s.block}, direction: ${s.direction}`);
  if (t) console.log(`Momentum ${formatAmount(s.momentum, t.decimals)} ${t.symbol}, priority ${formatAmount(s.priority, t.decimals)} ${t.symbol}`);
  console.log(s.explanation.join("\n"));
}
