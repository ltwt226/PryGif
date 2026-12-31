import { defineConfig } from 'wxt';

const e2e = process.env.XGIF_E2E === '1';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  // WXT 0.21 requires `vite` to be a function of the build env.
  vite: () => ({
    define: { __XGIF_E2E__: JSON.stringify(e2e) },
  }),
  manifest: {
    name: 'XGif',
    description: 'Save an X post video or GIF as a ready-to-share GIF.',
    version: '0.1.0',
    permissions: ['storage', 'downloads', 'offscreen'],
    host_permissions: [
      'https://x.com/*',
      'https://www.x.com/*',
      'https://twitter.com/*',
      'https://www.twitter.com/*',
      'https://video.twimg.com/*',
      'https://pbs.twimg.com/*',
      ...(e2e ? ['http://127.0.0.1/*'] : []),
    ],
    content_security_policy: {
      extension_pages:
        "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; worker-src 'self';",
    },
    action: { default_title: 'XGif' },
  },
});
