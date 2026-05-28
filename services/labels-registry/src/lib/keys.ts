// Single signing key for the PoC. In production this becomes a 2-of-3 multisig
// over the snapshot root (docs/threat-model.md "Registry single signer" limitation).
//
// Reads from REGISTRY_PRIVATE_KEY_HEX; if absent, derives a deterministic dev key
// from REGISTRY_KEY_SEED ("dev-only-do-not-use" by default) so local runs are
// reproducible without secrets.

import { keccak_256 } from "@noble/hashes/sha3";
import { hexToBytes } from "@noble/hashes/utils";
import secp256k1 from "secp256k1";

export interface RegistryKey {
  privateKeyBytes: Uint8Array;
  publicKeyBytesUncompressed: Uint8Array; // 65 bytes, leading 0x04
}

let cached: RegistryKey | null = null;

export function getRegistryKey(): RegistryKey {
  if (cached) return cached;

  const fromEnv = process.env.REGISTRY_PRIVATE_KEY_HEX;
  let privateKeyBytes: Uint8Array;
  if (fromEnv) {
    privateKeyBytes = hexToBytes(fromEnv.replace(/^0x/, ""));
  } else {
    const seed = process.env.REGISTRY_KEY_SEED ?? "dev-only-do-not-use";
    privateKeyBytes = keccak_256(new TextEncoder().encode("registry|" + seed));
  }
  if (!secp256k1.privateKeyVerify(privateKeyBytes)) {
    throw new Error("derived registry key failed secp256k1 validation");
  }
  const publicKeyBytesUncompressed = secp256k1.publicKeyCreate(privateKeyBytes, false);
  cached = { privateKeyBytes, publicKeyBytesUncompressed };
  return cached;
}
