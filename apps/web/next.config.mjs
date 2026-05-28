/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@zk-halal/shared-types"],
  env: {
    NEXT_PUBLIC_PROVER_API: process.env.NEXT_PUBLIC_PROVER_API ?? "http://localhost:4003",
  },
};

export default nextConfig;
