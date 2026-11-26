import { encodeAbiParameters, keccak256, parseAbi, type Address, type Hex } from "viem";
import { defineChain } from "viem";

export const unichainSepolia = defineChain({
  id: 1301,
  name: "Unichain Sepolia",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://sepolia.unichain.org"] } },
  blockExplorers: { default: { name: "Blockscout", url: "https://unichain-sepolia.blockscout.com" } },
  testnet: true,
});

export const EXPLORER = "https://unichain-sepolia.blockscout.com";

export const ADDR = {
  hook: "0x62b688EacD74A2a8Ea2453FCc7DEFE692f5510c4", // PawtomHook v8: measured momentum + priority rate
  poolManager: "0x00B036B58a818B1BC34d502D3fE730Db729e62AC",
  router: "0x9cD2b0a732dd5e023a5539921e0FD1c30E198Dba",
  quoter: "0x56dcd40a3f2d466f48e7f48bdbe5cc9b92ae4472",
} as const satisfies Record<string, Address>;

export type Token = { address: Address; symbol: string; decimals: number; name: string };

export const USDC: Token = {
  address: "0x577CC3ab9650832658029E3C9dd051A035f8eD23",
  symbol: "USDC",
  decimals: 6,
  name: "Test USDC",
};
export const WETH: Token = {
  address: "0x6e28800a4f656E30C03B3d26cF097C624a3932B1",
  symbol: "WETH",
  decimals: 18,
  name: "Test WETH",
};

export type PoolKey = {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
};

/** The v8 USDC/WETH main pool: 4.5 bps LP fee; momentum charge up to 2 bps, priority charge up to 0.1%. */
export const MAIN_POOL = {
  key: {
    currency0: USDC.address,
    currency1: WETH.address,
    fee: 450,
    tickSpacing: 20,
    hooks: ADDR.hook,
  } satisfies PoolKey,
  token0: USDC,
  token1: WETH,
  /** The pool is quoted as USDC per WETH: WETH is the base asset. */
  base: WETH,
  quote: USDC,
};

export function poolId(key: PoolKey): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
      [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
    ),
  );
}

export const POOL_KEY_TUPLE =
  "(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)" as const;

export const hookAbi = parseAbi([
  "function state(bytes32 id) view returns (uint32 blockNumber, uint32 blockTime, uint32 prevTime, int80 uStart, int64 delta, uint256 sigmaPerSecond)",
  "function params(bytes32 id) view returns (uint24 capPips, uint24 priorityCapPips, uint64 kW, uint64 kZ, uint64 alpha, uint32 gap, uint64 sigma0, uint64 sigmaMin, uint64 sigmaMax, uint64 priorityFloor, uint64 priorityRate)",
  `function priorityRateFor(${POOL_KEY_TUPLE} key, uint256 priorityFeePerGas) view returns (uint256)`,
  `function momentumRates(${POOL_KEY_TUPLE} key) view returns (uint256 upRate, uint256 downRate)`,
  "function accrued(bytes32 id) view returns (uint128 amount0, uint128 amount1)",
  "event Measured(bytes32 indexed id, int256 delta, uint256 sigmaPerSecond)",
  "event Charged(bytes32 indexed id, bool inCurrency0, uint256 momentum, uint256 priority)",
  "event ChargeHeld(bytes32 indexed id, uint256 amount0, uint256 amount1)",
  "event Donated(bytes32 indexed id, uint256 amount0, uint256 amount1)",
]);

/** The priority fee per gas the app bids on swaps: far below the hook's 0.1 gwei floor, so app users never pay the
 *  priority charge (audit PWT-16). Unichain blocks are rarely full; routers bid ~0.005 gwei. */
export const APP_PRIORITY_FEE = 1_000_000n; // 0.001 gwei

export const poolManagerAbi = parseAbi([
  "function extsload(bytes32 slot) view returns (bytes32)",
  "event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)",
  "event Donate(bytes32 indexed id, address indexed sender, uint256 amount0, uint256 amount1)",
]);

export const quoterAbi = parseAbi([
  `function quoteExactInputSingle((${POOL_KEY_TUPLE} poolKey, bool zeroForOne, uint128 exactAmount, bytes hookData) params) returns (uint256 amountOut, uint256 gasEstimate)`,
  `function quoteExactOutputSingle((${POOL_KEY_TUPLE} poolKey, bool zeroForOne, uint128 exactAmount, bytes hookData) params) returns (uint256 amountIn, uint256 gasEstimate)`,
]);

export const routerAbi = parseAbi([
  `function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, bool zeroForOne, ${POOL_KEY_TUPLE} poolKey, bytes hookData, address receiver, uint256 deadline) payable returns (int256)`,
  `function swapTokensForExactTokens(uint256 amountOut, uint256 amountInMax, bool zeroForOne, ${POOL_KEY_TUPLE} poolKey, bytes hookData, address receiver, uint256 deadline) payable returns (int256)`,
]);

export const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function faucet()",
]);

/** PoolManager storage: pools mapping at slot 6; slot0 is the pool's first word, liquidity its fourth. */
export function poolStateSlots(id: Hex): { slot0: Hex; liquidity: Hex } {
  const base = BigInt(keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [id, 6n])));
  const hex = (n: bigint) => `0x${n.toString(16).padStart(64, "0")}` as Hex;
  return { slot0: hex(base), liquidity: hex(base + 3n) };
}
