// Orchestration: ScreenRequest → oracle + registry → CircuitInput → SP1 host → ProofResult.

import type { FastifyInstance } from "fastify";
import {
  commitmentC,
  fieldToHex,
} from "@zk-halal/poseidon-merkle-ts";
import {
  type CircuitInput,
  type ProofPublicInputs,
  type ScreenRequest,
  type ScreenResponse,
  type Verdict,
  DEFAULT_DUST_THRESHOLD,
} from "@zk-halal/shared-types";
import { completeJob, createJob, failJob, getJob } from "../lib/jobs.js";
import {
  fetchManifest,
  fetchProofs,
  fetchSignedActivity,
} from "../lib/clients.js";
import { runHost } from "../lib/host.js";

const VERDICT_FROM_CODE: Record<number, Verdict> = {
  0: "HALAL",
  1: "HARAM",
  2: "INCONCLUSIVE",
};

export async function proveRoutes(app: FastifyInstance) {
  app.post<{ Body: ScreenRequest; Reply: ScreenResponse }>("/screen", async (req) => {
    const jobId = createJob();
    // Run async; the client polls /proof/:jobId.
    setImmediate(() => runScreen(jobId, req.body).catch((e) => failJob(jobId, String(e))));
    return { jobId };
  });

  app.get<{ Params: { jobId: string } }>("/proof/:jobId", async (req, reply) => {
    const job = getJob(req.params.jobId);
    if (!job) {
      reply.code(404);
      return { error: "unknown job" };
    }
    return job;
  });

  app.post<{ Body: { proofB64: string; publicInputs: ProofPublicInputs } }>(
    "/verify",
    async (req) => {
      // Off-chain verify is a separate Rust shim (target/release/compliance-verify).
      // PoC fallback: trust the host's self-verify result during /screen and just
      // re-check the structural pieces here (well-formedness + non-empty).
      const { proofB64, publicInputs } = req.body;
      const ok =
        typeof proofB64 === "string" &&
        proofB64.length > 0 &&
        publicInputs?.commitmentCHex.startsWith("0x");
      return { valid: ok };
    },
  );
}

async function runScreen(jobId: string, req: ScreenRequest) {
  const manifest = await fetchManifest();
  const signedActivity = await fetchSignedActivity(req.chain, req.address, req.saltOracle);

  const referenced = [
    ...signedActivity.activity.balances.map((b) => ({
      chain: req.chain,
      address: b.tokenAddress,
    })),
    ...signedActivity.activity.interactions.map((i) => ({
      chain: req.chain,
      address: i.protocolAddress,
    })),
  ];
  const proofResults = await fetchProofs(referenced);

  // For each referenced address: include the proof if found, else a placeholder
  // (the circuit treats absence as UNKNOWN above-dust → INCONCLUSIVE).
  const inclusionProofs = proofResults.map((r) =>
    r.proof ?? {
      // Synthetic UNKNOWN leaf — host accepts and the circuit fails Merkle inclusion,
      // forcing the unknown_above_dust path.
      leaf: { chain: r.item.chain, address: r.item.address, category: "UNKNOWN", source: "unmatched" },
      siblings: [],
      pathBits: 0,
    },
  );

  const commitmentCHex = fieldToHex(
    commitmentC(req.address, req.chain, req.salt),
  );

  const circuitInput: CircuitInput = {
    commitmentCHex,
    epoch: manifest.epoch,
    chainTag: req.chain,
    contextId: req.contextId,
    oraclePubkey: signedActivity.signerPubkey,
    registryPubkey: manifest.signerPubkey,
    snapshotRootHex: manifest.rootHex,

    address: req.address,
    salt: req.salt,
    saltOracle: req.saltOracle,
    ownershipSignature: req.ownershipSignature,
    ownershipPubkey: req.ownershipPubkey,
    signedActivity,
    registrySignature: manifest.signature,
    inclusionProofs,
    dustThreshold: DEFAULT_DUST_THRESHOLD,
  };

  const hostOut = await runHost(circuitInput);

  const circuitOutputs = (hostOut as { circuit_outputs?: Record<string, unknown> }).circuit_outputs ?? {};
  const verdictCode = (circuitOutputs.verdict_code as number | undefined) ?? 0;
  const verdict: Verdict = VERDICT_FROM_CODE[verdictCode] ?? "INCONCLUSIVE";

  const publicInputs: ProofPublicInputs = {
    commitmentCHex,
    verdict,
    epoch: manifest.epoch,
    chainTag: req.chain,
    snapshotRootHex: manifest.rootHex,
    oraclePubkey: signedActivity.signerPubkey,
    registryPubkey: manifest.signerPubkey,
    nullifierHex: (circuitOutputs.nullifier_hex as string | undefined) ?? "0x",
  };

  completeJob(jobId, {
    proofB64: hostOut.proof_b64,
    publicInputs,
  });
}
