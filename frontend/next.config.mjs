/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async rewrites() {
    const configuredBackend = process.env.BACKEND_URL?.trim();
    if (configuredBackend) {
      return [
        {
          source: '/api/:path*',
          destination: `${configuredBackend.replace(/\/$/, '')}/api/:path*`,
        },
      ];
    }
    // Never bake localhost/127.0.0.1 into Vercel production builds; vercel.json routes /api/(.*) to backend.
    if (process.env.VERCEL !== '1') {
      return [{ source: '/api/:path*', destination: 'http://127.0.0.1:8000/api/:path*' }];
    }
    return [];
  },
};

export default nextConfig;
