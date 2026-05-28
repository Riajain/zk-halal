// HTTP server exposing the labels registry: get the current manifest, look up
// inclusion proofs for specific (chain, address) tuples.

import Fastify from "fastify";
import {
  fieldToHex,
  hashLeaf,
} from "@zk-halal/poseidon-merkle-ts";
import type { ChainTag, LabelLeaf } from "@zk-halal/shared-types";
import { buildSnapshot, type Snapshot } from "./snapshot.js";

const PORT = Number(process.env.PORT ?? 4001);

let snapshot: Snapshot;
async function refreshSnapshot() {
  snapshot = await buildSnapshot();
  console.log(
    `[labels-registry] snapshot built  epoch=${snapshot.manifest.epoch} ` +
      `root=${snapshot.manifest.rootHex} leaves=${snapshot.leaves.length}`,
  );
}

const fastify = Fastify({ logger: true });

fastify.get("/health", async () => ({ ok: true }));

fastify.get("/manifest", async () => snapshot.manifest);

fastify.get("/leaves", async () => snapshot.leaves);

fastify.post<{ Body: { items: Array<{ chain: ChainTag; address: string }> } }>(
  "/proofs",
  async (req, reply) => {
    const { items } = req.body;
    if (!Array.isArray(items)) {
      reply.code(400);
      return { error: "items must be an array" };
    }
    const out = items.map((it) => {
      // Build the leaf candidate exactly as it would appear in the registry.
      const candidate: LabelLeaf = {
        chain: it.chain,
        address: it.chain === "EVM_MAINNET" ? it.address.toLowerCase() : it.address,
        category: "HALAL", // category is part of the leaf hash — try each
        source: "lookup",
      };

      // Try each category and return the one whose leaf is in the tree.
      const categories: LabelLeaf["category"][] = [
        "HALAL", "RIBA", "MAYSIR", "GHARAR", "PROHIBITED_IND", "MIXER", "UNKNOWN",
      ];
      for (const cat of categories) {
        const probe = { ...candidate, category: cat };
        const leafHex = fieldToHex(hashLeaf(probe));
        const proof = snapshot.proofs.get(leafHex);
        if (proof) return { item: it, proof };
      }
      return { item: it, proof: null };
    });
    return { results: out };
  },
);

async function start() {
  await refreshSnapshot();
  // Re-snapshot daily; in production this is cron-driven.
  setInterval(refreshSnapshot, 24 * 60 * 60 * 1000);
  try {
    await fastify.listen({ port: PORT, host: "0.0.0.0" });
    console.log(`[labels-registry] listening on :${PORT}`);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
}

start();
