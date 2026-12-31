import { installPageHook } from '../lib/extraction/page-hook';
import { X_URL_MATCHES } from '../lib/site';

export default defineContentScript({
  matches: [...X_URL_MATCHES],
  runAt: 'document_start',
  world: 'MAIN',
  main() {
    installPageHook(window);
  },
});
