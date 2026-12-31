import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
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
    ],
    content_security_policy: {
      extension_pages:
        "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; worker-src 'self';",
    },
    action: { default_title: 'XGif' },
  },
});
