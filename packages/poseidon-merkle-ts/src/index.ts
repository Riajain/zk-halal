import { poseidon2, poseidon3, poseidon4 } from "poseidon-lite";
import {
  CATEGORY_CODE,
  CHAIN_TAG_BYTE,
  DOMAIN_TAG,
  type ChainTag,
  type Category,
  type LabelInclusionProof,
  type LabelLeaf,
} from "@zk-halal/shared-types";

// BN254 scalar field modulus — Poseidon operates here.
const FIELD_MODULUS =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;

const DOMAIN_TAG_FIELD: bigint = bytesToField(new TextEncoder().encode(DOMAIN_TAG));

/** Reduce arbitrary bytes into a single BN254 field element. */
export function bytesToField(bytes: Uint8Array): bigint {
  let acc = 0n;
  for (const b of bytes) acc = (acc * 256n + BigInt(b)) % FIELD_MODULUS;
  return acc;
}

export function fieldToHex(f: bigint): string {
  return "0x" + f.toString(16).padStart(64, "0");
}

export function hexToField(hex: string): bigint {
  const stripped = hex.startsWith("0x") ? hex.slice(2) : hex;
  return BigInt("0x" + stripped) % FIELD_MODULUS;
}

/** Decode hex / base58 wallet address into a field element. */
export function addressToField(address: string, chain: ChainTag): bigint {
  if (chain === "EVM_MAINNET") {
    const hex = address.startsWith("0x") ? address.slice(2) : address;
    return BigInt("0x" + hex.toLowerCase()) % FIELD_MODULUS;
  }
  // Solana: base58 → bytes → field
  const bytes = base58Decode(address);
  return bytesToField(bytes);
}

/**
 * Leaf hash matches the Rust impl exactly:
 *   Poseidon4(DOMAIN, chain_tag_byte, address_field, category_code)
 */
export function hashLeaf(leaf: LabelLeaf): bigint {
  const chainField = BigInt(CHAIN_TAG_BYTE[leaf.chain]);
  const addrField = addressToField(leaf.address, leaf.chain);
  const catField = BigInt(CATEGORY_CODE[leaf.category]);
  return poseidon4([DOMAIN_TAG_FIELD, chainField, addrField, catField]);
}

/** Inner node hash:  Poseidon2(left, right). Matches Rust. */
export function hashInner(left: bigint, right: bigint): bigint {
  return poseidon2([left, right]);
}

/**
 * Commitment_C = Poseidon3(DOMAIN, address_field, salt_field). Matches Rust.
 */
export function commitmentC(address: string, chain: ChainTag, saltHex: string): bigint {
  const addrField = addressToField(address, chain);
  const saltField = hexToField(saltHex);
  return poseidon3([DOMAIN_TAG_FIELD, addrField, saltField]);
}

/** C_oracle = Poseidon3(DOMAIN, address_field, salt_oracle_field). */
export function commitmentOracle(address: string, chain: ChainTag, saltOracleHex: string): bigint {
  const addrField = addressToField(address, chain);
  const saltField = hexToField(saltOracleHex);
  return poseidon3([DOMAIN_TAG_FIELD, addrField, saltField]);
}

/** Nullifier = Poseidon4(DOMAIN, address_field, epoch, context_id_field). */
export function nullifier(
  address: string,
  chain: ChainTag,
  epoch: number,
  contextId: string,
): bigint {
  const addrField = addressToField(address, chain);
  const ctxField = bytesToField(new TextEncoder().encode(contextId));
  return poseidon4([DOMAIN_TAG_FIELD, addrField, BigInt(epoch), ctxField]);
}

// ---------- Sparse Merkle Tree (sorted by leaf hash) ----------

export interface MerkleTree {
  root: bigint;
  leaves: bigint[];
  // levels[0] = leaves; levels[depth] = [root]
  levels: bigint[][];
  depth: number;
  leafIndex: Map<string, number>;  // leafHex → original index
}

/**
 * Build a Merkle tree over the provided leaves. Unbalanced trees are padded
 * with the zero field element. The Rust circuit uses the exact same construction.
 */
export function buildTree(leaves: bigint[]): MerkleTree {
  if (leaves.length === 0) {
    return {
      root: 0n,
      leaves: [],
      levels: [[]],
      depth: 0,
      leafIndex: new Map(),
    };
  }
  // Pad to next power of two
  const depth = Math.max(1, Math.ceil(Math.log2(leaves.length)));
  const padded = leaves.slice();
  while (padded.length < (1 << depth)) padded.push(0n);

  const levels: bigint[][] = [padded];
  for (let d = 0; d < depth; d++) {
    const prev = levels[d];
    const next: bigint[] = [];
    for (let i = 0; i < prev.length; i += 2) {
      next.push(hashInner(prev[i], prev[i + 1]));
    }
    levels.push(next);
  }

  const leafIndex = new Map<string, number>();
  leaves.forEach((l, i) => leafIndex.set(fieldToHex(l), i));

  return { root: levels[depth][0], leaves, levels, depth, leafIndex };
}

/** Generate an inclusion proof. Returns null if the leaf is not in the tree. */
export function generateProof(tree: MerkleTree, leafHash: bigint): LabelInclusionProof | null {
  const idx = tree.leafIndex.get(fieldToHex(leafHash));
  if (idx === undefined) return null;

  const siblings: string[] = [];
  let pathBits = 0;
  let cursor = idx;
  for (let d = 0; d < tree.depth; d++) {
    const sibIdx = cursor ^ 1;
    siblings.push(fieldToHex(tree.levels[d][sibIdx]));
    pathBits |= (cursor & 1) << d;
    cursor >>= 1;
  }

  // NB: leaf is filled in by the caller (who knows the LabelLeaf object).
  return { leaf: undefined as unknown as LabelLeaf, siblings, pathBits };
}

/** Verify an inclusion proof off-chain. */
export function verifyProof(rootHex: string, proof: LabelInclusionProof): boolean {
  let cursor = hashLeaf(proof.leaf);
  for (let d = 0; d < proof.siblings.length; d++) {
    const sib = hexToField(proof.siblings[d]);
    const goRight = (proof.pathBits >> d) & 1;
    cursor = goRight ? hashInner(sib, cursor) : hashInner(cursor, sib);
  }
  return fieldToHex(cursor) === rootHex;
}

// ---------- Helpers ----------

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58Decode(s: string): Uint8Array {
  const map = new Map<string, number>();
  for (let i = 0; i < BASE58_ALPHABET.length; i++) map.set(BASE58_ALPHABET[i], i);
  let num = 0n;
  for (const ch of s) {
    const v = map.get(ch);
    if (v === undefined) throw new Error(`bad base58 char: ${ch}`);
    num = num * 58n + BigInt(v);
  }
  // Convert to bytes, big-endian
  const bytes: number[] = [];
  while (num > 0n) {
    bytes.unshift(Number(num & 0xffn));
    num >>= 8n;
  }
  // Leading '1's = leading zero bytes
  for (const ch of s) {
    if (ch === "1") bytes.unshift(0);
    else break;
  }
  return Uint8Array.from(bytes);
}

export { Category, LabelLeaf };
