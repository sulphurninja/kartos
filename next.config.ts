import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  devIndicators: false,
  // Drives a real browser for the Meta Ad Library; must not be bundled.
  serverExternalPackages: ['playwright-core'],
  // Product photos are uploaded through a server action (Recreate); the default limit is 1 MB.
  experimental: { serverActions: { bodySizeLimit: '12mb' } },
  // Lets a second dev server (e.g. for screenshots) run without sharing .next.
  distDir: process.env.NEXT_DIST_DIR || '.next',
};

export default nextConfig;
