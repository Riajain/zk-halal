// Thin clients for the labels-registry and chain-data-oracle services.

import { request } from "undici";
import type {
  ChainTag,
  LabelInclusionProof,
  SignedActivity,
  SnapshotManifest,
} from "@zk-halal/shared-types";

const REGISTRY_URL = process.env.REGISTRY_URL ?? "http://127.0.0.1:4001";
const ORACLE_URL = process.env.ORACLE_URL ?? "http://127.0.0.1:4002";

export async function fetchManifest(): Promise<SnapshotManifest> {
  const res = await request(`${REGISTRY_URL}/manifest`);
  return (await res.body.json()) as SnapshotManifest;
}

export async function fetchProofs(
  items: Array<{ chain: ChainTag; address: string }>,
): Promise<Array<{ item: { chain: ChainTag; address: string }; proof: LabelInclusionProof | null }>> {
  const res = await request(`${REGISTRY_URL}/proofs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ items }),
  });
  const { results } = (await res.body.json()) as {
    results: Array<{ item: { chain: ChainTag; address: string }; proof: LabelInclusionProof | null }>;
  };
  return results;
}

export async function fetchSignedActivity(
  chain: ChainTag,
  address: string,
  saltOracleHex: string,
): Promise<SignedActivity> {
  const res = await request(`${ORACLE_URL}/activity`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chain, address, saltOracleHex }),
  });
  return (await res.body.json()) as SignedActivity;
}
