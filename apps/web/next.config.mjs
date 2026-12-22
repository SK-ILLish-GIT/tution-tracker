const apiOrigin = process.env.API_ORIGIN ?? 'http://localhost:4000';
const isProduction = process.env.NODE_ENV === 'production';
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const connectSources = ["'self'"];
if (supabaseUrl) {
  const { origin, protocol } = new URL(supabaseUrl);
  if (protocol === 'https:') connectSources.push(origin, origin.replace(/^https:/, 'wss:'));
}

// Browser protections sent with every page. The content policy only applies to a production build:
// the development server needs inline and eval'd scripts for hot reloading.
//  - Only the configured Supabase project may receive cross-origin API and realtime connections.
//  - 'unsafe-inline' is needed because the framework writes inline scripts and the theme script
//    runs before first paint; replacing both with nonces is a later improvement.
//  - Nobody may put the app in a frame (clickjacking), and forms can only post back to the app.
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  `connect-src ${connectSources.join(' ')}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  ...(isProduction
    ? [
        { key: 'Content-Security-Policy', value: contentSecurityPolicy },
        // Only meaningful over HTTPS, which production requires.
        { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
      ]
    : []),
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Keep the Home tab tappable when previewing on a phone.
  devIndicators: false,
  poweredByHeader: false,
  // Same-origin API access, so the httpOnly refresh cookie works without CORS or third-party cookies.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiOrigin}/api/:path*` }];
  },
  // Teacher pages that moved (see docs/14-teacher-app-map.md). Old links and notification links keep working.
  async redirects() {
    const t = '/:slug/teacher';
    return [
      { source: `${t}/timetable`, destination: `${t}/classes`, permanent: false },
      { source: `${t}/sessions/:id`, destination: `${t}/classes/:id`, permanent: false },
      { source: `${t}/holidays`, destination: `${t}/classes`, permanent: false },
      { source: `${t}/students`, destination: `${t}/batches`, permanent: false },
      {
        source: `${t}/batches/:id/sheet`,
        destination: `${t}/batches/:id?tab=classes`,
        permanent: false,
      },
      { source: `${t}/billing`, destination: `${t}/settings/billing`, permanent: false },
    ];
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
