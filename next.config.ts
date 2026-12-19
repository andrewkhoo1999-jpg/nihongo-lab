import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['node:sqlite', 'kuromoji'],
  reactStrictMode: true,
};

export default nextConfig;
