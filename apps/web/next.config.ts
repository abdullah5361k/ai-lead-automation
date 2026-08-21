import type { NextConfig } from 'next';

const apiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:3001';
new URL(apiBaseUrl);

const nextConfig: NextConfig = {
  reactStrictMode: true,
};
export default nextConfig;
