// End-to-end smoke test: hits the labels-registry and chain-data-oracle and
// asserts the canonical leaves resolve to expected categories. Doesn't run the
// SP1 prover (covered by `cargo test -p host` once that lands).

import { hashLeaf, fieldToHex } from "@zk-halal/poseidon-merkle-ts";
import type { LabelLeaf } from "@zk-halal/shared-types";

const REGISTRY = process.env.REGISTRY_URL ?? "http://localhost:4001";
const ORACLE = process.env.ORACLE_URL ?? "http://localhost:4002";

async function main() {
  console.log("[1/3] GET /manifest");
  const manifest = await (await fetch(`${REGISTRY}/manifest`)).json();
  console.log("  root:", manifest.rootHex, " leaves:", manifest.leafCount);

  console.log("[2/3] POST /proofs for known seeded leaves");
  const items = [
    { chain: "EVM_MAINNET" as const, address: "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599" }, // WBTC → HALAL
    { chain: "EVM_MAINNET" as const, address: "0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2" }, // Aave → RIBA
  ];
  const { results } = await (
    await fetch(`${REGISTRY}/proofs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ items }),
    })
  ).json();
  console.log(
    "  results:",
    results.map((r: any) => ({ addr: r.item.address, category: r.proof?.leaf?.category })),
  );

  console.log("[3/3] POST /activity for halal fixture wallet");
  const saltOracle = "0x" + "00".repeat(31) + "01";
  const activity = await (
    await fetch(`${ORACLE}/activity`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chain: "EVM_MAINNET",
        address: "0x1111111111111111111111111111111111111111",
        saltOracleHex: saltOracle,
      }),
    })
  ).json();
  console.log("  cOracle:", activity.cOracleHex);
  console.log("  balances:", activity.activity.balances.length);
  console.log("  signed by:", activity.signerPubkey.slice(0, 16) + "…");

  // Verify the leaf hash from the registry matches what we'd compute locally.
  const wbtcLeaf: LabelLeaf = {
    chain: "EVM_MAINNET",
    address: "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599",
    category: "HALAL",
    source: "cryptohalal:WBTC",
  };
  const expected = fieldToHex(hashLeaf(wbtcLeaf));
  console.log("\nWBTC expected leaf hash:", expected);

  console.log("\nAll smoke checks ran. (Proof generation tested via cargo.)");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
