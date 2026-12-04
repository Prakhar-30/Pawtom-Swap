# @pawtom/mcp

An [MCP](https://modelcontextprotocol.io) server that lets Claude, and any other MCP client, work with [Pawtom](https://github.com/Prakhar-30/Pawtom-Swap#readme). It can read pools, quote swaps with the charge broken down, explain what a past swap paid and why, build **unsigned** transactions, and query the real-flow benchmark.

**It never holds a key, signs or sends a transaction.** Builders return calldata for your own wallet to review and sign. It targets the v8 deployment on Unichain Sepolia (testnet).

## Run it

It needs Node 20 or later. No install step is needed: `npx` fetches it from npm.

**Claude Code:**

```bash
claude mcp add pawtom -- npx -y @pawtom/mcp
```

**Claude Desktop** (`claude_desktop_config.json`):

```json
{ "mcpServers": { "pawtom": { "command": "npx", "args": ["-y", "@pawtom/mcp"] } } }
```

**Any other MCP client:** run `npx -y @pawtom/mcp` as a stdio server, or `npm install -g @pawtom/mcp` and run `pawtom-mcp`.

`PAWTOM_RPC_URL` overrides the RPC; the default is the chain's public RPC.

**From source:**

```bash
cd packages/sdk && npm install && npm run build
cd ../mcp && npm install && npm install --no-save ../sdk && npm run build
node dist/index.js
```

## Tools

| Tool | What it does |
|---|---|
| `pawtom_pool_state` | Price, liquidity, the measured move a swap now faces (and whether it still counts), volatility, charge settings, exact momentum rates |
| `pawtom_quote` | Exact quote simulated at the priority fee the swap will bid. Returns amounts, the slippage-bounded limit to send, and the breakdown: LP fee, momentum charge, priority charge, with reasons |
| `pawtom_priority_rate` | The priority charge rate at a given priority fee, exact from the hook |
| `pawtom_explain_tx` | What each Pawtom swap in a transaction paid and why: the measured move it faced, with or against it, its tip |
| `pawtom_recent_swaps` | Recent swaps with their charges |
| `pawtom_position` | An LP position: range, liquidity, in range or not, what it holds |
| `pawtom_build_swap` | **Unsigned:** an approval if needed, then the swap with its slippage limit and a priority fee below the floor |
| `pawtom_build_add_liquidity` | **Unsigned:** Permit2 approvals and a mint for a range around the price |
| `pawtom_build_remove_liquidity` | **Unsigned:** remove part or all of a position and collect its fees and Pawtom charges |
| `pawtom_benchmark` | The real-flow benchmark: informed / uninformed charge per dollar with 90% intervals, AUC, recovered, priced out, retail cost, for Pawtom v6 to v8 and Uniswap's VolatilePair. Ineligible datasets are marked |

Tokens are given by symbol (`USDC`, `WETH`) or address, and amounts as decimal strings. Every result is a short summary followed by exact JSON, with big numbers as strings.

## Resources

- `pawtom://mechanism`: the exact formulas and parameters.
- `pawtom://integrating`: quoting, events, routing.
- `pawtom://preregistration`: the out-of-sample test and every result.
- `pawtom://deployments`: the deployment records.

## Test

```bash
npm test                  # tool and resource listing, benchmark, input validation
PAWTOM_LIVE=1 npm test    # also every read tool and builder against the live deployment
```
