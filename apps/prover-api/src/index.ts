import Fastify from "fastify";
import cors from "@fastify/cors";
import { proveRoutes } from "./routes/prove.js";

const PORT = Number(process.env.PORT ?? 4003);

const fastify = Fastify({ logger: true });

await fastify.register(cors, { origin: true });
await fastify.register(proveRoutes);

fastify.get("/health", async () => ({ ok: true }));

try {
  await fastify.listen({ port: PORT, host: "0.0.0.0" });
  console.log(`[prover-api] listening on :${PORT}`);
} catch (err) {
  fastify.log.error(err);
  process.exit(1);
}
