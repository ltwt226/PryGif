import { createExtractionCache, type ExtractionCache } from './cache';
import {
  HOOK_CHANNEL,
  isHookMessage,
  type ExtractDiagnostics,
  type HookMessage,
} from './protocol';

type UnknownRecord = Record<string, unknown>;
type HookWindow = Window & { [key: symbol]: unknown };

const INSTALLED_FLAG = Symbol.for('prygif.pageHook.installed');
const OBSERVED_URL_PATTERN = /\/graphql\/|\/i\/api\/|\/2\/timeline/;
const X_PAGE_ORIGINS = new Set([
  'https://x.com',
  'https://www.x.com',
  'https://twitter.com',
  'https://www.twitter.com',
]);
const X_API_ORIGINS = new Set(['https://api.x.com', 'https://api.twitter.com']);

function isObservedOrigin(parsedOrigin: string, pageOrigin: string): boolean {
  return (
    parsedOrigin === pageOrigin ||
    (X_PAGE_ORIGINS.has(pageOrigin) && X_API_ORIGINS.has(parsedOrigin))
  );
}
const INLINE_JSON_MAX_LENGTH = 3_000_000;
const INLINE_STATE_KEYS = ['__INITIAL_STATE__', '__NEXT_DATA__'] as const;
// The hook only ever posts to its own window; the page's MAIN world can read
// these messages anyway, so there is no cross-origin delivery to constrain.
const TARGET_ORIGIN = '*';

function requestUrlOf(input: unknown): string | null {
  try {
    if (typeof input === 'string') return input;
    if (input !== null && typeof input === 'object') {
      const maybeUrl = (input as { url?: unknown }).url;
      if (typeof maybeUrl === 'string') return maybeUrl;
      return String(input);
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Installs the MAIN-world capture hook on `win`.
 *
 * Observes X GraphQL/API JSON responses (fetch + XHR), scans same-page JSON
 * state at DOM ready, and answers relay ping/query/cancel messages over
 * window.postMessage. Every failure is swallowed so the host page is never
 * affected; calling it more than once on the same window is a no-op.
 */
export function installPageHook(win: Window = window): void {
  const flagged = win as unknown as HookWindow;
  try {
    if (flagged[INSTALLED_FLAG]) return;
    flagged[INSTALLED_FLAG] = true;
  } catch {
    // If the marker cannot be stored, still install once best-effort.
  }

  // `Window` alone omits constructors that live on globalThis (URL, XHR).
  const globals = win as unknown as Window & typeof globalThis;
  const cache: ExtractionCache = createExtractionCache();
  let captureCount = 0;
  // requestId -> statusId for queries waiting on a not-yet-seen status.
  const pending = new Map<string, string>();

  function post(message: HookMessage): void {
    try {
      win.postMessage(message, TARGET_ORIGIN);
    } catch {
      // The page may be tearing down; dropping a message is harmless.
    }
  }

  function diagnostics(): ExtractDiagnostics {
    try {
      return { captureCount, cacheKeys: cache.keys() };
    } catch {
      return { captureCount, cacheKeys: [] };
    }
  }

  function sendResult(requestId: string, statusId: string, seenInThisIngest = false): void {
    try {
      const { seen, media } = cache.lookup(statusId, seenInThisIngest);
      post({
        channel: HOOK_CHANNEL,
        kind: 'result',
        requestId,
        statusId,
        seen,
        media,
        diagnostics: diagnostics(),
      });
    } catch {
      // Drop undeliverable results rather than disturbing the page.
    }
  }

  function resolvePending(newlySeen: string[]): void {
    if (pending.size === 0) return;
    const seenSet = new Set(newlySeen);
    for (const [requestId, statusId] of Array.from(pending.entries())) {
      if (!seenSet.has(statusId)) continue;
      pending.delete(requestId);
      // The status was seen even if a huge payload evicted it from the cache
      // before this pending query resolved.
      sendResult(requestId, statusId, true);
    }
  }

  function ingestPayload(payload: unknown, source?: string): void {
    try {
      if (payload === null || typeof payload !== 'object') return;
      captureCount += 1;
      const newlySeen = cache.ingest(payload, source);
      if (newlySeen.length > 0) resolvePending(newlySeen);
    } catch {
      // Extraction must never throw into the host page.
    }
  }

  function resolveObservedUrl(raw: string | null): string | null {
    if (!raw) return null;
    try {
      const UrlCtor = globals.URL;
      if (typeof UrlCtor !== 'function') return null;
      const base = win.location?.href;
      const origin = win.location?.origin;
      let parsed: URL;
      if (base) {
        parsed = new UrlCtor(raw, base);
      } else {
        parsed = new UrlCtor(raw);
      }
      if (origin && origin !== 'null' && !isObservedOrigin(parsed.origin, origin)) return null;
      const target = parsed.pathname + parsed.search;
      return OBSERVED_URL_PATTERN.test(target) ? parsed.href : null;
    } catch {
      return null;
    }
  }

  function observeFetchResponse(response: Response, url: string): void {
    try {
      if (!response || response.ok !== true) return;
      const contentType = response.headers?.get?.('content-type');
      if (typeof contentType === 'string' && contentType.length > 0 && !/json/i.test(contentType)) {
        return;
      }
      const clone = response.clone();
      clone.json().then(
        (payload: unknown) => ingestPayload(payload, url),
        () => {},
      );
    } catch {
      // A response that cannot be cloned or parsed is simply not observed.
    }
  }

  function wrapFetch(): void {
    const originalFetch = win.fetch;
    if (typeof originalFetch !== 'function') return;
    const wrappedFetch = function (
      this: unknown,
      ...args: Parameters<typeof fetch>
    ): Promise<Response> {
      // Call the original exactly as the page did; errors propagate untouched.
      const promise = Reflect.apply(originalFetch, this, args) as Promise<Response>;
      try {
        const observedUrl = resolveObservedUrl(requestUrlOf(args[0]));
        if (observedUrl && promise && typeof promise.then === 'function') {
          promise.then(
            (response) => {
              try {
                observeFetchResponse(response, observedUrl);
              } catch {
                // Ignore; the page already has its response.
              }
            },
            () => {},
          );
        }
      } catch {
        // Observation setup must never affect the page's fetch call.
      }
      return promise;
    };
    win.fetch = wrappedFetch as typeof fetch;
  }

  function observeXhrResponse(xhr: XMLHttpRequest, url: string | undefined): void {
    if (!url) return;
    try {
      const status = xhr.status;
      if (status < 200 || status >= 300) return;
      const responseType = xhr.responseType;
      let payload: unknown;
      if (responseType === 'json') {
        payload = xhr.response;
      } else if (responseType === '' || responseType === 'text') {
        const text = xhr.responseText;
        if (typeof text !== 'string' || text.length === 0) return;
        payload = JSON.parse(text);
      } else {
        return;
      }
      ingestPayload(payload, url);
    } catch {
      // Non-JSON or unreadable XHR responses are ignored.
    }
  }

  function wrapXhr(): void {
    const XHR = globals.XMLHttpRequest;
    if (typeof XHR !== 'function' || !XHR.prototype) return;
    const proto = XHR.prototype;
    const originalOpen = proto.open;
    const originalSend = proto.send;
    if (typeof originalOpen !== 'function' || typeof originalSend !== 'function') return;
    const observedUrls = new WeakMap<XMLHttpRequest, string>();
    const loadHandlers = new WeakMap<XMLHttpRequest, () => void>();

    const detachLoadHandler = (xhr: XMLHttpRequest): void => {
      const handler = loadHandlers.get(xhr);
      if (handler) {
        xhr.removeEventListener('load', handler);
        loadHandlers.delete(xhr);
      }
    };

    const wrappedOpen = function (this: XMLHttpRequest, ...args: unknown[]): void {
      try {
        // A reused XHR may still carry a listener from an aborted request.
        detachLoadHandler(this);
        const raw = args[1];
        const rawUrl =
          typeof raw === 'string'
            ? raw
            : typeof globals.URL === 'function' && raw instanceof globals.URL
              ? raw.href
              : null;
        const resolved = resolveObservedUrl(rawUrl);
        if (resolved) observedUrls.set(this, resolved);
        else observedUrls.delete(this);
      } catch {
        // Never interfere with open().
      }
      return Reflect.apply(originalOpen, this, args);
    };

    const wrappedSend = function (this: XMLHttpRequest, ...args: unknown[]): void {
      try {
        detachLoadHandler(this);
        const observedUrl = observedUrls.get(this);
        if (observedUrl) {
          const xhr = this;
          const onLoad = () => {
            loadHandlers.delete(xhr);
            try {
              observeXhrResponse(xhr, observedUrl);
            } catch {
              // Ignore observer failures.
            }
          };
          loadHandlers.set(xhr, onLoad);
          xhr.addEventListener('load', onLoad, { once: true });
        }
      } catch {
        // Never interfere with send().
      }
      return Reflect.apply(originalSend, this, args);
    };

    proto.open = wrappedOpen as XMLHttpRequest['open'];
    proto.send = wrappedSend as XMLHttpRequest['send'];
  }

  function scanInlineScripts(): void {
    try {
      const doc = win.document;
      if (!doc || typeof doc.querySelectorAll !== 'function') return;
      const scripts = doc.querySelectorAll('script[type="application/json"]');
      scripts.forEach((script) => {
        try {
          const text = script.textContent ?? '';
          if (text.length === 0 || text.length >= INLINE_JSON_MAX_LENGTH) return;
          let payload: unknown;
          try {
            payload = JSON.parse(text);
          } catch {
            return;
          }
          ingestPayload(payload, 'inline-json');
        } catch {
          // Skip malformed script elements.
        }
      });
    } catch {
      // Inline JSON is a best-effort secondary source.
    }
  }

  function scanGlobalState(): void {
    for (const key of INLINE_STATE_KEYS) {
      try {
        const value = (win as unknown as UnknownRecord)[key];
        if (value !== null && typeof value === 'object') ingestPayload(value, key);
      } catch {
        // Ignore hostile getters or malformed globals.
      }
    }
  }

  function scanPageState(): void {
    scanInlineScripts();
    scanGlobalState();
  }

  function schedulePageScan(): void {
    try {
      const doc = win.document;
      if (!doc) return;
      if (doc.readyState === 'loading') {
        doc.addEventListener(
          'DOMContentLoaded',
          () => {
            try {
              scanPageState();
            } catch {
              // Best-effort scan only.
            }
          },
          { once: true },
        );
      } else {
        scanPageState();
      }
    } catch {
      // Best-effort scan only.
    }
  }

  function onMessage(event: MessageEvent): void {
    try {
      if (event.source !== (win as unknown)) return;
      const data: unknown = event.data;
      if (!isHookMessage(data)) return;

      if (data.kind === 'ping') {
        post({ channel: HOOK_CHANNEL, kind: 'pong', requestId: data.requestId });
        return;
      }

      if (data.kind === 'query') {
        const statusId = data.statusId;
        if (typeof statusId !== 'string' || statusId.length === 0) return;
        const { seen } = cache.lookup(statusId);
        if (seen) {
          sendResult(data.requestId, statusId);
        } else {
          pending.set(data.requestId, statusId);
        }
        return;
      }

      if (data.kind === 'cancel') {
        pending.delete(data.requestId);
      }
    } catch {
      // Ignore malformed or hostile messages.
    }
  }

  try {
    win.addEventListener('message', onMessage);
  } catch {
    // Without the listener the hook will simply time out; nothing to crash.
  }
  try {
    wrapFetch();
  } catch {
    // Observing fetch is best-effort.
  }
  try {
    wrapXhr();
  } catch {
    // Observing XHR is best-effort.
  }
  try {
    schedulePageScan();
  } catch {
    // Inline state scanning is best-effort.
  }
}
