/** @type {import('next').NextConfig} */
const nextConfig = {
  // API routes work in dev mode; static export in production build.
  output: process.env.NODE_ENV === 'development' ? undefined : 'export',
  images: {
    unoptimized: true,
  },
};

module.exports = nextConfig;
