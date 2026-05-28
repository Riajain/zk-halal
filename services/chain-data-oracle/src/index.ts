// HTTP server. Accepts a request for a wallet's signed activity bound to a
// caller-supplied salt; produces a SignedActivity manifest.

import Fastify from "fastify";
import type { ChainTag, SignedActivity } from "@zk-halal/shared-types";
import { fetchEvmActivity } from "./adapters/evm.js";
import { fetchSolanaActivity } from "./adapters/solana.js";
import { signActivity } from "./sign.js";

const PORT = Number(process.env.PORT ?? 4002);

const fastify = Fastify({ logger: true });

fastify.get("/health", async () => ({ ok: true }));

fastify.post<{
  Body: { chain: ChainTag; address: string; saltOracleHex: string };
}>("/activity", async (req, reply) => {
  const { chain, address, saltOracleHex } = req.body;
  if (!chain || !address || !saltOracleHex) {
    reply.code(400);
    return { error: "missing chain | address | saltOracleHex" };
  }
  let activity;
  try {
    activity =
      chain === "EVM_MAINNET"
        ? await fetchEvmActivity(address)
        : await fetchSolanaActivity(address);
  } catch (err) {
    reply.code(502);
    return { error: `chain fetch failed: ${(err as Error).message}` };
  }
  const signed: SignedActivity = signActivity(activity, saltOracleHex);
  return signed;
});

async function start() {
  try {
    await fastify.listen({ port: PORT, host: "0.0.0.0" });
    console.log(`[chain-data-oracle] listening on :${PORT}`);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
}

start();
