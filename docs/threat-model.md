# zk-halal threat model (PoC)

This document explains what the system protects against, what it does **not**, and the trust assumptions a verifier of a zk-halal proof must accept.

## The statement being proved

> "Somebody who knows the private key of an address `A` is showing that the wallet
> at `A`, as seen by the chain-data oracle at epoch `E`, contained only Sharia-compliant
> exposures (per the labels-registry snapshot at epoch `E`)."

Public inputs the verifier sees:

- `commitment_C` — a hiding commitment to `A`
- `verdict` ∈ {HALAL, HARAM, INCONCLUSIVE}
- `epoch` — quantized day-bucket of the snapshot
- `chain_tag` — EVM_MAINNET or SOLANA_MAINNET
- `snapshot_root` — Poseidon Merkle root of the labels registry at `epoch`
- `oracle_pubkey`, `registry_pubkey` — the keys whose signatures the circuit verified
- `nullifier` — `Poseidon(DOMAIN || A || epoch || context_id)`

What the verifier does **not** see: the address `A`, the salt, the actual balances and interactions, or which leaves of the registry were referenced.

## Trust assumptions

A verifier must trust three things for the verdict to be meaningful:

1. **The labels registry signer** — the registry's key holder is honest, and the
   labels themselves (HALAL/RIBA/MAYSIR/…) reflect genuine Sharia-compliance
   rulings. In the PoC the labels are seeded from publicly published rulings
   (Sharlife, CryptoHalal, IFG) — see `services/labels-registry/src/screeners/seed.ts`
   for attribution per leaf.
2. **The chain-data oracle** — the oracle truthfully reports a wallet's balances
   and recent interactions. In the PoC it queries Alchemy + Helius; in production
   this becomes a ZK coprocessor (Brevis / Axiom) that proves the chain data
   against block headers.
3. **The ZK circuit + proving system** — SP1 v4 with Groth16 wrap; soundness rests
   on the BN254 discrete-log assumption and the trusted-setup ceremony.

## What's hidden / not hidden

| Field | Hidden? | Notes |
|---|---|---|
| Wallet address `A` | ✅ | Only `commitment_C` is public |
| Balances and protocol interactions | ✅ | Not exposed in public inputs |
| Which registry leaves were referenced | ✅ | Inclusion proofs are witness only |
| `verdict` | ❌ | Public — the whole point |
| `epoch` | ❌ | Public — needed for replay protection |
| `chain_tag` | ❌ | Public in v1; can be hidden in v2 via combined-root |

## Anonymity set

A `commitment_C` is unlinkable to `A` only within the set of addresses for which the oracle has produced a signed `SignedActivity` at this epoch. The verifier's posterior on which wallet was screened narrows to:

  `{ a : oracle has attested to a in epoch E }`

For the PoC demo this set is small (low single-digits of organic users). Two mitigations:

1. **Pre-seeded attestations** — the oracle's daily snapshot pre-signs activity blobs for the top ~10k Ethereum and Solana wallets (by ETH and SOL balance), inflating the anonymity set even when nobody is using the demo.
2. **Honest framing** — the demo's UI states the current epoch's attested set size so a relying party can reason about the privacy guarantee.

The PoC does NOT solve the "the oracle sees the address" problem — the oracle itself can deanonymize. In production this is addressed by switching the oracle for a ZK coprocessor.

## What the circuit does NOT prove

- It does not prove the wallet has any minimum balance, age, or history.
- It does not prove the user is the legitimate owner — only that someone holding the private key signed the challenge. A wallet that has been delegated to a custodian can produce a valid proof on the custodian's behalf.
- It does not catch haram interactions older than the lookback window (30 days in the PoC).
- It does not catch tokens not in the labels registry — they default to UNKNOWN, which produces an INCONCLUSIVE verdict, not HARAM.
- It does not protect against the registry signer colluding with a user to backdate or whitelist a haram protocol.

## Replay & linkability

- **Per-epoch double-claim** — the nullifier `Poseidon(DOMAIN || A || epoch || context_id)` is deterministic. A verifier that records seen nullifiers prevents the same address from being used twice for the same context within one epoch.
- **Cross-verifier linkability** — different `context_id` values give different nullifiers. A user proving to multiple counterparties stays unlinkable across them.
- **Cross-epoch linkability** — `commitment_C` is freshly randomized via `salt` per proof, so two proofs from the same wallet at different epochs are unlinkable via the public inputs.

## Known PoC limitations

These are explicit choices to keep the PoC shippable in a few weeks:

1. Oracle and registry are each single-signer (no multisig).
2. Lookback window is 30 days.
3. Token identity is matched by `(chain_id, contract_address)`; bridged USDC vs native USDC are different leaves and need explicit per-chain seeding.
4. Solana ed25519 ownership signature is verified in-circuit via SP1's ed25519 precompile. If the precompile underperforms on target hardware (see Week 0 in the plan), the system falls back to an off-circuit verify + secondary attestation by the prover-api — adding a trust assumption documented at proof-generation time.
5. Screener license terms (Sharlife, CryptoHalal, IFG) restrict redistribution. The seed list in this repo is for demo only; before public deployment, confirm rights with each screener and add per-leaf attribution to the inclusion-proof responses.
6. No on-chain verifier deployed in v1; off-chain TS/Rust verify only. The Groth16 wrap means a Solidity verifier is a straightforward Week-3 stretch goal.
