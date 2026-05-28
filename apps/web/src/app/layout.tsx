import type { Metadata } from "next";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "zk-halal — Sharia-Compliance ZK Proofs",
  description:
    "Prove your wallet is Sharia-compliant without revealing which wallet it is.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          fontFamily: "system-ui, -apple-system, sans-serif",
          background: "#0a0a0a",
          color: "#f5f5f5",
        }}
      >
        <Providers>
          <main style={{ maxWidth: 760, margin: "0 auto", padding: "48px 24px" }}>
            <header style={{ marginBottom: 32 }}>
              <h1 style={{ fontWeight: 700, fontSize: 28, marginBottom: 4 }}>zk-halal</h1>
              <p style={{ color: "#888", margin: 0 }}>
                Zero-knowledge proof that your crypto wallet is Sharia-compliant.
              </p>
            </header>
            {children}
            <footer style={{ marginTop: 64, color: "#555", fontSize: 12 }}>
              PoC build. Anonymity set bounded by the oracle's attested set this
              epoch — see <code>docs/threat-model.md</code>.
            </footer>
          </main>
        </Providers>
      </body>
    </html>
  );
}
