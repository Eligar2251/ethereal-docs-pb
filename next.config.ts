import type { NextConfig } from 'next'

const isDev = process.env.NODE_ENV === 'development'
const pbUrl = process.env.NEXT_PUBLIC_POCKETBASE_URL ?? ''

// Извлекаем хост PocketBase для CSP
let pbHost = ''
let pbProtocol = 'https'
try {
  const u = new URL(pbUrl)
  pbHost = u.host
  pbProtocol = u.protocol.replace(':', '')
} catch {
  pbHost = ''
}

const isLocalPb = pbHost.includes('localhost') || pbHost.includes('127.0.0.1')

// WebSocket URL
const pbWsUrl = pbUrl
  .replace('https://', 'wss://')
  .replace('http://', 'ws://')

const CSP = [
  `default-src 'self'`,
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`,
  `font-src 'self' https://fonts.gstatic.com data:`,
  `img-src 'self' blob: data: ${pbHost ? `${pbProtocol}://${pbHost}` : ''}`,
  `connect-src 'self' ${pbUrl} ${pbWsUrl}${isDev ? ' ws://localhost:* http://localhost:* ws://127.0.0.1:* http://127.0.0.1:*' : ''}`,
  `frame-src 'none'`,
  `frame-ancestors 'none'`,
  `object-src 'none'`,
  `base-uri 'self'`,
  `form-action 'self'`,
  // НЕ добавляем upgrade-insecure-requests если PB локальный (HTTP)
  ...(isLocalPb ? [] : ['upgrade-insecure-requests']),
]
  .join('; ')
  .trim()

const nextConfig: NextConfig = {
  reactStrictMode: true,

  images: {
    remotePatterns: pbHost
      ? [{ protocol: pbProtocol as 'http' | 'https', hostname: pbHost }]
      : [],
  },

  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-XSS-Protection', value: '0' },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          // HSTS только для production (не для localhost)
          ...(isDev
            ? []
            : [
                {
                  key: 'Strict-Transport-Security',
                  value: 'max-age=31536000; includeSubDomains; preload',
                },
              ]),
          { key: 'Content-Security-Policy', value: CSP },
          {
            key: 'Permissions-Policy',
            value: [
              'camera=()',
              'microphone=()',
              'geolocation=()',
              'payment=()',
              'usb=()',
            ].join(', '),
          },
          { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          // credentialless может мешать локальному PB — меняем на unsafe-none в dev
          {
            key: 'Cross-Origin-Embedder-Policy',
            value: isDev ? 'unsafe-none' : 'credentialless',
          },
        ],
      },
      {
        source: '/_next/static/(.*)',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
          { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
        ],
      },
    ]
  },
}

export default nextConfig