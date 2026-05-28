// EVM adapter: balances + protocol interactions via Alchemy JSON-RPC.
// Falls back to a deterministic fixture if ALCHEMY_API_KEY is not set (PoC).

import { request } from "undici";
import type {
  ProtocolInteraction,
  TokenBalance,
  WalletActivity,
} from "@zk-halal/shared-types";
import { currentEpoch } from "@zk-halal/shared-types";
import { LOOKBACK_BLOCKS, EVM_FIXTURES } from "../lib/fixtures.js";

const ALCHEMY = process.env.ALCHEMY_API_KEY;
const ALCHEMY_URL = ALCHEMY
  ? `https://eth-mainnet.g.alchemy.com/v2/${ALCHEMY}`
  : null;

export async function fetchEvmActivity(address: string): Promise<WalletActivity> {
  const epoch = currentEpoch();
  if (!ALCHEMY_URL) {
    return fixture(address, epoch);
  }

  const blockHex = await rpc("eth_blockNumber", []);
  const asOf = parseInt(blockHex as string, 16);

  // Token balances via alchemy_getTokenBalances (returns up to 100 non-zero by default)
  const tokens: { contractAddress: string; tokenBalance: string }[] = (
    (await rpc("alchemy_getTokenBalances", [address, "erc20"])) as { tokenBalances: any[] }
  ).tokenBalances;
  const balances: TokenBalance[] = tokens
    .filter((t) => t.tokenBalance && BigInt(t.tokenBalance) > 0n)
    .map((t) => ({
      tokenAddress: t.contractAddress.toLowerCase(),
      amount: BigInt(t.tokenBalance).toString(),
    }));

  // Protocol interactions via alchemy_getAssetTransfers (last LOOKBACK_BLOCKS)
  const fromBlock = "0x" + (asOf - LOOKBACK_BLOCKS).toString(16);
  const transfers = (await rpc("alchemy_getAssetTransfers", [
    {
      fromBlock,
      toBlock: "latest",
      fromAddress: address,
      category: ["external", "erc20", "erc721", "erc1155"],
      maxCount: "0x3e8", // 1000
    },
  ])) as { transfers: any[] };

  const protoMap = new Map<string, ProtocolInteraction>();
  for (const t of transfers.transfers ?? []) {
    if (!t.to) continue;
    const addr = (t.to as string).toLowerCase();
    const existing = protoMap.get(addr);
    const blockNum = parseInt(t.blockNum, 16);
    if (existing) {
      existing.count += 1;
      existing.lastSeen = Math.max(existing.lastSeen, blockNum);
    } else {
      protoMap.set(addr, { protocolAddress: addr, count: 1, lastSeen: blockNum });
    }
  }

  return {
    chain: "EVM_MAINNET",
    address: address.toLowerCase(),
    epoch,
    asOf,
    balances,
    interactions: Array.from(protoMap.values()),
  };
}

async function rpc(method: string, params: unknown[]): Promise<unknown> {
  if (!ALCHEMY_URL) throw new Error("Alchemy not configured");
  const res = await request(ALCHEMY_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const json = (await res.body.json()) as { result?: unknown; error?: { message: string } };
  if (json.error) throw new Error(`alchemy ${method}: ${json.error.message}`);
  return json.result;
}

function fixture(address: string, epoch: number): WalletActivity {
  const fx = EVM_FIXTURES[address.toLowerCase()] ?? {
    balances: [],
    interactions: [],
  };
  return {
    chain: "EVM_MAINNET",
    address: address.toLowerCase(),
    epoch,
    asOf: 21_300_000,
    balances: fx.balances,
    interactions: fx.interactions,
  };
}
