// Canonical encoding + signing of WalletActivity. The exact byte layout MUST
// match the host's `canonical_activity_bytes` in circuits/host/src/input.rs.
//
// Format:
//   canonical_json = JSON.stringify({chain, address, epoch, asOf, balances, interactions})
//   message        = sha256( canonical_json || c_oracle_bytes || "activity-v1" )
//   signature      = secp256k1.sign(message)
//
// `c_oracle` binds the signature to a per-user salt the oracle receives from the
// request; this prevents the signed blob from being reused against a different
// commitment_C.

import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
import secp256k1 from "secp256k1";
import {
  commitmentOracle,
  fieldToHex,
} from "@zk-halal/poseidon-merkle-ts";
import type {
  ChainTag,
  SignedActivity,
  WalletActivity,
} from "@zk-halal/shared-types";
import { getOracleKey } from "./lib/keys.js";

export function canonicalActivityBytes(activity: WalletActivity): Uint8Array {
  // Sorted-key compact JSON. serde_json on the host produces matching bytes
  // because `serde_json::Value`'s default Map is `BTreeMap`-backed (sorted).
  const ordered = {
    address: activity.address,
    asOf: activity.asOf,
    balances: activity.balances.map((b) => ({
      amount: b.amount,
      tokenAddress: b.tokenAddress,
    })),
    chain: activity.chain,
    epoch: activity.epoch,
    interactions: activity.interactions.map((i) => ({
      count: i.count,
      lastSeen: i.lastSeen,
      protocolAddress: i.protocolAddress,
    })),
  };
  return new TextEncoder().encode(JSON.stringify(ordered));
}

export function signActivity(
  activity: WalletActivity,
  saltOracleHex: string,
): SignedActivity {
  const cOracle = commitmentOracle(activity.address, activity.chain, saltOracleHex);
  const cOracleHex = fieldToHex(cOracle);

  const canonical = canonicalActivityBytes(activity);
  const cOracleBytes = hexToBytes(cOracleHex.slice(2));
  const tag = new TextEncoder().encode("activity-v1");

  const message = new Uint8Array(canonical.length + cOracleBytes.length + tag.length);
  message.set(canonical, 0);
  message.set(cOracleBytes, canonical.length);
  message.set(tag, canonical.length + cOracleBytes.length);
  const digest = sha256(message);

  const key = getOracleKey();
  const { signature, recid } = secp256k1.ecdsaSign(digest, key.privateKeyBytes);
  const compact = new Uint8Array(65);
  compact.set(signature, 0);
  compact[64] = recid;

  return {
    activity,
    cOracleHex,
    signature: "0x" + bytesToHex(compact),
    signerPubkey: "0x" + bytesToHex(key.publicKeyBytesUncompressed),
  };
}

export function _chainTag(c: ChainTag): ChainTag {
  return c; // re-export shim for the index server
}
