# Demo script

End-to-end walkthrough of the zk-halal PoC. Targets a fresh laptop with no prior setup.

## Prereqs

```bash
# Node 20+ and pnpm 9+
nvm install 20 && npm install -g pnpm@9

# Rust 1.81+ via rustup
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
rustup install 1.81.0

# SP1 toolchain
curl -L https://sp1up.succinct.xyz | bash
sp1up
```

## One-time setup

```bash
cd ~/ria_workspace/dubai/zk-halal
pnpm install                    # installs the JS/TS workspace
cargo build --release           # compiles the SP1 host + program
```

Both keys (registry signer + chain-data-oracle) auto-derive from a fixed seed for dev. To use real keys, export:

```bash
export REGISTRY_PRIVATE_KEY_HEX=0x...
export ORACLE_PRIVATE_KEY_HEX=0x...
```

## Run the four processes

In four separate terminals:

```bash
# T1
pnpm registry:dev               # → :4001

# T2
pnpm oracle:dev                 # → :4002
# Optional live data:
# ALCHEMY_API_KEY=... HELIUS_API_KEY=... pnpm oracle:dev

# T3
pnpm api:dev                    # → :4003

# T4
pnpm web:dev                    # → :3000
```

## Demo flow (golden path)

1. Open <http://localhost:3000>.
2. Connect EVM wallet (MetaMask). Click **Screen this wallet**.
3. Sign the challenge prompt.
4. UI shows "Generating proof — typically 30s–3min".
5. Verdict renders with `commitment_C`, snapshot root, nullifier, epoch.
6. Click **Copy proof JSON** or scan the QR — that artifact is the shareable proof.

## Smoke tests (without UI)

```bash
# 1. Halal EVM fixture wallet (holds WBTC + USDC only)
curl -X POST http://localhost:4002/activity \
  -H 'content-type: application/json' \
  -d '{"chain":"EVM_MAINNET","address":"0x1111111111111111111111111111111111111111","saltOracleHex":"0x'"$(printf '%064d' 0)"'"}' | jq .

# 2. Haram EVM fixture wallet (Aave lender)
curl -X POST http://localhost:4002/activity \
  -H 'content-type: application/json' \
  -d '{"chain":"EVM_MAINNET","address":"0x2222222222222222222222222222222222222222","saltOracleHex":"0x'"$(printf '%064d' 0)"'"}' | jq .

# 3. Registry manifest
curl http://localhost:4001/manifest | jq .
```

## Expected outcomes

| Fixture address | Chain | Expected verdict | Why |
|---|---|---|---|
| `0x1111…1111` | EVM | HALAL | WBTC + USDC, no flagged interactions |
| `0x2222…2222` | EVM | HARAM | Aave V3 lending pool (RIBA) |
| `0x3333…3333` | EVM | INCONCLUSIVE | Holds unlabeled token above dust |
| `AaAa…AaA` | Solana | HALAL | wSOL + USDC |
| `BbBb…BbB` | Solana | HARAM | Mango perps (GHARAR) |

## Common issues

- **`compliance-host: not found`** — ensure `cargo build --release` finished and `target/release/compliance-host` exists. Set `SP1_HOST_BIN` if your build path differs.
- **SP1 prove takes > 5 min** — switch to `SP1_PROVER=network` to use Succinct's prover network, or run on a GPU box. For dev iteration, `SP1_PROVER=mock` skips the real prover entirely.
- **Solana ed25519 signature rejected** — check that `bytesToHex` in the frontend produces lowercase hex with no `0x` prefix double-up.
