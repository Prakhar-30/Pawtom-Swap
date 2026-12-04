# @pawtom/sdk examples

Runnable against the live v8 deployment on Unichain Sepolia (testnet). Node 20 or later.

```bash
npm install
node quote.mjs WETH 1 0.5                       # quote 1 WETH at a 0.5 gwei priority fee, with the charge broken down
node explain.mjs 0x7df4…6e13                    # what each Pawtom swap in a transaction paid, and why
PRIVATE_KEY=0x… node swap.mjs USDC 10           # build the swap (dry run)
PRIVATE_KEY=0x… node swap.mjs USDC 10 --send    # sign and send it with your own testnet key
```

The docs page [Developer tools](https://pawtom-swap.vercel.app/docs/developer-tools) walks through each one, with a live quote and the MCP server's setup.
