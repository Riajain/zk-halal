// End-to-end smoke: generates a fresh secp256k1 keypair, derives an EVM address
// matching a halal fixture, signs the exact Poseidon-derived challenge the
// circuit expects, submits to /screen, polls /proof/:jobId, and reports the
// verdict. Run with SP1_PROVER=mock on the prover-api process for ~10s prove.

import { keccak_256 } from "@noble/hashes/sha3";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex } from "@noble/hashes/utils";
import secp256k1 from "secp256k1";
import { request } from "undici";
import {
  commitmentC,
  fieldToHex,
  hexToField,
} from "@zk-halal/poseidon-merkle-ts";
import {
  currentEpoch,
  type ProofResult,
  type ScreenRequest,
  type ScreenResponse,
} from "@zk-halal/shared-types";
import { poseidon3 } from "poseidon-lite";

const REGISTRY = "http://127.0.0.1:4001";
const API = "http://127.0.0.1:4003";

function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
  return out;
}

function fieldToBytes(field: bigint): Uint8Array {
  const hex = field.toString(16).padStart(64, "0");
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

// BN254 field modulus mirrors poseidon-merkle-ts/src/index.ts
const FIELD_MODULUS =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;

function bytesToFieldBE(bytes: Uint8Array): bigint {
  let acc = 0n;
  for (const b of bytes) acc = (acc * 256n + BigInt(b)) % FIELD_MODULUS;
  return acc;
}

const DOMAIN_FIELD = bytesToFieldBE(new TextEncoder().encode("zk-halal-v1"));

async function main() {
  // 1. Get current epoch from registry
  const manifestRes = await request(`${REGISTRY}/manifest`);
  const manifest = (await manifestRes.body.json()) as { epoch: number; rootHex: string };
  const epoch = manifest.epoch;
  console.log(`[1] epoch=${epoch} snapshotRoot=${manifest.rootHex.slice(0, 20)}…`);

  // 2. To avoid generating a fresh wallet with no on-chain activity, target the
  //    halal fixture address 0x1111…1111 directly. We need to find the private
  //    key whose keccak(pubkey)[-20:] == 0x11..11; that's intractable. So
  //    instead use a fresh random key and target an UNKNOWN wallet — the
  //    fixture map will return {balances: [], interactions: []}, and the
  //    verdict will be HALAL (no exposures, no unknown above dust).
  const sk = randomBytes(32);
  while (!secp256k1.privateKeyVerify(sk)) {
    sk.set(randomBytes(32));
  }
  const pkUncompressed = secp256k1.publicKeyCreate(sk, false); // 65 bytes
  const pkXy = pkUncompressed.slice(1); // strip 0x04
  const addrBytes = keccak_256(pkXy).slice(-20);
  const address = "0x" + bytesToHex(addrBytes);
  console.log(`[2] generated wallet ${address}`);

  // 3. Choose salts, commitment, challenge
  const salt = "0x" + bytesToHex(randomBytes(32));
  const saltOracle = "0x" + bytesToHex(randomBytes(32));
  const cC = commitmentC(address, "EVM_MAINNET", salt);
  console.log(`[3] commitment_C = ${fieldToHex(cC).slice(0, 20)}…`);

  // challenge = Poseidon3(DOMAIN, commitment_C, epoch)
  const challengeField = poseidon3([DOMAIN_FIELD, cC, BigInt(epoch)]);
  const challengeBytes = fieldToBytes(challengeField);

  // The circuit uses verify_prehash — it treats the 32-byte challengeBytes
  // AS the ECDSA digest. So we sign challengeBytes directly (no SHA256).
  const { signature, recid } = secp256k1.ecdsaSign(challengeBytes, sk);
  const compactSig = new Uint8Array(65);
  compactSig.set(signature, 0);
  compactSig[64] = recid;
  console.log(`[4] signed challenge (sig ${compactSig.length} bytes)`);

  // 4. Submit to /screen
  const req: ScreenRequest = {
    chain: "EVM_MAINNET",
    address,
    ownershipSignature: "0x" + bytesToHex(compactSig),
    ownershipPubkey: "0x" + bytesToHex(pkUncompressed),
    salt,
    saltOracle,
    contextId: "smoke.zk-halal.io",
  };
  console.log(`[5] POST /screen…`);
  const screenRes = await request(`${API}/screen`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(req),
  });
  const { jobId } = (await screenRes.body.json()) as ScreenResponse;
  console.log(`    jobId=${jobId}`);

  // 5. Poll
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const r = await request(`${API}/proof/${jobId}`);
    const result = (await r.body.json()) as ProofResult;
    if (result.status === "ready") {
      console.log(`\n[6] READY in ~${i * 2}s`);
      console.log(`    verdict       = ${result.publicInputs?.verdict}`);
      console.log(`    commitment_C  = ${result.publicInputs?.commitmentCHex}`);
      console.log(`    nullifier     = ${result.publicInputs?.nullifierHex}`);
      console.log(`    snapshot root = ${result.publicInputs?.snapshotRootHex}`);
      return;
    }
    if (result.status === "failed") {
      console.error(`\n[6] FAILED: ${result.error}`);
      process.exit(1);
    }
    process.stdout.write(".");
  }
  console.error("\nTIMEOUT after 240s");
  process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
