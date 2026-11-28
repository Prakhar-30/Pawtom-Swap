import { parseAbi } from "viem";

const KEY = "(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)" as const;

/** PawtomHook v8. (v7's params() ends with `uint64 priorityK, uint8 ethCurrency` and has no priorityRateFor.) */
export const hookAbi = parseAbi([
  "function state(bytes32 id) view returns (uint32 blockNumber, uint32 blockTime, uint32 prevTime, int80 uStart, int64 delta, uint256 sigmaPerSecond)",
  "function params(bytes32 id) view returns (uint24 capPips, uint24 priorityCapPips, uint64 kW, uint64 kZ, uint64 alpha, uint32 gap, uint64 sigma0, uint64 sigmaMin, uint64 sigmaMax, uint64 priorityFloor, uint64 priorityRate)",
  `function momentumRates(${KEY} key) view returns (uint256 upRate, uint256 downRate)`,
  `function priorityRateFor(${KEY} key, uint256 priorityFeePerGas) view returns (uint256)`,
  "function accrued(bytes32 id) view returns (uint128 amount0, uint128 amount1)",
  "event Measured(bytes32 indexed id, int256 delta, uint256 sigmaPerSecond)",
  "event Charged(bytes32 indexed id, bool inCurrency0, uint256 momentum, uint256 priority)",
  "event ChargeHeld(bytes32 indexed id, uint256 amount0, uint256 amount1)",
  "event Donated(bytes32 indexed id, uint256 amount0, uint256 amount1)",
]);

export const hookV7Abi = parseAbi([
  "function params(bytes32 id) view returns (uint24 capPips, uint24 priorityCapPips, uint64 kW, uint64 kZ, uint64 alpha, uint32 gap, uint64 sigma0, uint64 sigmaMin, uint64 sigmaMax, uint64 priorityFloor, uint64 priorityK, uint8 ethCurrency)",
]);

export const poolManagerAbi = parseAbi([
  "function extsload(bytes32 slot) view returns (bytes32)",
  "event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)",
  "event Donate(bytes32 indexed id, address indexed sender, uint256 amount0, uint256 amount1)",
]);

export const quoterAbi = parseAbi([
  `function quoteExactInputSingle((${KEY} poolKey, bool zeroForOne, uint128 exactAmount, bytes hookData) params) returns (uint256 amountOut, uint256 gasEstimate)`,
  `function quoteExactOutputSingle((${KEY} poolKey, bool zeroForOne, uint128 exactAmount, bytes hookData) params) returns (uint256 amountIn, uint256 gasEstimate)`,
]);

export const routerAbi = parseAbi([
  `function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, bool zeroForOne, ${KEY} poolKey, bytes hookData, address receiver, uint256 deadline) payable returns (int256)`,
  `function swapTokensForExactTokens(uint256 amountOut, uint256 amountInMax, bool zeroForOne, ${KEY} poolKey, bytes hookData, address receiver, uint256 deadline) payable returns (int256)`,
]);

export const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);

export const positionManagerAbi = parseAbi([
  "function modifyLiquidities(bytes unlockData, uint256 deadline) payable",
  `function getPoolAndPositionInfo(uint256 tokenId) view returns (${KEY} poolKey, uint256 info)`,
  "function getPositionLiquidity(uint256 tokenId) view returns (uint128 liquidity)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function nextTokenId() view returns (uint256)",
]);

export const permit2Abi = parseAbi([
  "function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
]);
