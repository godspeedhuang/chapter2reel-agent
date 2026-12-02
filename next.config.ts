import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // ffmpeg-static ships a binary; keep it out of the bundle.
  serverExternalPackages: ["ffmpeg-static"],
};

export default nextConfig;
