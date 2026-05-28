// Solana adapter via Helius RPC. Token accounts (SPL) are looked up via
// getTokenAccountsByOwner; recent program interactions are derived from
// getSignaturesForAddress + parsed transactions. Falls back to fixtures
// when HELIUS_API_KEY is unset.

import { request } from "undici";
import type {
  ProtocolInteraction,
  TokenBalance,
  WalletActivity,
} from "@zk-halal/shared-types";
import { currentEpoch } from "@zk-halal/shared-types";
import { SOL_FIXTURES, LOOKBACK_SIGNATURES } from "../lib/fixtures.js";

const HELIUS = process.env.HELIUS_API_KEY;
const HELIUS_URL = HELIUS ? `https://mainnet.helius-rpc.com/?api-key=${HELIUS}` : null;
const SPL_TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

export async function fetchSolanaActivity(address: string): Promise<WalletActivity> {
  const epoch = currentEpoch();
  if (!HELIUS_URL) return fixture(address, epoch);

  // Token balances
  const tokenAccounts = (await rpc("getTokenAccountsByOwner", [
    address,
    { programId: SPL_TOKEN_PROGRAM },
    { encoding: "jsonParsed" },
  ])) as { value: any[] };

  const balances: TokenBalance[] = (tokenAccounts.value ?? [])
    .map((acc: any) => {
      const info = acc.account?.data?.parsed?.info;
      if (!info) return null;
      const amount = info.tokenAmount?.amount as string | undefined;
      if (!amount || amount === "0") return null;
      return { tokenAddress: info.mint as string, amount };
    })
    .filter((b: TokenBalance | null): b is TokenBalance => b !== null);

  // Recent signatures
  const sigs = (await rpc("getSignaturesForAddress", [
    address,
    { limit: LOOKBACK_SIGNATURES },
  ])) as { signature: string; slot: number }[];

  // Pull each tx and tally program invocations
  const protoMap = new Map<string, ProtocolInteraction>();
  for (const s of sigs ?? []) {
    const tx = (await rpc("getTransaction", [
      s.signature,
      { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 },
    ])) as any;
    if (!tx) continue;
    const accs: string[] = tx.transaction?.message?.accountKeys?.map((k: any) =>
      typeof k === "string" ? k : k.pubkey,
    ) ?? [];
    const ixns: any[] = tx.transaction?.message?.instructions ?? [];
    for (const ix of ixns) {
      const programId =
        typeof ix.programId === "string" ? ix.programId : accs[ix.programIdIndex];
      if (!programId) continue;
      const cur = protoMap.get(programId);
      if (cur) {
        cur.count += 1;
        cur.lastSeen = Math.max(cur.lastSeen, s.slot);
      } else {
        protoMap.set(programId, {
          protocolAddress: programId,
          count: 1,
          lastSeen: s.slot,
        });
      }
    }
  }

  return {
    chain: "SOLANA_MAINNET",
    address,
    epoch,
    asOf: sigs?.[0]?.slot ?? 0,
    balances,
    interactions: Array.from(protoMap.values()),
  };
}

async function rpc(method: string, params: unknown[]): Promise<unknown> {
  if (!HELIUS_URL) throw new Error("Helius not configured");
  const res = await request(HELIUS_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const json = (await res.body.json()) as { result?: unknown; error?: { message: string } };
  if (json.error) throw new Error(`helius ${method}: ${json.error.message}`);
  return json.result;
}

function fixture(address: string, epoch: number): WalletActivity {
  const fx = SOL_FIXTURES[address] ?? { balances: [], interactions: [] };
  return {
    chain: "SOLANA_MAINNET",
    address,
    epoch,
    asOf: 300_000_000,
    balances: fx.balances,
    interactions: fx.interactions,
  };
}
