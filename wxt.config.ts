import { defineConfig } from 'wxt';

const e2e = process.env.PRYGIF_E2E === '1';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  // WXT 0.21 requires `vite` to be a function of the build env.
  vite: () => ({
    define: { __PRYGIF_E2E__: JSON.stringify(e2e) },
  }),
  manifest: {
    name: 'PryGif',
    description: 'Save an X post video or GIF as a ready-to-share GIF.',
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
    // CSS light-dark() needs Chromium 123; it also covers MAIN-world content
    // scripts (111) and chrome.offscreen (109).
    minimum_chrome_version: '123',
    action: {
      default_title: 'PryGif',
      // Brave/Chromium shows a generated letter placeholder in the toolbar
      // unless the action itself names its icons; manifest.icons alone is not
      // enough. Keep these sizes in sync with public/icon/ and verify-manifest.
      default_icon: {
        16: 'icon/16.png',
        32: 'icon/32.png',
        48: 'icon/48.png',
        96: 'icon/96.png',
        128: 'icon/128.png',
      },
    },
  },
});
