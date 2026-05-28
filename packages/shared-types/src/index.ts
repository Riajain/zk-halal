// Canonical wire types shared across the labels-registry, chain-data-oracle,
// prover-api, web frontend, and SP1 host. These structs are encoded as JSON
// when crossing process boundaries; the Rust host deserializes them into
// matching serde-tagged structs in `circuits/host/src/io.rs`.

// ---------- Chain identifiers ----------

/** Compact chain identifier. Solana uses 0xS01ANA (sentinel) since it has no chain ID. */
export type ChainTag = "EVM_MAINNET" | "SOLANA_MAINNET";

export const CHAIN_TAG_BYTE: Record<ChainTag, number> = {
  EVM_MAINNET: 0x01,
  SOLANA_MAINNET: 0x02,
};

// ---------- Categories the screener can assign ----------

/**
 * Six categories. HARAM categories cause a HARAM verdict;
 * UNKNOWN above a dust threshold causes INCONCLUSIVE.
 */
export type Category =
  | "HALAL"
  | "RIBA"            // interest-bearing
  | "MAYSIR"          // gambling / pure speculation
  | "GHARAR"          // excessive uncertainty (e.g. perps)
  | "PROHIBITED_IND"  // alcohol, pork, adult, etc.
  | "MIXER"
  | "UNKNOWN";

export const CATEGORY_CODE: Record<Category, number> = {
  HALAL: 0,
  RIBA: 1,
  MAYSIR: 2,
  GHARAR: 3,
  PROHIBITED_IND: 4,
  MIXER: 5,
  UNKNOWN: 6,
};

export const HARAM_CATEGORIES: Category[] = [
  "RIBA", "MAYSIR", "GHARAR", "PROHIBITED_IND", "MIXER",
];

// ---------- Final verdict ----------

export type Verdict = "HALAL" | "HARAM" | "INCONCLUSIVE";

export const VERDICT_CODE: Record<Verdict, number> = {
  HALAL: 0,
  HARAM: 1,
  INCONCLUSIVE: 2,
};

// ---------- Labels registry ----------

/**
 * A single leaf in the labels Merkle tree.
 * Leaf hash = Poseidon("zk-halal-v1" || chain_tag || address_bytes || category_code).
 */
export interface LabelLeaf {
  chain: ChainTag;
  /** 0x-prefixed hex for EVM (20 bytes), base58 for Solana (32 bytes). */
  address: string;
  category: Category;
  /** Free-text source attribution. */
  source: string;
}

export interface SnapshotManifest {
  epoch: number;                // floor(unix_time / 86400)
  rootHex: string;              // 32-byte Poseidon root, 0x-prefixed
  leafCount: number;
  /** ECDSA(secp256k1) signature over keccak256(rootHex || epoch || "snapshot-v1"). */
  signature: string;            // 0x-prefixed compact signature, 65 bytes (r||s||v)
  signerPubkey: string;         // 0x-prefixed uncompressed, 65 bytes
  generatedAt: string;          // ISO timestamp (metadata only, not signed)
}

export interface LabelInclusionProof {
  leaf: LabelLeaf;
  /** Sibling hashes, root → leaf order. */
  siblings: string[];
  /** Bit string LSB→MSB: 0 = current node is left child, 1 = right. */
  pathBits: number;
}

// ---------- Chain data oracle ----------

export interface TokenBalance {
  /** EVM contract address or Solana mint. */
  tokenAddress: string;
  /** Decimal amount as string (atomic units, no decimals applied). */
  amount: string;
}

export interface ProtocolInteraction {
  /** EVM contract address or Solana program ID. */
  protocolAddress: string;
  /** Number of interactions in the lookback window. */
  count: number;
  /** Block height (EVM) or slot (Solana) of most recent interaction. */
  lastSeen: number;
}

export interface WalletActivity {
  chain: ChainTag;
  /** The wallet whose activity this represents. Sensitive — only the oracle and the user see this. */
  address: string;
  epoch: number;
  /** End of lookback window (block height or slot). */
  asOf: number;
  balances: TokenBalance[];
  interactions: ProtocolInteraction[];
}

export interface SignedActivity {
  activity: WalletActivity;
  /**
   * 32-byte hex, 0x-prefixed. cOracle = Poseidon("zk-halal-v1" || address || saltOracle).
   * The oracle binds its signature to this commitment so the blob cannot be replayed against
   * a different `commitment_C` — the in-circuit equality check ties them together.
   */
  cOracleHex: string;
  /** ECDSA(secp256k1) over keccak256(canonical(activity) || cOracleHex || "activity-v1"). */
  signature: string;
  signerPubkey: string;
}

// ---------- Prover-api request / response ----------

export interface ScreenRequest {
  chain: ChainTag;
  /** 0x-prefixed hex for EVM (20B), base58 for Solana (32B). */
  address: string;
  /** Wallet signature over the challenge. Hex-encoded. */
  ownershipSignature: string;
  /** Wallet pubkey (needed for ed25519/secp256k1 verify in the circuit). */
  ownershipPubkey: string;
  /** 32-byte hex, 0x-prefixed. Generated client-side. */
  salt: string;
  saltOracle: string;
  /** Context label, e.g. "demo.zk-halal.io"; mixed into the nullifier. */
  contextId: string;
}

export interface ScreenResponse {
  jobId: string;
}

export interface ProofPublicInputs {
  commitmentCHex: string;
  verdict: Verdict;
  epoch: number;
  chainTag: ChainTag;
  snapshotRootHex: string;
  oraclePubkey: string;
  registryPubkey: string;
  nullifierHex: string;
}

export interface ProofResult {
  status: "pending" | "ready" | "failed";
  publicInputs?: ProofPublicInputs;
  /** Groth16 proof bytes, base64. */
  proofB64?: string;
  error?: string;
}

// ---------- Circuit input (handed to SP1 host as JSON) ----------

/**
 * Single document that the SP1 host reads on stdin. This is the union of all
 * private inputs the circuit needs to construct + verify the public outputs.
 */
export interface CircuitInput {
  // Public inputs the prover commits to publicly
  commitmentCHex: string;
  epoch: number;
  chainTag: ChainTag;
  contextId: string;
  oraclePubkey: string;
  registryPubkey: string;
  snapshotRootHex: string;

  // Private inputs (witness)
  address: string;
  salt: string;
  saltOracle: string;
  ownershipSignature: string;
  ownershipPubkey: string;
  signedActivity: SignedActivity;
  registrySignature: string;
  inclusionProofs: LabelInclusionProof[];
  /** Atomic-unit dust threshold; balances/interactions of UNKNOWN tokens below this don't trigger INCONCLUSIVE. */
  dustThreshold: string;
}

// ---------- Constants ----------

export const DOMAIN_TAG = "zk-halal-v1";
export const DEFAULT_DUST_THRESHOLD = "1000000"; // 1 USDC-equivalent (6 decimals)
export const SECONDS_PER_EPOCH = 86_400;

export function currentEpoch(now: Date = new Date()): number {
  return Math.floor(now.getTime() / 1000 / SECONDS_PER_EPOCH);
}
