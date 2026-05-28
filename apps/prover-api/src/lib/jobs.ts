// In-memory job store. Proof generation is async (10s–minutes), so the API
// exposes a job-id-based polling pattern. Single-process PoC; a real deployment
// would back this with Redis or Postgres.

import { randomUUID } from "node:crypto";
import type { ProofResult } from "@zk-halal/shared-types";

const jobs = new Map<string, ProofResult>();

export function createJob(): string {
  const id = randomUUID();
  jobs.set(id, { status: "pending" });
  return id;
}

export function getJob(id: string): ProofResult | undefined {
  return jobs.get(id);
}

export function completeJob(id: string, result: Omit<ProofResult, "status">) {
  jobs.set(id, { status: "ready", ...result });
}

export function failJob(id: string, error: string) {
  jobs.set(id, { status: "failed", error });
}
