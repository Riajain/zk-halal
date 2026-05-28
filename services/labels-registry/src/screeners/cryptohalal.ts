// Adapter for CryptoHalal-style label data. Production code would call the
// vendor API; for the PoC we keep a curated seed list and treat it as the
// "snapshot" they would otherwise ship. Edit `seed.ts` to expand coverage.

import type { LabelLeaf } from "@zk-halal/shared-types";
import { seedLabels } from "./seed.js";

export interface ScreenerFetchOptions {
  /** If true, hit a remote screener; if false (default in PoC), use the seed list. */
  remote?: boolean;
}

export async function fetchCryptoHalal(opts: ScreenerFetchOptions = {}): Promise<LabelLeaf[]> {
  if (opts.remote) {
    throw new Error(
      "remote fetch not enabled in PoC — see docs/threat-model.md (Screener licensing)",
    );
  }
  return seedLabels.slice();
}
