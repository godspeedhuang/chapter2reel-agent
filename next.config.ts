import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // ffmpeg-static ships a binary; keep it out of the bundle.
  serverExternalPackages: ["ffmpeg-static"],
  // Keep `next dev` from appending its own block to AGENTS.md.
  agentRules: false,
};

export default nextConfig;
