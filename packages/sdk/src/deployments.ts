import { defineChain, type Address, type Chain } from "viem";

/** Unichain Sepolia (chain 1301), where Pawtom is deployed. */
export const unichainSepolia: Chain = defineChain({
  id: 1301,
  name: "Unichain Sepolia",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://sepolia.unichain.org"] } },
  blockExplorers: { default: { name: "Blockscout", url: "https://unichain-sepolia.blockscout.com" } },
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
  testnet: true,
});

export type Token = { address: Address; symbol: string; decimals: number; name: string };

export type PoolKey = {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
};

/** A Pawtom pool: its key, its tokens, and which token prices are quoted in (quote per base). */
export type PawtomPool = {
  name: string;
  key: PoolKey;
  token0: Token;
  token1: Token;
  base: Token;
  quote: Token;
  /** Hook version, for the hook's interface (v7 and v8 differ in the priority charge's parameters). */
  hookVersion: 7 | 8;
};

export type Deployment = {
  chain: Chain;
  /** Whether the chain's builder orders transactions by priority fee. Pawtom's priority charge is only a signal of
   *  informed flow where it does (Unichain); on Ethereum, blocks are built through MEV-Boost and a high tip is not. */
  priorityOrdered: boolean;
  poolManager: Address;
  quoter: Address;
  router: Address;
  positionManager: Address;
  permit2: Address;
  explorer: string;
  /** Pools, the first one being the default. */
  pools: PawtomPool[];
};

const USDC: Token = { address: "0x577CC3ab9650832658029E3C9dd051A035f8eD23", symbol: "USDC", decimals: 6, name: "Test USDC" };
const WETH: Token = { address: "0x6e28800a4f656E30C03B3d26cF097C624a3932B1", symbol: "WETH", decimals: 18, name: "Test WETH" };

/** Pawtom hooks on Unichain Sepolia. Every deployment, v1 to v8: deployments/unichain-sepolia/README.md. */
export const HOOKS = {
  v8: "0x62b688EacD74A2a8Ea2453FCc7DEFE692f5510c4",
  v7: "0x0517AF831F3Afcca2A7C9E64FC2F5e5a279bD0c4",
} as const satisfies Record<string, Address>;

export const UNICHAIN_SEPOLIA: Deployment = {
  chain: unichainSepolia,
  priorityOrdered: true,
  poolManager: "0x00B036B58a818B1BC34d502D3fE730Db729e62AC",
  quoter: "0x56dcd40a3f2d466f48e7f48bdbe5cc9b92ae4472",
  router: "0x9cD2b0a732dd5e023a5539921e0FD1c30E198Dba",
  positionManager: "0xf969Aee60879C54bAAed9F3eD26147Db216Fd664",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
  explorer: "https://unichain-sepolia.blockscout.com",
  pools: [
    {
      name: "USDC/WETH (v8)",
      key: { currency0: USDC.address, currency1: WETH.address, fee: 450, tickSpacing: 20, hooks: HOOKS.v8 },
      token0: USDC,
      token1: WETH,
      base: WETH,
      quote: USDC,
      hookVersion: 8,
    },
    {
      name: "USDC/WETH (v7)",
      key: { currency0: USDC.address, currency1: WETH.address, fee: 450, tickSpacing: 10, hooks: HOOKS.v7 },
      token0: USDC,
      token1: WETH,
      base: WETH,
      quote: USDC,
      hookVersion: 7,
    },
  ],
};

export const TOKENS = { USDC, WETH } as const;

/** The priority fee per gas Pawtom's own app bids: far below the hook's 0.1 gwei floor, so no priority charge. */
export const SAFE_PRIORITY_FEE = 1_000_000n; // 0.001 gwei
