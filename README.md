# zk-halal

Zero-knowledge proofs of crypto-wallet Sharia compliance.

A user proves "I own a Sharia-compliant wallet" to a counterparty **without revealing which wallet they own**. v1 covers Ethereum mainnet + Solana. PoC quality: trusted oracle for chain data, trusted registry signer for labels.

## What's in the box

```
zk-halal/
├── apps/
│   ├── web/                # Next.js demo frontend
│   └── prover-api/         # Fastify orchestrator
├── services/
│   ├── labels-registry/    # screener ingest + Poseidon-Merkle + signer
│   └── chain-data-oracle/  # EVM + Solana fetchers + signer
├── circuits/
│   ├── compliance-circuit/ # SP1 zkVM program
│   └── host/               # SP1 host runner binary
├── packages/
│   ├── shared-types/       # canonical TS types
│   └── poseidon-merkle-ts/ # Poseidon-Merkle TS (must match Rust)
├── contracts/              # (stretch) Solidity Groth16 verifier
└── docs/                   # threat model + demo script
```

## Quickstart (local)

Prereqs: Node 20+, pnpm 9+, Rust 1.81+, [SP1 toolchain](https://docs.succinct.xyz/getting-started/install.html).

```bash
pnpm install
cargo build --release

# Run the three services (in three terminals)
pnpm registry:dev   # labels-registry  → :4001
pnpm oracle:dev     # chain-data-oracle → :4002
pnpm api:dev        # prover-api       → :4003
pnpm web:dev        # web demo         → :3000
```

## How it works (1-paragraph)

`labels-registry` snapshots a Sharia screener (CryptoHalal) into a signed Poseidon-Merkle root every epoch. `chain-data-oracle` fetches a wallet's balances + recent protocol interactions, normalizes them, and signs the blob bound to a hidden commitment of the wallet. The user signs a challenge with their wallet key, hands everything to `prover-api`, which runs the `compliance-circuit` in SP1 to produce a Groth16 proof that the wallet is HALAL / HARAM / INCONCLUSIVE — **without revealing which wallet was screened**.

## Honest limitations

See `docs/threat-model.md`. tl;dr: anonymity set is bounded by the oracle's attested set, the oracle is trusted, the registry is single-signer, and the lookback window is 30 days.

## License

MIT
