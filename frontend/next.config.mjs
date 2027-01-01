/** @type {import('next').NextConfig} */
const isProd = process.env.NODE_ENV === 'production';

function validBackendUrl(raw) {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') return parsed.origin;
    if (!isProd && parsed.protocol === 'http:') return parsed.origin;
    return null;
  } catch {
    return null;
  }
}

const SECURITY_HEADERS = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  {
    key: 'Content-Security-Policy',
    value:
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https:; worker-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  },
];

if (isProd) {
  SECURITY_HEADERS.unshift({
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  });
}

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: SECURITY_HEADERS,
      },
    ];
  },
  async rewrites() {
    // On Vercel, vercel.json routes /api/(.*) directly to the backend service.
    if (process.env.VERCEL === '1') {
      return [];
    }
    const configuredBackend = validBackendUrl(process.env.BACKEND_URL?.trim());
    if (configuredBackend) {
      return [
        {
          source: '/api/:path*',
          destination: `${configuredBackend}/api/:path*`,
        },
      ];
    }
    // Never bake localhost/127.0.0.1 into production builds.
    if (!isProd) {
      return [{ source: '/api/:path*', destination: 'http://127.0.0.1:8000/api/:path*' }];
    }
    return [];
  },
};

export default nextConfig;
