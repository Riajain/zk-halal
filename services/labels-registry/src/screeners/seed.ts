// Seed labels for the PoC. Sourced from publicly published Sharia screener
// rulings on the listed assets (Sharlife, CryptoHalal, IFG). NOT redistribution-
// licensed — for demo only. Each leaf records its `source` for attribution.

import type { LabelLeaf } from "@zk-halal/shared-types";

const evm = (address: string, category: LabelLeaf["category"], source: string): LabelLeaf => ({
  chain: "EVM_MAINNET",
  address: address.toLowerCase(),
  category,
  source,
});

const sol = (address: string, category: LabelLeaf["category"], source: string): LabelLeaf => ({
  chain: "SOLANA_MAINNET",
  address,
  category,
  source,
});

export const seedLabels: LabelLeaf[] = [
  // ------- Halal tokens (EVM) -------
  evm("0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599", "HALAL", "cryptohalal:WBTC"),
  evm("0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", "HALAL", "cryptohalal:WETH"),
  evm("0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", "HALAL", "cryptohalal:USDC-non-interest"),

  // ------- Haram protocols (EVM) -------
  // Aave V3 lending pool — riba
  evm("0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2", "RIBA", "cryptohalal:Aave-v3"),
  // Compound v3 USDC market — riba
  evm("0xc3d688B66703497DAA19211EEdff47f25384cdc3", "RIBA", "cryptohalal:Compound-v3"),
  // dYdX perpetual exchange — gharar
  evm("0x91550fD3F3aB3Fb3a9C1A9aC2BcA52d3FCa20E5C", "GHARAR", "cryptohalal:dYdX"),
  // Tornado Cash router — mixer
  evm("0xd90e2f925DA726b50C4Ed8D0Fb90Ad053324F31b", "MIXER", "ofac:tornado-cash"),
  // A casino token (illustrative)
  evm("0x9F0F1Be08591AB7d990faf910B38ed5D60e4D5Bf", "MAYSIR", "demo:dice-game-token"),

  // ------- Halal tokens (Solana) -------
  sol("So11111111111111111111111111111111111111112", "HALAL", "cryptohalal:wSOL"),
  sol("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "HALAL", "cryptohalal:USDC-sol"),

  // ------- Haram protocol (Solana) -------
  // Mango Markets perp DEX — gharar
  sol("4MangoMv1y9LkjsNXKnk5RGzz7Bj6N3SqXyhEr9DnDKv", "GHARAR", "cryptohalal:Mango-perps"),

  // ------- Unknown placeholder (illustrative — never actually in tree) -------
  // (Anything not present in the tree is treated as UNKNOWN at lookup time.)
];
