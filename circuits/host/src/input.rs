//! JSON → witness conversion. The host accepts a friendly JSON document (matching
//! `packages/shared-types/src/index.ts`'s `CircuitInput`) and converts it into
//! the byte-precise `CircuitInput` struct the zkVM program reads.

use anyhow::{anyhow, Context, Result};
use ark_bn254::Fr;
use ark_ff::PrimeField;
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CircuitInputJson {
    pub commitment_c_hex: String,
    pub epoch: u64,
    pub chain_tag: String, // "EVM_MAINNET" | "SOLANA_MAINNET"
    pub context_id: String,
    pub oracle_pubkey: String, // 0x...
    pub registry_pubkey: String,
    pub snapshot_root_hex: String,

    pub address: String,
    pub salt: String,
    pub salt_oracle: String,
    pub ownership_signature: String,
    pub ownership_pubkey: String,

    pub signed_activity: SignedActivityJson,
    pub registry_signature: String,
    pub inclusion_proofs: Vec<InclusionProofJson>,
    pub dust_threshold: String, // decimal string for u128
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SignedActivityJson {
    pub activity: ActivityJson,
    pub c_oracle_hex: String,
    pub signature: String,
    pub signer_pubkey: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityJson {
    pub chain: String,
    pub address: String,
    pub epoch: u64,
    pub as_of: u64,
    pub balances: Vec<BalanceJson>,
    pub interactions: Vec<InteractionJson>,
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BalanceJson {
    pub token_address: String,
    pub amount: String,
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct InteractionJson {
    pub protocol_address: String,
    pub count: u64,
    pub last_seen: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InclusionProofJson {
    pub leaf: LeafJson,
    pub siblings: Vec<String>,
    pub path_bits: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LeafJson {
    pub chain: String,
    pub address: String,
    pub category: String,
    pub source: String,
}

// ---------- Witness (what the zkVM sees) ----------

#[derive(Serialize, Deserialize)]
pub struct Witness {
    pub commitment_c_bytes: [u8; 32],
    pub epoch: u64,
    pub chain_tag: u8,
    pub context_id_bytes: Vec<u8>,
    pub oracle_pubkey: Vec<u8>,
    pub registry_pubkey: Vec<u8>,
    pub snapshot_root_bytes: [u8; 32],

    pub address_bytes: Vec<u8>,
    pub salt: [u8; 32],
    pub salt_oracle: [u8; 32],
    pub ownership_signature: Vec<u8>,
    pub ownership_pubkey: Vec<u8>,

    pub canonical_activity_bytes: Vec<u8>,
    pub oracle_signature: Vec<u8>,
    pub activity_epoch: u64,
    pub activity_chain_tag: u8,
    pub referenced_addresses: Vec<Vec<u8>>,
    pub referenced_amounts: Vec<u128>,

    pub registry_signature: Vec<u8>,
    pub inclusion_proofs: Vec<InclusionProofWitness>,
    pub dust_threshold: u128,
}

#[derive(Serialize, Deserialize)]
pub struct InclusionProofWitness {
    pub category: u8,
    pub siblings: Vec<[u8; 32]>,
    pub path_bits: u32,
}

#[derive(Serialize)]
pub struct PublicInputs {
    pub commitment_c_hex: String,
    pub verdict_code: u8,
    pub epoch: u64,
    pub chain_tag: String,
    pub snapshot_root_hex: String,
    pub oracle_pubkey: String,
    pub registry_pubkey: String,
}

pub struct RustCircuitInput {
    pub witness: Witness,
    pub public_inputs: PublicInputs,
}

impl CircuitInputJson {
    pub fn into_rust(self) -> Result<RustCircuitInput> {
        let commitment_c_bytes = hex32(&self.commitment_c_hex)?;
        let snapshot_root_bytes = hex32(&self.snapshot_root_hex)?;
        let salt = hex32(&self.salt)?;
        let salt_oracle = hex32(&self.salt_oracle)?;

        let chain_tag = chain_tag_byte(&self.chain_tag)?;
        let address_bytes = decode_address(&self.address, &self.chain_tag)?;

        // Canonical activity bytes: deterministic JSON the oracle signed. The oracle
        // and host MUST agree on the encoding; we use sorted-key compact JSON.
        let canonical_activity_bytes =
            canonical_activity_bytes(&self.signed_activity.activity)?;

        // Build the parallel arrays the circuit walks.
        let mut referenced_addresses: Vec<Vec<u8>> = Vec::new();
        let mut referenced_amounts: Vec<u128> = Vec::new();
        for b in &self.signed_activity.activity.balances {
            referenced_addresses.push(decode_address(
                &b.token_address,
                &self.signed_activity.activity.chain,
            )?);
            referenced_amounts.push(b.amount.parse::<u128>().context("balance amount parse")?);
        }
        for it in &self.signed_activity.activity.interactions {
            referenced_addresses.push(decode_address(
                &it.protocol_address,
                &self.signed_activity.activity.chain,
            )?);
            referenced_amounts.push(it.count as u128);
        }

        if referenced_addresses.len() != self.inclusion_proofs.len() {
            return Err(anyhow!(
                "inclusion_proofs ({}) does not match referenced_addresses ({})",
                self.inclusion_proofs.len(),
                referenced_addresses.len()
            ));
        }

        let mut inclusion_proofs = Vec::with_capacity(self.inclusion_proofs.len());
        for p in self.inclusion_proofs {
            let mut sibs = Vec::with_capacity(p.siblings.len());
            for s in p.siblings {
                sibs.push(hex32(&s)?);
            }
            inclusion_proofs.push(InclusionProofWitness {
                category: category_code(&p.leaf.category)?,
                siblings: sibs,
                path_bits: p.path_bits,
            });
        }

        let witness = Witness {
            commitment_c_bytes,
            epoch: self.epoch,
            chain_tag,
            context_id_bytes: self.context_id.into_bytes(),
            oracle_pubkey: hex_to_bytes(&self.oracle_pubkey)?,
            registry_pubkey: hex_to_bytes(&self.registry_pubkey)?,
            snapshot_root_bytes,

            address_bytes,
            salt,
            salt_oracle,
            ownership_signature: hex_to_bytes(&self.ownership_signature)?,
            ownership_pubkey: hex_to_bytes(&self.ownership_pubkey)?,

            canonical_activity_bytes,
            oracle_signature: hex_to_bytes(&self.signed_activity.signature)?,
            activity_epoch: self.signed_activity.activity.epoch,
            activity_chain_tag: chain_tag_byte(&self.signed_activity.activity.chain)?,
            referenced_addresses,
            referenced_amounts,

            registry_signature: hex_to_bytes(&self.registry_signature)?,
            inclusion_proofs,
            dust_threshold: self.dust_threshold.parse::<u128>().context("dust parse")?,
        };

        let public_inputs = PublicInputs {
            commitment_c_hex: self.commitment_c_hex,
            verdict_code: 0, // filled in after prove() reads the public values
            epoch: self.epoch,
            chain_tag: self.chain_tag,
            snapshot_root_hex: self.snapshot_root_hex,
            oracle_pubkey: self.oracle_pubkey,
            registry_pubkey: self.registry_pubkey,
        };

        Ok(RustCircuitInput {
            witness,
            public_inputs,
        })
    }
}

// ---------- helpers ----------

pub fn chain_tag_byte(tag: &str) -> Result<u8> {
    match tag {
        "EVM_MAINNET" => Ok(0x01),
        "SOLANA_MAINNET" => Ok(0x02),
        _ => Err(anyhow!("unknown chain tag {tag}")),
    }
}

pub fn category_code(cat: &str) -> Result<u8> {
    Ok(match cat {
        "HALAL" => 0,
        "RIBA" => 1,
        "MAYSIR" => 2,
        "GHARAR" => 3,
        "PROHIBITED_IND" => 4,
        "MIXER" => 5,
        "UNKNOWN" => 6,
        other => return Err(anyhow!("unknown category {other}")),
    })
}

pub fn decode_address(s: &str, chain: &str) -> Result<Vec<u8>> {
    match chain {
        "EVM_MAINNET" => {
            let stripped = s.trim_start_matches("0x");
            Ok(hex::decode(stripped).context("EVM address hex")?)
        }
        "SOLANA_MAINNET" => Ok(bs58::decode(s).into_vec().context("Solana base58")?),
        other => Err(anyhow!("unknown chain {other}")),
    }
}

pub fn hex_to_bytes(s: &str) -> Result<Vec<u8>> {
    let stripped = s.trim_start_matches("0x");
    hex::decode(stripped).context("hex decode")
}

pub fn hex32(s: &str) -> Result<[u8; 32]> {
    let v = hex_to_bytes(s)?;
    if v.len() != 32 {
        return Err(anyhow!("expected 32 bytes, got {}", v.len()));
    }
    let mut out = [0u8; 32];
    out.copy_from_slice(&v);
    Ok(out)
}

/// Canonical bytes the oracle signed. Sorted-key compact JSON of `ActivityJson`.
/// Both the oracle and the host must produce identical bytes — keep this in sync
/// with `services/chain-data-oracle/src/sign.ts`.
pub fn canonical_activity_bytes(a: &ActivityJson) -> Result<Vec<u8>> {
    // serde_json + a sort-by-key wrapper.
    let v = serde_json::json!({
        "chain": a.chain,
        "address": a.address,
        "epoch": a.epoch,
        "asOf": a.as_of,
        "balances": a.balances,
        "interactions": a.interactions,
    });
    Ok(canonical_json_bytes(&v))
}

fn canonical_json_bytes(v: &serde_json::Value) -> Vec<u8> {
    // serde_json::Value's Map is BTreeMap-backed when feature = "preserve_order" is OFF,
    // which is the default — so to_string() emits keys in sorted order.
    serde_json::to_vec(v).expect("canonical json serialize")
}

#[allow(dead_code)]
fn bytes_to_field(bytes: &[u8]) -> Fr {
    Fr::from_be_bytes_mod_order(bytes)
}
