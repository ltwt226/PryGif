import {
  EXTRACT_MESSAGE_TYPE,
  type ExtractResponse,
} from '../lib/extraction/protocol';
import { createExtractionRelay, type WindowBus } from '../lib/extraction/relay';
import { X_URL_MATCHES } from '../lib/site';

export default defineContentScript({
  matches: [...X_URL_MATCHES],
  runAt: 'document_start',
  world: 'ISOLATED',
  main() {
    const relay = createExtractionRelay(window as unknown as WindowBus);
    browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg?.type !== EXTRACT_MESSAGE_TYPE) return;
      const statusId = typeof msg.statusId === 'string' ? msg.statusId : '';
      relay.query(statusId).then(
        (response: ExtractResponse) => {
          try {
            sendResponse(response);
          } catch {
            // The popup may have closed while the query was in flight.
          }
        },
        () => {
          try {
            sendResponse({ ok: false, error: 'Extraction failed.' } satisfies ExtractResponse);
          } catch {
            // The popup may have closed while the query was in flight.
          }
        },
      );
      return true;
    });
  },
});
