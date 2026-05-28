//! SP1 zkVM program: prove that a wallet is Sharia-compliant without revealing
//! which wallet was screened. See `/Users/riajain/.claude/plans/implement-a-technical-system-curried-teapot.md`
//! and `docs/threat-model.md` for the full ZK statement and trust model.

#![no_main]

sp1_zkvm::entrypoint!(main);

mod io;
mod poseidon;
mod sigverify;
mod ruleset;

use crate::io::CircuitInput;
use crate::poseidon::{
    commitment_c, commitment_oracle, domain_field, hash_inner, hash_leaf, nullifier_hash,
};
use crate::ruleset::apply_ruleset;
use crate::sigverify::{verify_ed25519, verify_secp256k1};
use ark_bn254::Fr;
use ark_ff::PrimeField;
use sha2::{Digest, Sha256};

const CHAIN_EVM: u8 = 0x01;
const CHAIN_SOLANA: u8 = 0x02;

pub fn main() {
    // -------- 1. Read witness --------
    let input: CircuitInput = sp1_zkvm::io::read();

    // -------- 2. Verify commitment_C = Poseidon(DOMAIN, address, salt) --------
    let address_field = address_to_field(&input.address_bytes, input.chain_tag);
    let salt_field = bytes_to_field(&input.salt);
    let computed_c = commitment_c(address_field, salt_field);
    assert_eq!(
        computed_c, input.commitment_c,
        "commitment_C does not match (address, salt) under the domain tag"
    );

    // -------- 3. Verify C_oracle = Poseidon(DOMAIN, address, salt_oracle) --------
    let salt_oracle_field = bytes_to_field(&input.salt_oracle);
    let c_oracle = commitment_oracle(address_field, salt_oracle_field);

    // -------- 4. Verify wallet ownership signature over challenge --------
    // challenge = Poseidon(DOMAIN, commitment_C, epoch)
    let challenge_field = crate::poseidon::poseidon_3(
        domain_field(),
        input.commitment_c,
        Fr::from(input.epoch),
    );
    let challenge_bytes = field_to_bytes(&challenge_field);

    match input.chain_tag {
        CHAIN_EVM => {
            // Wallet pubkey is uncompressed/compressed secp256k1; address derives from keccak(pubkey)[12..].
            verify_secp256k1(
                &input.ownership_pubkey,
                &challenge_bytes,
                &input.ownership_signature,
            )
            .expect("EVM ownership signature invalid");
            assert!(
                evm_address_matches(&input.ownership_pubkey, &input.address_bytes),
                "EVM pubkey does not derive to the claimed address"
            );
        }
        CHAIN_SOLANA => {
            // Solana pubkey IS the address (32 bytes ed25519 public key).
            assert_eq!(
                input.ownership_pubkey.as_slice(),
                input.address_bytes.as_slice(),
                "Solana pubkey must equal address"
            );
            verify_ed25519(
                &input.ownership_pubkey,
                &challenge_bytes,
                &input.ownership_signature,
            )
            .expect("Solana ownership signature invalid");
        }
        _ => panic!("unknown chain_tag"),
    }

    // -------- 5. Verify oracle signature over signed activity, bound to C_oracle --------
    // Message = SHA256(canonical_activity_bytes || c_oracle || "activity-v1")
    let activity_msg = sha256_concat(&[
        &input.canonical_activity_bytes,
        &field_to_bytes(&c_oracle),
        b"activity-v1",
    ]);
    verify_secp256k1(
        &input.oracle_pubkey,
        &activity_msg,
        &input.oracle_signature,
    )
    .expect("oracle signature on activity invalid");

    // The oracle commits to the same epoch + chain — must match public inputs.
    assert_eq!(input.activity_epoch, input.epoch, "oracle epoch mismatch");
    assert_eq!(input.activity_chain_tag, input.chain_tag, "oracle chain mismatch");

    // -------- 6. Verify registry signature over (snapshot_root || epoch) --------
    let registry_msg = sha256_concat(&[
        &field_to_bytes(&input.snapshot_root),
        &input.epoch.to_be_bytes(),
        b"snapshot-v1",
    ]);
    verify_secp256k1(
        &input.registry_pubkey,
        &registry_msg,
        &input.registry_signature,
    )
    .expect("registry signature on snapshot root invalid");

    // -------- 7. Walk balances + interactions, applying labels --------
    let mut observed_categories: Vec<u8> = Vec::new();
    let mut unknown_above_dust = false;

    for (i, ref_addr) in input.referenced_addresses.iter().enumerate() {
        let proof = &input.inclusion_proofs[i];

        // Reconstruct the leaf hash and walk up.
        let leaf_field = hash_leaf(input.chain_tag, ref_addr, proof.category);
        let computed_root = walk_merkle(leaf_field, &proof.siblings, proof.path_bits);

        if computed_root == input.snapshot_root {
            // Categorized — record the category.
            observed_categories.push(proof.category);
        } else {
            // Token/protocol is not in the registry; check whether the amount exceeds dust.
            if input.referenced_amounts[i] > input.dust_threshold {
                unknown_above_dust = true;
            }
        }
    }

    // -------- 8. Apply ruleset → verdict --------
    let verdict = apply_ruleset(&observed_categories, unknown_above_dust);

    // -------- 9. Compute nullifier = Poseidon(DOMAIN, address, epoch, context_id) --------
    let context_field = bytes_to_field(&input.context_id_bytes);
    let nullifier = nullifier_hash(address_field, input.epoch, context_field);

    // -------- 10. Commit public outputs --------
    // All commits use serde/bincode so the host can read each field as a
    // typed value — including length-prefixed Vec<u8> for the pubkeys.
    sp1_zkvm::io::commit(&field_to_bytes(&input.commitment_c));
    sp1_zkvm::io::commit(&(verdict as u8));
    sp1_zkvm::io::commit(&input.epoch);
    sp1_zkvm::io::commit(&input.chain_tag);
    sp1_zkvm::io::commit(&field_to_bytes(&input.snapshot_root));
    sp1_zkvm::io::commit(&input.oracle_pubkey);
    sp1_zkvm::io::commit(&input.registry_pubkey);
    sp1_zkvm::io::commit(&field_to_bytes(&nullifier));
}

// ---------- helpers ----------

fn walk_merkle(leaf: Fr, siblings: &[[u8; 32]], path_bits: u32) -> Fr {
    let mut cursor = leaf;
    for (d, sib) in siblings.iter().enumerate() {
        let sib_field = bytes_to_field(sib);
        let go_right = (path_bits >> d) & 1 == 1;
        cursor = if go_right {
            hash_inner(sib_field, cursor)
        } else {
            hash_inner(cursor, sib_field)
        };
    }
    cursor
}

fn address_to_field(bytes: &[u8], chain_tag: u8) -> Fr {
    // EVM addresses are 20 bytes; Solana pubkeys are 32 bytes. Both fit in BN254 (~254 bits).
    let _ = chain_tag;
    bytes_to_field(bytes)
}

fn bytes_to_field(bytes: &[u8]) -> Fr {
    // Big-endian, mod p.
    Fr::from_be_bytes_mod_order(bytes)
}

fn field_to_bytes(f: &Fr) -> [u8; 32] {
    use ark_ff::BigInteger;
    let repr = f.into_bigint().to_bytes_be();
    let mut out = [0u8; 32];
    out[32 - repr.len()..].copy_from_slice(&repr);
    out
}

fn sha256_concat(parts: &[&[u8]]) -> [u8; 32] {
    let mut hasher = Sha256::new();
    for p in parts {
        hasher.update(p);
    }
    hasher.finalize().into()
}

/// keccak256(pubkey_uncompressed[1..])[12..] == address.
/// Uses sha3-via-SP1 if available; otherwise a syscall in newer SP1 releases.
fn evm_address_matches(pubkey: &[u8], address: &[u8]) -> bool {
    use k256::{
        elliptic_curve::sec1::ToEncodedPoint,
        PublicKey,
    };
    // Accept compressed (33B) or uncompressed (65B).
    let pk = match pubkey.len() {
        33 => PublicKey::from_sec1_bytes(pubkey).ok(),
        65 => PublicKey::from_sec1_bytes(pubkey).ok(),
        _ => None,
    };
    let Some(pk) = pk else { return false };
    let uncompressed = pk.to_encoded_point(false);
    let xy = &uncompressed.as_bytes()[1..]; // strip 0x04
    // keccak256(xy)[12..32]
    let hashed = keccak256(xy);
    &hashed[12..] == address
}

/// keccak256 wrapper. SP1 patches `sha3` to use its precompile inside the zkVM,
/// so the same code path is fast in both targets.
fn keccak256(input: &[u8]) -> [u8; 32] {
    use sha3::{Digest as Sha3Digest, Keccak256};
    let mut h = Keccak256::new();
    h.update(input);
    h.finalize().into()
}
