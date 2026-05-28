//! Poseidon over BN254, configured to match `poseidon-lite` (circomlib params) on
//! the TS side. The labels-registry and the SP1 host both call into TS Poseidon
//! when building/serving Merkle trees; we re-hash inside the circuit using the
//! same parameters so roots agree.

use ark_bn254::Fr;
use ark_ff::PrimeField;
use light_poseidon::{Poseidon, PoseidonHasher};

/// Lazy domain separator. Computed once on first access; not const because
/// PrimeField::from_be_bytes_mod_order is not a const fn.
pub fn domain_field() -> Fr {
    Fr::from_be_bytes_mod_order(b"zk-halal-v1")
}

/// Back-compat alias for callers that referenced the older const name.
#[allow(non_snake_case)]
#[inline(always)]
pub fn DOMAIN_FIELD() -> Fr {
    domain_field()
}

pub fn poseidon_2(a: Fr, b: Fr) -> Fr {
    let mut p = Poseidon::<Fr>::new_circom(2).expect("poseidon-2 init");
    p.hash(&[a, b]).expect("poseidon-2 hash")
}

pub fn poseidon_3(a: Fr, b: Fr, c: Fr) -> Fr {
    let mut p = Poseidon::<Fr>::new_circom(3).expect("poseidon-3 init");
    p.hash(&[a, b, c]).expect("poseidon-3 hash")
}

pub fn poseidon_4(a: Fr, b: Fr, c: Fr, d: Fr) -> Fr {
    let mut p = Poseidon::<Fr>::new_circom(4).expect("poseidon-4 init");
    p.hash(&[a, b, c, d]).expect("poseidon-4 hash")
}

// ---------- Domain-specific wrappers ----------

/// commitment_C = Poseidon3(DOMAIN, address, salt).
pub fn commitment_c(address: Fr, salt: Fr) -> Fr {
    poseidon_3(domain_field(), address, salt)
}

/// C_oracle = Poseidon3(DOMAIN, address, salt_oracle).
pub fn commitment_oracle(address: Fr, salt_oracle: Fr) -> Fr {
    poseidon_3(domain_field(), address, salt_oracle)
}

/// Leaf hash = Poseidon4(DOMAIN, chain_tag, address, category).
pub fn hash_leaf(chain_tag: u8, address_bytes: &[u8], category: u8) -> Fr {
    let addr = Fr::from_be_bytes_mod_order(address_bytes);
    poseidon_4(
        domain_field(),
        Fr::from(chain_tag as u64),
        addr,
        Fr::from(category as u64),
    )
}

/// Inner node = Poseidon2(left, right).
pub fn hash_inner(left: Fr, right: Fr) -> Fr {
    poseidon_2(left, right)
}

/// nullifier = Poseidon4(DOMAIN, address, epoch, context_id_hash).
pub fn nullifier_hash(address: Fr, epoch: u64, context_id: Fr) -> Fr {
    poseidon_4(domain_field(), address, Fr::from(epoch), context_id)
}
