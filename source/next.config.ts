import type { NextConfig } from 'next';
const mode = process.env.PB_MODE || 'local';
if (!['live', 'demo', 'local'].includes(mode)) throw Error('Unsupported PB_MODE');
const basePath = mode === 'demo' ? process.env.PB_BASE_PATH || '' : '';
if (basePath && !/^\/[\w-][\w.-]*$/.test(basePath)) throw Error('Invalid PB_BASE_PATH');
const config: NextConfig = {
  turbopack: {
    resolveAlias:
      mode === 'local'
        ? {}
        : { 'pb-settings': './lib/public-access.ts', 'pb-access': './lib/public-access.ts' },
  },
  basePath,
  trailingSlash: mode !== 'local',
  env: { NEXT_PUBLIC_PB_MODE: mode, NEXT_PUBLIC_PB_BASE: basePath },
  devIndicators: false,
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
  ...(process.env.NODE_ENV === 'production'
    ? { output: 'export' as const, images: { unoptimized: true } }
    : mode !== 'local'
      ? {}
      : {
          experimental: { proxyTimeout: 360_000, proxyClientMaxBodySize: '250mb' },
          async rewrites() {
            return [
              {
                source: '/api/:path*',
                destination: 'http://127.0.0.1:' + (process.env.POSTBRIDGE_API_PORT || 8798) + '/api/:path*',
              },
            ];
          },
        }),
};
export default config;
