import {
  buildTree,
  commitmentC,
  fieldToHex,
  generateProof,
  hashLeaf,
  nullifier,
  verifyProof,
} from "../src/index";
import type { LabelLeaf } from "@zk-halal/shared-types";

const leaves: LabelLeaf[] = [
  { chain: "EVM_MAINNET", address: "0x0000000000000000000000000000000000000001", category: "HALAL",          source: "test" },
  { chain: "EVM_MAINNET", address: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", category: "RIBA",           source: "test" },
  { chain: "EVM_MAINNET", address: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", category: "MAYSIR",         source: "test" },
  { chain: "SOLANA_MAINNET", address: "11111111111111111111111111111111",          category: "HALAL",          source: "test" },
];

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error("ASSERT: " + msg);
}

console.log("[1/4] Hashing leaves...");
const hashes = leaves.map(hashLeaf);
for (let i = 0; i < hashes.length; i++) {
  console.log(`  leaf ${i}: ${fieldToHex(hashes[i])}`);
}

console.log("[2/4] Building Merkle tree...");
const tree = buildTree(hashes);
console.log(`  root: ${fieldToHex(tree.root)}  depth: ${tree.depth}`);
assert(tree.depth >= 2, "depth too small");

console.log("[3/4] Generating + verifying proof for leaf 1 (RIBA)...");
const proof = generateProof(tree, hashes[1]);
assert(proof, "proof must exist");
proof.leaf = leaves[1];
const ok = verifyProof(fieldToHex(tree.root), proof);
assert(ok, "proof must verify");
console.log("  ✓ proof verifies");

// Tamper test
const bad = { ...proof, leaf: { ...leaves[1], category: "HALAL" as const } };
const okBad = verifyProof(fieldToHex(tree.root), bad);
assert(!okBad, "tampered category must FAIL");
console.log("  ✓ tampered proof rejected");

console.log("[4/4] Commitment + nullifier determinism...");
const c1 = commitmentC(leaves[0].address, "EVM_MAINNET", "0x" + "11".repeat(32));
const c2 = commitmentC(leaves[0].address, "EVM_MAINNET", "0x" + "11".repeat(32));
assert(c1 === c2, "commitment must be deterministic");
const n1 = nullifier(leaves[0].address, "EVM_MAINNET", 19876, "demo.zk-halal.io");
const n2 = nullifier(leaves[0].address, "EVM_MAINNET", 19877, "demo.zk-halal.io");
assert(n1 !== n2, "nullifier changes with epoch");
console.log("  ✓ commitment deterministic, nullifier varies by epoch");

console.log("\nAll Poseidon-Merkle TS tests passed.");
