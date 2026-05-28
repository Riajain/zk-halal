// Same key-management pattern as labels-registry: env var preferred, deterministic
// dev fallback. The oracle's key is published in the SignedActivity manifest and
// embedded as a public input in every proof — never reuse this key for anything
// else.

import { keccak_256 } from "@noble/hashes/sha3";
import { hexToBytes } from "@noble/hashes/utils";
import secp256k1 from "secp256k1";

export interface OracleKey {
  privateKeyBytes: Uint8Array;
  publicKeyBytesUncompressed: Uint8Array;
}

let cached: OracleKey | null = null;

export function getOracleKey(): OracleKey {
  if (cached) return cached;
  const fromEnv = process.env.ORACLE_PRIVATE_KEY_HEX;
  let privateKeyBytes: Uint8Array;
  if (fromEnv) {
    privateKeyBytes = hexToBytes(fromEnv.replace(/^0x/, ""));
  } else {
    const seed = process.env.ORACLE_KEY_SEED ?? "dev-only-do-not-use";
    privateKeyBytes = keccak_256(new TextEncoder().encode("oracle|" + seed));
  }
  if (!secp256k1.privateKeyVerify(privateKeyBytes)) {
    throw new Error("derived oracle key failed secp256k1 validation");
  }
  const publicKeyBytesUncompressed = secp256k1.publicKeyCreate(privateKeyBytes, false);
  cached = { privateKeyBytes, publicKeyBytesUncompressed };
  return cached;
}
