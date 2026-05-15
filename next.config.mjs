/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverActions: {
      bodySizeLimit: "10mb",
    },
  },
  env: {
    AUTH_SECRET: process.env.AUTH_SECRET,
    NEXTAUTH_SECRET: process.env.AUTH_SECRET,
    NEXTAUTH_URL: process.env.AUTH_URL,
  },
};

export default nextConfig;
