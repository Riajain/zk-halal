//! Signature verification wrappers. SP1 ships precompiles for both schemes —
//! the host crate enables them via Cargo features; here we just call the
//! conventional API and SP1 patches the bottlenecks.

use ed25519_dalek::{Signature as Ed25519Sig, Verifier as Ed25519Verifier, VerifyingKey};
use k256::ecdsa::{hazmat::VerifyPrimitive, Signature as K256Sig, VerifyingKey as K256Vk};
use k256::elliptic_curve::generic_array::GenericArray;
use k256::AffinePoint;

#[derive(Debug)]
pub enum SigError {
    BadKey,
    BadSig,
    VerifyFailed,
}

/// Verifies ECDSA over the supplied 32-byte digest — the producers all pre-hash
/// with SHA256 before signing, so we must NOT hash again here. Uses the
/// `hazmat::VerifyPrimitive` path which operates on a raw digest.
pub fn verify_secp256k1(pubkey: &[u8], digest32: &[u8], sig: &[u8]) -> Result<(), SigError> {
    if digest32.len() != 32 {
        return Err(SigError::BadSig);
    }
    let vk = K256Vk::from_sec1_bytes(pubkey).map_err(|_| SigError::BadKey)?;
    let sig_bytes = if sig.len() == 65 { &sig[..64] } else { sig };
    let parsed = K256Sig::try_from(sig_bytes).map_err(|_| SigError::BadSig)?;
    let affine: AffinePoint = vk.as_affine().clone();
    let digest = GenericArray::from_slice(digest32);
    affine
        .verify_prehashed(digest, &parsed)
        .map_err(|_| SigError::VerifyFailed)
}

pub fn verify_ed25519(pubkey: &[u8], message: &[u8], sig: &[u8]) -> Result<(), SigError> {
    if pubkey.len() != 32 {
        return Err(SigError::BadKey);
    }
    if sig.len() != 64 {
        return Err(SigError::BadSig);
    }
    let mut pk = [0u8; 32];
    pk.copy_from_slice(pubkey);
    let vk = VerifyingKey::from_bytes(&pk).map_err(|_| SigError::BadKey)?;
    let mut s = [0u8; 64];
    s.copy_from_slice(sig);
    let parsed = Ed25519Sig::from_bytes(&s);
    vk.verify(message, &parsed).map_err(|_| SigError::VerifyFailed)
}
