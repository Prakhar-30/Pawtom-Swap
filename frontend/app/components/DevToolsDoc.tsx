import { useState } from "react";
import { Link } from "react-router";
import { codeBlockHtml } from "../lib/highlight";
import { REPO } from "../lib/docs";
import quoteSrc from "../../../examples/sdk/quote.mjs?raw";
import explainSrc from "../../../examples/sdk/explain.mjs?raw";
import swapSrc from "../../../examples/sdk/swap.mjs?raw";

// The developer tools page: exact setup for the SDK, the MCP server, the Claude skill, the read API and the judge,
// with a live quote through the published @pawtom/sdk. The SDK examples are the files in examples/sdk, shown verbatim.

function CodeBlock({ code, lang, file }: { code: string; lang: string; file?: string }) {
  return <div dangerouslySetInnerHTML={{ __html: codeBlockHtml(code.trimEnd(), lang, file) }} />;
}

/* ---------- Illustration: how the pieces fit ---------- */

function ToolsMap() {
  const row = (y: number, who: string, tool: string, via: string) => (
    <g key={tool}>
      <rect x="8" y={y - 22} width="176" height="44" rx="8" className="tm-box" />
      <text x="96" y={y + 5} textAnchor="middle" className="tm-label">{who}</text>
      <line x1="184" x2="262" y1={y} y2={y} className="tm-line" markerEnd="url(#tm-arrow)" />
      <text x="223" y={y - 8} textAnchor="middle" className="tm-small">{via}</text>
      <rect x="266" y={y - 22} width="168" height="44" rx="8" className="tm-box tm-tool" />
      <text x="350" y={y + 5} textAnchor="middle" className="tm-mono">{tool}</text>
      <line x1="434" x2="512" y1={y} y2={y} className="tm-line" markerEnd="url(#tm-arrow)" />
    </g>
  );
  return (
    <figure className="tools-map">
      <svg viewBox="0 0 720 300" role="img" aria-labelledby="tm-title">
        <title id="tm-title">
          Your code uses the SDK, Claude uses the MCP server, any HTTP client uses the read API; all three read the live hook on Unichain
          Sepolia and return unsigned transactions for your own wallet to sign.
        </title>
        <defs>
          <marker id="tm-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10z" className="tm-head" />
          </marker>
        </defs>
        {row(48, "Your app or bot", "@pawtom/sdk", "import")}
        {row(124, "Claude or any agent", "@pawtom/mcp", "MCP tools")}
        {row(200, "Any HTTP client", "Read API", "GET /v1/…")}
        <rect x="516" y="26" width="196" height="196" rx="10" className="tm-box tm-chain" />
        <text x="614" y="62" textAnchor="middle" className="tm-label">Unichain Sepolia</text>
        <text x="614" y="96" textAnchor="middle" className="tm-mono">PawtomHook v8</text>
        <text x="614" y="122" textAnchor="middle" className="tm-small">V4Quoter, PoolManager</text>
        <text x="614" y="148" textAnchor="middle" className="tm-small">pool state, exact quotes,</text>
        <text x="614" y="166" textAnchor="middle" className="tm-small">charges of past swaps</text>
        <text x="614" y="198" textAnchor="middle" className="tm-small">+ the indexer (API)</text>
        <path d="M350 222 V 268 H 184" className="tm-line tm-dash" markerEnd="url(#tm-arrow)" />
        <text x="358" y="250" className="tm-small">unsigned transactions</text>
        <rect x="8" y="248" width="176" height="40" rx="8" className="tm-box tm-wallet" />
        <text x="96" y="273" textAnchor="middle" className="tm-label">Your wallet signs</text>
      </svg>
    </figure>
  );
}

/* ---------- Live demo: a real quote through the published SDK ---------- */

type LiveQuote = {
  out: string;
  outSym: string;
  limit: string;
  lp: number;
  momentum: number;
  priority: number;
  block: string;
  lines: string[];
};

function LiveQuoteDemo() {
  const [sym, setSym] = useState<"USDC" | "WETH">("USDC");
  const [amount, setAmount] = useState("1000");
  const [tip, setTip] = useState("0.001");
  const [state, setState] = useState<{ busy: boolean; q?: LiveQuote; err?: string }>({ busy: false });

  async function run() {
    setState({ busy: true });
    try {
      const { PawtomClient, TOKENS, parseAmount, formatAmount } = await import("@pawtom/sdk");
      const t = TOKENS[sym];
      const raw = parseAmount(amount, t.decimals);
      if (!raw) throw new Error("Enter a positive amount, like 1000.");
      const fee = Number(tip);
      if (!Number.isFinite(fee) || fee < 0) throw new Error("Enter a priority fee in gwei, like 0.001.");
      const q = await new PawtomClient().quote({ tokenIn: t.address, amount: raw, priorityFeePerGas: BigInt(Math.round(fee * 1e9)) });
      setState({
        busy: false,
        q: {
          out: formatAmount(q.amountOut, q.tokenOut.decimals, 8),
          outSym: q.tokenOut.symbol,
          limit: formatAmount(q.limit, q.tokenOut.decimals, 8),
          lp: q.lpFee.bps,
          momentum: q.momentum.bps,
          priority: q.priority.bps,
          block: q.block.toString(),
          lines: q.explanation,
        },
      });
    } catch (e) {
      setState({ busy: false, err: (e as { shortMessage?: string; message?: string }).shortMessage ?? (e as Error).message });
    }
  }

  const call = `const q = await new PawtomClient().quote({
  tokenIn: TOKENS.${sym}.address,
  amount: parseAmount("${amount || "0"}", ${sym === "USDC" ? 6 : 18}),
  priorityFeePerGas: ${BigInt(Math.max(0, Math.round((Number(tip) || 0) * 1e9))).toLocaleString("en-US").replace(/,/g, "_")}n, // ${tip || 0} gwei
});`;

  return (
    <figure className="live-demo">
      <form
        className="ld-form"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <label>
          <span>You pay</span>
          <select value={sym} onChange={(e) => setSym(e.target.value as "USDC" | "WETH")}>
            <option>USDC</option>
            <option>WETH</option>
          </select>
        </label>
        <label>
          <span>Amount</span>
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label>
          <span>Priority fee, gwei</span>
          <input inputMode="decimal" value={tip} onChange={(e) => setTip(e.target.value)} />
        </label>
        <button type="submit" className="btn btn-primary" disabled={state.busy}>
          {state.busy ? "Quoting…" : "Get live quote"}
        </button>
      </form>
      <CodeBlock lang="ts" code={call} />
      <div className="ld-out" aria-live="polite">
        {state.err ? <p className="ld-err">{state.err}</p> : null}
        {state.q ? (
          <>
            <p className="ld-amount">
              <b className="num">{state.q.out}</b> {state.q.outSym}
              <span className="ld-block">block {state.q.block}</span>
            </p>
            <dl className="ld-parts">
              <div>
                <dt>LP fee</dt>
                <dd className="num">{state.q.lp} bps</dd>
              </div>
              <div>
                <dt>Momentum</dt>
                <dd className="num">{state.q.momentum} bps</dd>
              </div>
              <div>
                <dt>Priority</dt>
                <dd className="num">{state.q.priority} bps</dd>
              </div>
              <div>
                <dt>Send with minimum out</dt>
                <dd className="num">{state.q.limit}</dd>
              </div>
            </dl>
            <ul className="ld-lines">
              {state.q.lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </>
        ) : !state.err ? (
          <p className="ld-hint">Runs the call above in your browser against the live testnet pool. Try a priority fee of 0.5 to see the priority charge.</p>
        ) : null}
      </div>
    </figure>
  );
}

/* ---------- Illustration: Claude using the MCP server (real output) ---------- */

function McpChat() {
  return (
    <figure className="mcp-chat">
      <div className="mc-turn mc-user">
        <p className="mc-who">You</p>
        <p>What would I get for 1,000 USDC on Pawtom right now, and is anything being charged?</p>
      </div>
      <div className="mc-turn mc-tool">
        <p className="mc-who">
          Claude calls <code>pawtom_quote</code>
        </p>
        <pre>{`{ "tokenIn": "USDC", "amount": "1000" }`}</pre>
        <pre className="mc-result">{`1000 USDC -> 0.32998846 WETH (block 69507787).
LP fee: 4.5 bps, paid by every swap.
No momentum charge: this swap goes against the last measured move,
or the last block was quiet, or its measurement is over a minute old.
No priority charge at a 0.001 gwei priority fee.
Send with amountOutMin = 0.32833852.`}</pre>
      </div>
      <div className="mc-turn mc-claude">
        <p className="mc-who">Claude</p>
        <p>
          About 0.32999 WETH. Only the 4.5 bps LP fee applies: the last measured move has expired, and the quote bids no priority fee. If you
          send it, use 0.32833852 WETH as the minimum out (0.5% slippage). Want me to build the unsigned transaction?
        </p>
      </div>
      <figcaption>Real output from the published server against the live pool. The server never signs: a build returns calldata for your wallet.</figcaption>
    </figure>
  );
}

/* ---------- The page ---------- */

const TOOLS: [string, string][] = [
  ["pawtom_pool_state", "Price, liquidity, the measured move a swap now faces and whether it still counts, volatility, charge settings, exact momentum rates"],
  ["pawtom_quote", "Exact quote at the priority fee the swap will bid: amounts, the minimum out to send, and the LP fee / momentum / priority breakdown with reasons"],
  ["pawtom_priority_rate", "The priority charge rate at a given priority fee, read from the hook"],
  ["pawtom_explain_tx", "What each Pawtom swap in a transaction paid, and why"],
  ["pawtom_recent_swaps", "Recent swaps with their charges"],
  ["pawtom_position", "An LP position: range, liquidity, in range or not, what it holds"],
  ["pawtom_build_swap", "Unsigned: an approval if needed, then the swap with its slippage limit"],
  ["pawtom_build_add_liquidity", "Unsigned: Permit2 approvals and a mint for a range around the price"],
  ["pawtom_build_remove_liquidity", "Unsigned: remove part or all of a position and collect its fees and charges"],
  ["pawtom_benchmark", "The real-flow benchmark: informed / uninformed charge per dollar with 90% intervals, AUC, recovered, priced out"],
];

export function DevTools() {
  return (
    <>
      <p className="doc-lede">
        Everything here targets the live v8 deployment on Unichain Sepolia (testnet). Every tool reads the hook itself, so quotes include the
        charges exactly, and none of them holds a key: builders return unsigned transactions for your own wallet to sign.
      </p>
      <ToolsMap />

      <h2 id="which-one">Which one to use</h2>
      <div className="doc-table">
        <table>
          <thead>
            <tr>
              <th>You are building</th>
              <th>Use</th>
              <th>Start with</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>A TypeScript app, bot, router or backend</td>
              <td><a href="#sdk">@pawtom/sdk</a></td>
              <td><code>npm install @pawtom/sdk viem</code></td>
            </tr>
            <tr>
              <td>Claude (or Cursor, VS Code, any MCP client) working with Pawtom</td>
              <td><a href="#mcp">@pawtom/mcp</a></td>
              <td><code>claude mcp add pawtom -- npx -y @pawtom/mcp</code></td>
            </tr>
            <tr>
              <td>Claude that knows the rules of quoting and judging Pawtom</td>
              <td><a href="#skill">Claude skill</a></td>
              <td>copy <code>skills/pawtom</code></td>
            </tr>
            <tr>
              <td>Anything that speaks HTTP: a dashboard, a spreadsheet, another language</td>
              <td><a href="#api">Read API</a></td>
              <td><code>GET /v1/pools/default/quote</code></td>
            </tr>
            <tr>
              <td>A judgement of any fee mechanism on real swap flow</td>
              <td><a href="#judge">pawtom-judge</a></td>
              <td><code>pip install …#subdirectory=packages/judge</code></td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2 id="sdk">SDK: @pawtom/sdk</h2>
      <p>
        TypeScript on <a href="https://viem.sh" target="_blank" rel="noreferrer">viem</a>, for Node 20 or later and browsers. It reads pools, quotes
        swaps with the charge broken down, explains past swaps and builds unsigned swap and liquidity transactions.{" "}
        <a href="https://www.npmjs.com/package/@pawtom/sdk" target="_blank" rel="noreferrer">npm</a> ·{" "}
        <a href={`${REPO}/tree/main/packages/sdk`} target="_blank" rel="noreferrer">source and full reference</a>
      </p>
      <h3 id="sdk-install">1. Install</h3>
      <CodeBlock lang="bash" code={`mkdir pawtom-demo && cd pawtom-demo
npm init -y && npm pkg set type=module
npm install @pawtom/sdk viem`} />
      <h3 id="sdk-quote">2. Quote a swap</h3>
      <p>
        Save this as <code>quote.mjs</code> and run <code>node quote.mjs</code>, or <code>node quote.mjs WETH 1 0.5</code> to quote 1 WETH at a 0.5 gwei
        priority fee. Always quote at the priority fee you will send: a quote at gas price 0, which most tools use, leaves the priority charge out.
      </p>
      <CodeBlock lang="js" file="quote.mjs" code={quoteSrc} />
      <CodeBlock lang="bash" code={`$ node quote.mjs WETH 1 0.5
1 WETH -> 3022.256402 USDC (block 69507863)
LP fee 4.5 bps · momentum 0 bps · priority 4 bps
Send with amountOutMin = 3007.145119
LP fee: 4.5 bps, paid by every swap.
No momentum charge: this swap goes against the last measured move, or the last block was quiet, or its measurement is over a minute old.
Priority charge: 4.00 bps (1.209387 USDC), because the swap bids 0.5 gwei of priority fee, above the pool's floor.`} />
      <h3 id="sdk-live">Try it here</h3>
      <LiveQuoteDemo />
      <h3 id="sdk-explain">3. Explain a past swap</h3>
      <p>Pass any transaction hash with Pawtom swaps in it. It reads the hook's events and the transaction's own priority fee.</p>
      <CodeBlock lang="js" file="explain.mjs" code={explainSrc} />
      <CodeBlock lang="bash" code={`$ node explain.mjs 0x7df4177a9573189f61f69abff7e80cec8caa2147dcba990460054b541ff46e13
Block 68838911, direction: against
Momentum 0 WETH, priority 0.000396397629106812 WETH
Its block measured the previous block's move: -2.095 bps. The swap went against it.
No momentum charge.
Priority charge: 0.00039639 WETH, for a 0.7 gwei priority fee.`} />
      <h3 id="sdk-swap">4. Build a swap and sign it yourself</h3>
      <p>
        <code>buildSwap</code> quotes, adds an approval if the router's allowance is short, and returns the swap with its slippage limit and a
        priority fee below the 0.1 gwei floor. Your code signs. This script claims test tokens from the token's <code>faucet()</code> when the wallet
        has too few, and only sends with <code>--send</code>. The wallet needs a little{" "}
        <a href="https://docs.unichain.org/docs/tools/faucets" target="_blank" rel="noreferrer">Unichain Sepolia ETH</a> for gas.
      </p>
      <CodeBlock lang="js" file="swap.mjs" code={swapSrc} />
      <CodeBlock lang="bash" code={`$ PRIVATE_KEY=0x... node swap.mjs USDC 10 --send
Quote: 10 USDC -> 0.003301015437895559 WETH
LP fee: 4.5 bps, paid by every swap.
No momentum charge: this swap goes against the last measured move, or the last block was quiet, or its measurement is over a minute old.
No priority charge at a 0.001 gwei priority fee.
- Approve the router to spend 10 USDC
  sent 0x35572f83ae824acb0ab1b2f7b9f025899523843a1684537fe35e91bd709316ad
- Swap 10 USDC for at least 0.003284510360706081 WETH
  sent 0x027b443a3f5f428eddef7284140351977c517626ad164d199a713886ab07afc1`} />
      <p>
        The three scripts are in <a href={`${REPO}/tree/main/examples/sdk`} target="_blank" rel="noreferrer"><code>examples/sdk</code></a>:{" "}
        <code>cd examples/sdk && npm install && npm run quote</code>.
      </p>
      <h3 id="sdk-more">More in the SDK</h3>
      <ul>
        <li><code>getPool()</code>: price, liquidity, the measured move a swap now faces, exact momentum rates and the hook's parameters.</li>
        <li><code>priorityRate(tip)</code>: the priority rate at any priority fee, read from the hook.</li>
        <li><code>recentSwaps({"{ blocks }"})</code>: recent swaps with their charges.</li>
        <li><code>buildAddLiquidity</code>, <code>buildRemoveLiquidity</code>, <code>buildCollectFees</code>, <code>position(tokenId)</code>: LP positions, with Permit2 approvals.</li>
        <li><code>priorityRateWad</code>, <code>chargeOf</code>, <code>kernel</code>: the hook's maths without a network, exact to the wei.</li>
        <li><code>new PawtomClient({"{ rpcUrl }"})</code> uses your own RPC.</li>
      </ul>

      <h2 id="mcp">MCP server: @pawtom/mcp</h2>
      <p>
        Gives Claude, or any MCP client, ten tools and four resources over the SDK. It needs Node 20 or later and nothing else: <code>npx</code> fetches it
        from npm. <a href="https://www.npmjs.com/package/@pawtom/mcp" target="_blank" rel="noreferrer">npm</a> ·{" "}
        <a href={`${REPO}/tree/main/packages/mcp`} target="_blank" rel="noreferrer">source</a>
      </p>
      <McpChat />
      <h3 id="mcp-claude-code">Claude Code</h3>
      <ol>
        <li>Add the server:</li>
      </ol>
      <CodeBlock lang="bash" code={`claude mcp add pawtom -- npx -y @pawtom/mcp`} />
      <ol start={2}>
        <li>Check it connected: <code>claude mcp list</code> should show <code>pawtom: npx -y @pawtom/mcp - ✓ Connected</code>. Inside a session, <code>/mcp</code> lists its tools.</li>
        <li>Ask in plain language, for example "quote 1,000 USDC on Pawtom" or "explain transaction 0x7df4…6e13".</li>
      </ol>
      <p>
        Add <code>-s user</code> to make it available in every project. To use your own RPC:{" "}
        <code>claude mcp add pawtom -e PAWTOM_RPC_URL=https://your-rpc -- npx -y @pawtom/mcp</code>.
      </p>
      <h3 id="mcp-desktop">Claude Desktop</h3>
      <ol>
        <li>Open Settings, then Developer, then Edit Config. This opens <code>claude_desktop_config.json</code> (on macOS in <code>~/Library/Application Support/Claude/</code>, on Windows in <code>%APPDATA%\Claude\</code>).</li>
        <li>Add the server and save:</li>
      </ol>
      <CodeBlock lang="json" file="claude_desktop_config.json" code={`{
  "mcpServers": {
    "pawtom": { "command": "npx", "args": ["-y", "@pawtom/mcp"] }
  }
}`} />
      <ol start={3}>
        <li>Quit and reopen Claude Desktop. The Pawtom tools appear under the tools menu in the message box.</li>
      </ol>
      <h3 id="mcp-other">Cursor, VS Code and other clients</h3>
      <p>Cursor reads the same <code>mcpServers</code> block from <code>~/.cursor/mcp.json</code>. VS Code reads <code>.vscode/mcp.json</code>:</p>
      <CodeBlock lang="json" file=".vscode/mcp.json" code={`{
  "servers": {
    "pawtom": { "type": "stdio", "command": "npx", "args": ["-y", "@pawtom/mcp"] }
  }
}`} />
      <p>
        Any other client: run <code>npx -y @pawtom/mcp</code> as a stdio server. To try the tools in a browser without a client, run the MCP
        Inspector: <code>npx @modelcontextprotocol/inspector npx -y @pawtom/mcp</code>.
      </p>
      <h3 id="mcp-tools">Tools</h3>
      <div className="doc-table">
        <table>
          <thead>
            <tr>
              <th>Tool</th>
              <th>What it does</th>
            </tr>
          </thead>
          <tbody>
            {TOOLS.map(([name, what]) => (
              <tr key={name}>
                <td><code>{name}</code></td>
                <td>{what}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Resources: <code>pawtom://mechanism</code> (exact formulas), <code>pawtom://integrating</code>, <code>pawtom://preregistration</code> (the
        out-of-sample test) and <code>pawtom://deployments</code>. Tokens go by symbol or address, amounts as decimal strings, and every result is a
        short summary followed by exact JSON.
      </p>

      <h2 id="skill">Claude skill</h2>
      <p>
        <a href={`${REPO}/tree/main/skills/pawtom`} target="_blank" rel="noreferrer"><code>skills/pawtom</code></a> teaches Claude which tool fits which
        task and the rules that keep answers right: quote at the sender's priority fee, never send the bare quote, never handle keys, and report
        evidence with its intervals and failures. It works on its own, and best with the MCP server.
      </p>
      <p>For Claude Code, copy it into your skills folder (or into a project's <code>.claude/skills/</code>):</p>
      <CodeBlock lang="bash" code={`git clone --depth 1 https://github.com/Prakhar-30/Pawtom-Swap.git pawtom-src
mkdir -p ~/.claude/skills && cp -r pawtom-src/skills/pawtom ~/.claude/skills/`} />
      <p>
        Claude then loads it whenever a task is about Pawtom. In the Claude apps, zip the <code>skills/pawtom</code> folder and upload it under
        Skills in Settings.
      </p>

      <h2 id="api">Read API</h2>
      <p>
        A read-only REST API over the SDK and the indexer, for anything that speaks HTTP. Send the project's publishable key in the{" "}
        <code>apikey</code> header; it only reads public chain data. Big numbers come back as decimal strings, and live reads carry{" "}
        <code>asOfBlock</code>.
      </p>
      <CodeBlock lang="bash" code={`API=https://hgyrwfwdixdjgywudodl.supabase.co/functions/v1/pawtom-api
curl -H "apikey: $PAWTOM_API_KEY" "$API/v1/pools/default/quote?tokenIn=USDC&amount=1000&priorityFeeGwei=0.5"
curl -H "apikey: $PAWTOM_API_KEY" "$API/v1/tx/0x7df4177a9573189f61f69abff7e80cec8caa2147dcba990460054b541ff46e13"
curl -H "apikey: $PAWTOM_API_KEY" "$API/v1/benchmark?dataset=pooled"`} />
      <p>
        Routes: <code>/v1/health</code>, <code>/v1/pools</code>, <code>/v1/pools/:pool</code>, <code>…/quote</code>, <code>…/swaps</code>,{" "}
        <code>…/analytics?hours=24</code>, <code>/v1/tx/:hash</code>, <code>/v1/positions/:tokenId</code>, <code>/v1/benchmark</code>. The full
        description is at <code>/v1/openapi.json</code>, and the{" "}
        <a href={`${REPO}/tree/main/supabase/functions/pawtom-api`} target="_blank" rel="noreferrer">function's README</a> covers deploying your own.
        Limit: 120 requests a minute per IP.
      </p>

      <h2 id="judge">Judge: pawtom-judge</h2>
      <p>
        The benchmark behind Pawtom's results, as a Python command. It re-prices every real swap of a v4 pool under each fee mechanism, yours
        included, and reports how much more the charge falls on informed flow than on uninformed flow, with 90% intervals. Python 3.10 or later, no
        other dependencies.
      </p>
      <CodeBlock lang="bash" code={`pip install "git+https://github.com/Prakhar-30/Pawtom-Swap.git#subdirectory=packages/judge"
pawtom-judge datasets                                    # the built-in datasets
pawtom-judge fetch unichain-ethusdc-nov19                # swaps, priority fees and Binance reference prices
pawtom-judge score unichain-ethusdc-nov19                # every built-in mechanism
pawtom-judge score unichain-ethusdc-nov19 --mechanism my_fee.py   # and yours`} />
      <p>
        Your mechanism is a Python file with <code>make(ds, swaps, sigma0)</code> returning a function from a swap to its charge as a fraction of the
        output. <code>--pools pools.json</code> adds your own pools. The{" "}
        <a href={`${REPO}/tree/main/packages/judge`} target="_blank" rel="noreferrer">judge's README</a> has the formats and an example.
      </p>

      <h2 id="rules">Rules every integration follows</h2>
      <ul>
        <li><b>Quote at the priority fee you will send.</b> The priority charge depends only on it; the SDK, MCP server and API all take it as an input.</li>
        <li><b>Send with the quote's limit, never the bare quote.</b> A swap that lands a block later can face a different momentum charge, up to 2 bps.</li>
        <li><b>Bid below 0.1 gwei</b> unless you mean to pay the priority charge. The builders do.</li>
        <li><b>The priority charge means something only on chains that order by priority fee</b>, such as Unichain.</li>
      </ul>
      <p>
        The exact formulas are in <Link viewTransition to="/docs/mechanism">the mechanism</Link>; quoting, events and routing for integrators are in{" "}
        <Link viewTransition to="/docs/integrating">Integrating</Link>.
      </p>
    </>
  );
}
