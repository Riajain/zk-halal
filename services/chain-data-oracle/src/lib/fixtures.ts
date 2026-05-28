// Deterministic fixtures used when no live RPC key is available. Lets the
// PoC run end-to-end on a laptop without external dependencies. Picked
// to align with the seed labels in `services/labels-registry/src/screeners/seed.ts`.

import type { ProtocolInteraction, TokenBalance } from "@zk-halal/shared-types";

export const LOOKBACK_BLOCKS = 200_000;       // ~30 days on Ethereum
export const LOOKBACK_SIGNATURES = 200;

interface ActivitySeed {
  balances: TokenBalance[];
  interactions: ProtocolInteraction[];
}

// ------- EVM fixtures -------
export const EVM_FIXTURES: Record<string, ActivitySeed> = {
  // Halal wallet: holds only WBTC + USDC
  "0x1111111111111111111111111111111111111111": {
    balances: [
      { tokenAddress: "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599", amount: "150000000" }, // 1.5 WBTC
      { tokenAddress: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", amount: "5000000000" }, // 5000 USDC
    ],
    interactions: [],
  },

  // Haram wallet: lent on Aave
  "0x2222222222222222222222222222222222222222": {
    balances: [
      { tokenAddress: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", amount: "10000000000" },
    ],
    interactions: [
      { protocolAddress: "0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2", count: 3, lastSeen: 21_290_000 },
    ],
  },

  // Inconclusive wallet: holds an unlabeled token above dust
  "0x3333333333333333333333333333333333333333": {
    balances: [
      { tokenAddress: "0xdeaddeaddeaddeaddeaddeaddeaddeaddeaddead", amount: "999999999999" },
    ],
    interactions: [],
  },
};

// ------- Solana fixtures -------
export const SOL_FIXTURES: Record<string, ActivitySeed> = {
  // Halal wallet: USDC + wSOL
  "AaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaA": {
    balances: [
      { tokenAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", amount: "5000000000" },
      { tokenAddress: "So11111111111111111111111111111111111111112", amount: "12000000000" },
    ],
    interactions: [],
  },

  // Haram wallet: interacted with Mango perps
  "BbBbBbBbBbBbBbBbBbBbBbBbBbBbBbBbBbBbBbBbBbB": {
    balances: [],
    interactions: [
      { protocolAddress: "4MangoMv1y9LkjsNXKnk5RGzz7Bj6N3SqXyhEr9DnDKv", count: 2, lastSeen: 300_000_000 },
    ],
  },
};
