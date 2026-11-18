import type { NextConfig } from "next";

const nextConfig = {
  reactStrictMode: true,
  allowedDevOrigins: [
    'https://next-js-form-with-slack-interactivi-three.vercel.app',
    // Cloudflare quick tunnels used for Teams local testing (hostname changes each run)
    '*.trycloudflare.com',
  ],
};

export default nextConfig;
