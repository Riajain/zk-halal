// Spawn the compiled SP1 host binary and stream the CircuitInput JSON to it
// over stdin. The host emits `{ proof_b64, public_inputs, vkey }` on stdout.

import { spawn } from "node:child_process";
import type { CircuitInput } from "@zk-halal/shared-types";

const HOST_BIN =
  process.env.SP1_HOST_BIN ??
  // default path inside the workspace
  new URL("../../../../target/release/compliance-host", import.meta.url).pathname;

export interface HostOutput {
  proof_b64: string;
  public_inputs: Record<string, unknown>;
  vkey: string;
}

export async function runHost(input: CircuitInput): Promise<HostOutput> {
  return new Promise((resolve, reject) => {
    const child = spawn(HOST_BIN, [], {
      stdio: ["pipe", "pipe", "inherit"],
      env: { ...process.env },
    });
    let out = "";
    child.stdout.setEncoding("utf-8");
    child.stdout.on("data", (chunk) => {
      out += chunk;
    });
    child.on("error", (err) => reject(err));
    child.on("exit", (code) => {
      if (code !== 0) {
        reject(new Error(`compliance-host exited with code ${code}`));
        return;
      }
      try {
        resolve(JSON.parse(out) as HostOutput);
      } catch (err) {
        reject(err);
      }
    });
    child.stdin.write(JSON.stringify(input));
    child.stdin.end();
  });
}
