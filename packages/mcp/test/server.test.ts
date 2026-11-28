import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { decodeFunctionData, parseAbi } from "viem";

const live = process.env.PAWTOM_LIVE === "1";
let client: Client;

const text = (r: unknown) => ((r as { content: { text: string }[] }).content[0]!.text);
const data = (r: unknown) => JSON.parse(text(r).slice(text(r).indexOf("\n\n") + 2));

beforeAll(async () => {
  client = new Client({ name: "pawtom-test", version: "0" });
  // Pass the environment through (proxy settings in sandboxes); the transport otherwise forwards only a minimal set.
  await client.connect(new StdioClientTransport({ command: "node", args: ["dist/index.js"], env: process.env as Record<string, string> }));
});
afterAll(async () => client?.close());

describe("pawtom MCP server", () => {
  it("lists its tools and resources", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        "pawtom_benchmark",
        "pawtom_build_add_liquidity",
        "pawtom_build_remove_liquidity",
        "pawtom_build_swap",
        "pawtom_explain_tx",
        "pawtom_pool_state",
        "pawtom_position",
        "pawtom_priority_rate",
        "pawtom_quote",
        "pawtom_recent_swaps",
      ].sort(),
    );
    const { resources } = await client.listResources();
    expect(resources.map((r) => r.uri).sort()).toEqual(["pawtom://deployments", "pawtom://integrating", "pawtom://mechanism", "pawtom://preregistration"]);
    const mech = await client.readResource({ uri: "pawtom://mechanism" });
    expect((mech.contents[0] as { text: string }).text).toMatch(/priority/i);
  });

  it("serves the benchmark, ineligible datasets marked", async () => {
    const pooled = data(await client.callTool({ name: "pawtom_benchmark", arguments: { dataset: "pooled", mechanism: "v8" } }));
    expect(pooled[0].ratio).toBeCloseTo(1.45, 2);
    expect(pooled[0].ratio_ci90[0]).toBeGreaterThan(1);
    const sol = await client.callTool({ name: "pawtom_benchmark", arguments: { dataset: "unichain-solusdc-nov19" } });
    expect(text(sol)).toMatch(/INELIGIBLE/);
    const vp = data(await client.callTool({ name: "pawtom_benchmark", arguments: { dataset: "ethereum-volatilepair-nov25", mechanism: "VolatilePair, actual" } }));
    expect(vp.results[0].ratio).toBeCloseTo(1.31, 2);
  });

  it("rejects bad input cleanly", async () => {
    const r = await client.callTool({ name: "pawtom_quote", arguments: { tokenIn: "DOGE", amount: "1" } });
    expect((r as { isError?: boolean }).isError).toBe(true);
    expect(text(r)).toMatch(/not a token/);
    const r2 = await client.callTool({ name: "pawtom_explain_tx", arguments: { txHash: "0x123" } });
    expect(text(r2)).toMatch(/not a transaction hash/);
  });
});

(live ? describe : describe.skip)("pawtom MCP server, live on Unichain Sepolia", () => {
  it("reads the pool", async () => {
    const r = await client.callTool({ name: "pawtom_pool_state", arguments: {} });
    expect(text(r)).toMatch(/USDC per WETH/);
    expect(data(r).params.priorityRate).toBe("1000000");
  }, 60_000);

  it("quotes with the breakdown, at the tip given", async () => {
    const r = await client.callTool({ name: "pawtom_quote", arguments: { tokenIn: "USDC", amount: "1000", priorityFeeGwei: 0.8 } });
    expect(text(r)).toMatch(/Priority charge: 7\.00 bps/);
    expect(data(r).priority.bps).toBeCloseTo(7, 6);
  }, 60_000);

  it("explains a live swap exactly", async () => {
    const r = await client.callTool({
      name: "pawtom_explain_tx",
      arguments: { txHash: "0x7df4177a9573189f61f69abff7e80cec8caa2147dcba990460054b541ff46e13" },
    });
    expect(data(r)[0].priority).toBe("396397629106812");
    expect(text(r)).toMatch(/Priority charge/);
  }, 60_000);

  it("builds an unsigned swap and says so", async () => {
    const me = "0x000000000000000000000000000000000000dEaD";
    const r = await client.callTool({ name: "pawtom_build_swap", arguments: { tokenIn: "USDC", amount: "50", recipient: me, owner: me } });
    expect(text(r)).toMatch(/^UNSIGNED/);
    const txs = data(r).transactions;
    expect(txs).toHaveLength(2);
    const router = parseAbi(["function swapExactTokensForTokens(uint256,uint256,bool,(address,address,uint24,int24,address),bytes,address,uint256) payable returns (int256)"]);
    expect(decodeFunctionData({ abi: router, data: txs[1].data }).functionName).toBe("swapExactTokensForTokens");
  }, 60_000);

  it("prices the priority charge", async () => {
    const r = await client.callTool({ name: "pawtom_priority_rate", arguments: { priorityFeeGwei: 0.6 } });
    expect(data(r).bps).toBeCloseTo(5, 6);
  }, 60_000);

  it("lists recent swaps", async () => {
    const r = await client.callTool({ name: "pawtom_recent_swaps", arguments: { blocks: 500, limit: 5 } });
    expect(text(r)).toMatch(/swaps/);
  }, 120_000);
});
