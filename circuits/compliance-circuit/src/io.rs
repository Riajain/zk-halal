//! Witness struct deserialized inside the zkVM. The host packages this from the
//! JSON `CircuitInput` (defined in `packages/shared-types/src/index.ts`) and
//! ships it via `sp1_sdk::SP1Stdin::write`.

use ark_bn254::Fr;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
pub struct InclusionProof {
    /// 0 = HALAL, 1 = RIBA, 2 = MAYSIR, 3 = GHARAR, 4 = PROHIBITED_IND, 5 = MIXER, 6 = UNKNOWN.
    pub category: u8,
    /// Sibling field elements as 32-byte big-endian fixed arrays.
    pub siblings: Vec<[u8; 32]>,
    pub path_bits: u32,
}

#[derive(Serialize, Deserialize)]
pub struct CircuitInput {
    // ---- public ----
    /// 32-byte BN254 field as big-endian bytes.
    #[serde(with = "ark_field_bytes")]
    pub commitment_c: Fr,
    pub epoch: u64,
    pub chain_tag: u8,
    pub context_id_bytes: Vec<u8>,
    pub oracle_pubkey: Vec<u8>,
    pub registry_pubkey: Vec<u8>,
    #[serde(with = "ark_field_bytes")]
    pub snapshot_root: Fr,

    // ---- witness ----
    pub address_bytes: Vec<u8>,
    pub salt: [u8; 32],
    pub salt_oracle: [u8; 32],
    pub ownership_signature: Vec<u8>,
    pub ownership_pubkey: Vec<u8>,

    /// The exact bytes the oracle signed.
    pub canonical_activity_bytes: Vec<u8>,
    pub oracle_signature: Vec<u8>,
    pub activity_epoch: u64,
    pub activity_chain_tag: u8,
    /// Token mints / contract addrs OR protocol addrs, in the order returned by the oracle.
    pub referenced_addresses: Vec<Vec<u8>>,
    /// Atomic-unit amounts parallel to `referenced_addresses` (interactions use count×1).
    pub referenced_amounts: Vec<u128>,

    pub registry_signature: Vec<u8>,
    pub inclusion_proofs: Vec<InclusionProof>,
    pub dust_threshold: u128,
}

/// Serde adapter for `ark_bn254::Fr` ↔ 32 big-endian bytes.
mod ark_field_bytes {
    use ark_bn254::Fr;
    use ark_ff::{BigInteger, PrimeField};
    use serde::{Deserialize, Deserializer, Serialize, Serializer};

    pub fn serialize<S: Serializer>(f: &Fr, s: S) -> Result<S::Ok, S::Error> {
        let mut out = [0u8; 32];
        let repr = f.into_bigint().to_bytes_be();
        out[32 - repr.len()..].copy_from_slice(&repr);
        out.serialize(s)
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Fr, D::Error> {
        let bytes: [u8; 32] = <[u8; 32]>::deserialize(d)?;
        Ok(Fr::from_be_bytes_mod_order(&bytes))
    }
}
