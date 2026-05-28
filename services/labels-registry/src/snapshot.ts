// Build a snapshot of the labels registry: leaves → Poseidon-Merkle tree →
// sign the (root, epoch) tuple with the registry key. Can be invoked as a CLI
// or imported by the HTTP server.

import { sha256 } from "@noble/hashes/sha2";
import { hexToBytes, bytesToHex } from "@noble/hashes/utils";
import secp256k1 from "secp256k1";
import {
  buildTree,
  fieldToHex,
  hashLeaf,
  generateProof,
} from "@zk-halal/poseidon-merkle-ts";
import {
  currentEpoch,
  type LabelInclusionProof,
  type LabelLeaf,
  type SnapshotManifest,
} from "@zk-halal/shared-types";
import { fetchCryptoHalal } from "./screeners/cryptohalal.js";
import { getRegistryKey } from "./lib/keys.js";

export interface Snapshot {
  manifest: SnapshotManifest;
  leaves: LabelLeaf[];
  /** leafHex → LabelInclusionProof (with `leaf` filled in). */
  proofs: Map<string, LabelInclusionProof>;
}

export async function buildSnapshot(epoch = currentEpoch()): Promise<Snapshot> {
  const leaves = await fetchCryptoHalal();
  const leafHashes = leaves.map(hashLeaf);
  const tree = buildTree(leafHashes);

  const proofs = new Map<string, LabelInclusionProof>();
  leaves.forEach((leaf, i) => {
    const proof = generateProof(tree, leafHashes[i]);
    if (!proof) throw new Error("internal: leaf missing from tree");
    proof.leaf = leaf;
    proofs.set(fieldToHex(leafHashes[i]), proof);
  });

  const rootHex = fieldToHex(tree.root);
  const { signature, signerPubkey } = signRoot(rootHex, epoch);

  const manifest: SnapshotManifest = {
    epoch,
    rootHex,
    leafCount: leaves.length,
    signature,
    signerPubkey,
    generatedAt: new Date().toISOString(),
  };

  return { manifest, leaves, proofs };
}

/**
 * Signs SHA256(root || epoch_be8 || "snapshot-v1") with secp256k1 ECDSA — must
 * exactly match the in-circuit verification in compliance-circuit/src/main.rs.
 */
function signRoot(rootHex: string, epoch: number): { signature: string; signerPubkey: string } {
  const epochBytes = new Uint8Array(8);
  const view = new DataView(epochBytes.buffer);
  view.setBigUint64(0, BigInt(epoch), false);

  const msg = new Uint8Array([
    ...hexToBytes(rootHex.slice(2)),
    ...epochBytes,
    ...new TextEncoder().encode("snapshot-v1"),
  ]);
  // The circuit uses SHA256, not keccak — the registry must use SHA256 too.
  // We re-derive here in case noble swaps APIs.
  const digest = sha256(msg);

  const key = getRegistryKey();
  const { signature, recid } = secp256k1.ecdsaSign(digest, key.privateKeyBytes);
  const compact = new Uint8Array(65);
  compact.set(signature, 0);
  compact[64] = recid;
  return {
    signature: "0x" + bytesToHex(compact),
    signerPubkey: "0x" + bytesToHex(key.publicKeyBytesUncompressed),
  };
}

// CLI entrypoint: `tsx src/snapshot.ts`
if (import.meta.url === `file://${process.argv[1]}`) {
  buildSnapshot().then((snap) => {
    console.log(JSON.stringify(snap.manifest, null, 2));
    console.log(`leaves: ${snap.leaves.length}`);
  });
}
