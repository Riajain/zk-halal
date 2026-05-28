"use client";

import { useState } from "react";
import { useAccount, useConnect, useDisconnect, useSignMessage } from "wagmi";
import { injected } from "wagmi/connectors";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import bs58 from "bs58";
import { QRCodeSVG } from "qrcode.react";
import type { ProofResult, Verdict } from "@zk-halal/shared-types";
import { pollProof, randomHex32, screen } from "@/lib/proverApi";

type Phase = "idle" | "signing" | "proving" | "ready" | "error";

const CONTEXT_ID = "demo.zk-halal.io";

const VERDICT_STYLES: Record<Verdict, { color: string; label: string }> = {
  HALAL:        { color: "#4ade80", label: "Halal" },
  HARAM:        { color: "#f87171", label: "Haram" },
  INCONCLUSIVE: { color: "#fbbf24", label: "Inconclusive" },
};

export function ScreenWallet() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string>("");
  const [result, setResult] = useState<ProofResult | null>(null);

  const evm = useAccount();
  const { connect, connectors } = useConnect();
  const { disconnect } = useDisconnect();
  const { signMessageAsync } = useSignMessage();
  const sol = useWallet();

  async function screenEvm() {
    if (!evm.address) return;
    try {
      setPhase("signing");
      const salt = randomHex32();
      const saltOracle = randomHex32();
      // The challenge string is human-readable; the circuit recomputes it from
      // (commitment_C, epoch) and verifies the signature. PoC keeps it simple
      // and re-derives client-side to display the same prompt to the user.
      const challenge = `zk-halal v1 — sign to prove ownership of this wallet for Sharia screening.\nsalt=${salt}`;
      const signature = await signMessageAsync({ message: challenge });

      setPhase("proving");
      const { jobId } = await screen({
        chain: "EVM_MAINNET",
        address: evm.address,
        ownershipSignature: signature,
        ownershipPubkey: "0x", // EVM signature is enough; circuit recovers pubkey from sig+msg in prod
        salt,
        saltOracle,
        contextId: CONTEXT_ID,
      });
      await pollUntilReady(jobId);
    } catch (e) {
      setError((e as Error).message);
      setPhase("error");
    }
  }

  async function screenSolana() {
    if (!sol.publicKey || !sol.signMessage) return;
    try {
      setPhase("signing");
      const salt = randomHex32();
      const saltOracle = randomHex32();
      const challenge = `zk-halal v1 — sign to prove ownership.\nsalt=${salt}`;
      const sig = await sol.signMessage(new TextEncoder().encode(challenge));

      setPhase("proving");
      const { jobId } = await screen({
        chain: "SOLANA_MAINNET",
        address: sol.publicKey.toBase58(),
        ownershipSignature: "0x" + bytesToHex(sig),
        ownershipPubkey: "0x" + bytesToHex(sol.publicKey.toBytes()),
        salt,
        saltOracle,
        contextId: CONTEXT_ID,
      });
      await pollUntilReady(jobId);
    } catch (e) {
      setError((e as Error).message);
      setPhase("error");
    }
  }

  async function pollUntilReady(jobId: string) {
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      const p = await pollProof(jobId);
      if (p.status === "ready") {
        setResult(p);
        setPhase("ready");
        return;
      }
      if (p.status === "failed") {
        setError(p.error ?? "proof generation failed");
        setPhase("error");
        return;
      }
    }
    throw new Error("timed out waiting for proof");
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 32 }}>
      <section style={panelStyle}>
        <h2 style={{ marginTop: 0 }}>Ethereum</h2>
        {evm.address ? (
          <>
            <div style={{ color: "#aaa", fontSize: 13 }}>
              Connected: <code>{evm.address}</code>
            </div>
            <div style={{ marginTop: 12, display: "flex", gap: 8 }}>
              <button style={primaryBtn} onClick={screenEvm} disabled={phase !== "idle"}>
                Screen this wallet
              </button>
              <button style={ghostBtn} onClick={() => disconnect()}>
                Disconnect
              </button>
            </div>
          </>
        ) : (
          <button style={primaryBtn} onClick={() => connect({ connector: connectors[0] ?? injected() })}>
            Connect EVM wallet
          </button>
        )}
      </section>

      <section style={panelStyle}>
        <h2 style={{ marginTop: 0 }}>Solana</h2>
        <WalletMultiButton style={{ background: "#1f1f1f" }} />
        {sol.publicKey && (
          <div style={{ marginTop: 12 }}>
            <div style={{ color: "#aaa", fontSize: 13 }}>
              Connected: <code>{sol.publicKey.toBase58()}</code>
            </div>
            <button
              style={{ ...primaryBtn, marginTop: 12 }}
              onClick={screenSolana}
              disabled={phase !== "idle"}
            >
              Screen this wallet
            </button>
          </div>
        )}
      </section>

      {phase === "signing" && (
        <Banner>Sign the challenge in your wallet to prove ownership…</Banner>
      )}
      {phase === "proving" && (
        <Banner>Generating proof — this typically takes 30s–3min on a beefy machine.</Banner>
      )}
      {phase === "error" && <Banner color="#f87171">Error: {error}</Banner>}

      {phase === "ready" && result?.publicInputs && (
        <Result result={result} />
      )}
    </div>
  );
}

function Result({ result }: { result: ProofResult }) {
  const v = result.publicInputs!.verdict;
  const style = VERDICT_STYLES[v];
  const sharable = JSON.stringify({
    publicInputs: result.publicInputs,
    proofB64: result.proofB64,
  });
  return (
    <section style={{ ...panelStyle, borderColor: style.color }}>
      <h2 style={{ marginTop: 0, color: style.color }}>{style.label}</h2>
      <dl style={{ fontSize: 13, color: "#ccc", margin: 0 }}>
        <Row label="Commitment" value={result.publicInputs!.commitmentCHex} />
        <Row label="Snapshot root" value={result.publicInputs!.snapshotRootHex} />
        <Row label="Nullifier" value={result.publicInputs!.nullifierHex} />
        <Row label="Epoch" value={String(result.publicInputs!.epoch)} />
      </dl>
      <div style={{ marginTop: 24, display: "flex", gap: 24, alignItems: "center" }}>
        <QRCodeSVG value={sharable.slice(0, 1024)} size={128} bgColor="#0a0a0a" fgColor="#f5f5f5" />
        <button
          style={ghostBtn}
          onClick={() => {
            navigator.clipboard.writeText(sharable);
          }}
        >
          Copy proof JSON
        </button>
      </div>
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", gap: 12, marginBottom: 4 }}>
      <dt style={{ width: 120, color: "#888" }}>{label}</dt>
      <dd style={{ margin: 0, fontFamily: "monospace", wordBreak: "break-all" }}>{value}</dd>
    </div>
  );
}

function Banner({ children, color = "#fbbf24" }: { children: React.ReactNode; color?: string }) {
  return (
    <div
      style={{
        padding: "12px 16px",
        background: "#181818",
        border: `1px solid ${color}33`,
        borderLeft: `3px solid ${color}`,
        borderRadius: 4,
        fontSize: 14,
      }}
    >
      {children}
    </div>
  );
}

const panelStyle: React.CSSProperties = {
  padding: 20,
  border: "1px solid #222",
  borderRadius: 8,
  background: "#111",
};

const primaryBtn: React.CSSProperties = {
  padding: "10px 16px",
  background: "#3b82f6",
  color: "white",
  border: 0,
  borderRadius: 4,
  fontSize: 14,
  cursor: "pointer",
};

const ghostBtn: React.CSSProperties = {
  padding: "10px 16px",
  background: "transparent",
  color: "#888",
  border: "1px solid #333",
  borderRadius: 4,
  fontSize: 14,
  cursor: "pointer",
};

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
