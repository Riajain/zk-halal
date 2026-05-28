import type {
  ProofResult,
  ScreenRequest,
  ScreenResponse,
} from "@zk-halal/shared-types";

const BASE = process.env.NEXT_PUBLIC_PROVER_API ?? "http://localhost:4003";

export async function screen(req: ScreenRequest): Promise<ScreenResponse> {
  const r = await fetch(`${BASE}/screen`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(req),
  });
  if (!r.ok) throw new Error(`screen ${r.status}`);
  return r.json();
}

export async function pollProof(jobId: string): Promise<ProofResult> {
  const r = await fetch(`${BASE}/proof/${jobId}`);
  if (!r.ok) throw new Error(`poll ${r.status}`);
  return r.json();
}

export function randomHex32(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return "0x" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
