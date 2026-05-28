//! SP1 host runner.
//!
//! Reads a JSON `CircuitInput` document on stdin, invokes the SP1 prover with
//! a Groth16 wrap, and emits `{ "proof_b64": "...", "public_inputs": {...} }`
//! on stdout. The `prover-api` service shells out to this binary.
//!
//! Usage:
//!   echo '<json>' | compliance-host > result.json
//!
//! Env:
//!   SP1_PROVER          = "local" (default) | "network" | "mock"
//!   SP1_PROVER_NETWORK_RPC, NETWORK_PRIVATE_KEY (only when SP1_PROVER=network)

mod input;

use anyhow::{Context, Result};
use input::{CircuitInputJson, RustCircuitInput};
use sp1_sdk::{include_elf, Elf, HashableKey, Prover, ProverClient, ProvingKey, SP1Stdin};
use std::io::{self, Read, Write};

/// Embedded ELF of the compliance-circuit (built by build.rs).
pub const COMPLIANCE_ELF: Elf = include_elf!("compliance-circuit");

#[tokio::main]
async fn main() -> Result<()> {
    sp1_sdk::utils::setup_logger();

    // -------- 1. Read JSON input --------
    let mut buf = String::new();
    io::stdin()
        .read_to_string(&mut buf)
        .context("failed reading JSON from stdin")?;
    let raw: CircuitInputJson =
        serde_json::from_str(&buf).context("failed parsing CircuitInput JSON")?;
    let circuit_input: RustCircuitInput = raw.into_rust().context("failed converting witness")?;

    // -------- 2. Prepare SP1 stdin --------
    let mut stdin = SP1Stdin::new();
    stdin.write(&circuit_input.witness);

    // -------- 3. Prove --------
    let client = ProverClient::from_env().await;
    let pk = client.setup(COMPLIANCE_ELF).await.context("setup")?;
    let vk = pk.verifying_key().clone();
    eprintln!("vkey (sha256): {}", vk.bytes32());

    let mode = std::env::var("SP1_PROVER").unwrap_or_else(|_| "local".to_string());
    eprintln!("prover mode: {mode}");

    let mut proof = client
        .prove(&pk, stdin)
        .await
        .context("prove failed")?;

    if mode != "mock" {
        // Optional self-verify; signature takes an optional StatusCode in v6.
        client
            .verify(&proof, &vk, None)
            .context("self-verify failed")?;
    }

    // -------- 4. Decode public values --------
    // Order matches sp1_zkvm::io::commit calls in compliance-circuit/src/main.rs:
    //   commitment_c (32B), verdict (u8), epoch (u64), chain_tag (u8),
    //   snapshot_root (32B), oracle_pubkey (slice), registry_pubkey (slice),
    //   nullifier (32B).
    let commitment_c_bytes = proof.public_values.read::<[u8; 32]>();
    let verdict_code = proof.public_values.read::<u8>();
    let epoch_out = proof.public_values.read::<u64>();
    let chain_tag_out = proof.public_values.read::<u8>();
    let snapshot_root_bytes = proof.public_values.read::<[u8; 32]>();
    let oracle_pubkey_out = proof.public_values.read::<Vec<u8>>();
    let registry_pubkey_out = proof.public_values.read::<Vec<u8>>();
    let nullifier_bytes = proof.public_values.read::<[u8; 32]>();

    // -------- 5. Emit result --------
    use base64::Engine;
    let bytes = bincode::serialize(&proof).context("serializing proof")?;
    let proof_b64 = base64::engine::general_purpose::STANDARD.encode(bytes);

    let mut public_inputs = circuit_input.public_inputs;
    public_inputs.verdict_code = verdict_code;

    let out = serde_json::json!({
        "proof_b64": proof_b64,
        "public_inputs": public_inputs,
        "vkey": vk.bytes32(),
        "circuit_outputs": {
            "commitment_c_hex": format!("0x{}", hex::encode(commitment_c_bytes)),
            "verdict_code": verdict_code,
            "epoch": epoch_out,
            "chain_tag": chain_tag_out,
            "snapshot_root_hex": format!("0x{}", hex::encode(snapshot_root_bytes)),
            "oracle_pubkey_hex": format!("0x{}", hex::encode(oracle_pubkey_out)),
            "registry_pubkey_hex": format!("0x{}", hex::encode(registry_pubkey_out)),
            "nullifier_hex": format!("0x{}", hex::encode(nullifier_bytes)),
        }
    });
    let stdout = io::stdout();
    let mut handle = stdout.lock();
    handle
        .write_all(serde_json::to_string(&out)?.as_bytes())
        .context("writing stdout")?;
    Ok(())
}
