import { sanitizeMediaList } from '../media';
import {
  EXTRACT_WAIT_MS,
  HOOK_CHANNEL,
  HOOK_PING_TIMEOUT_MS,
  isHookMessage,
  type ExtractDiagnostics,
  type ExtractResponse,
  type HookMessage,
} from './protocol';

/** Minimal view of the page window needed to talk to the MAIN-world hook. */
export interface WindowBus {
  postMessage(data: unknown, targetOrigin: string): void;
  addEventListener(type: 'message', cb: (event: MessageEvent) => void): void;
  removeEventListener(type: 'message', cb: (event: MessageEvent) => void): void;
}

export interface ExtractionRelayOptions {
  waitMs?: number;
  pingMs?: number;
}

export interface ExtractionRelay {
  query(statusId: string): Promise<ExtractResponse>;
}

// Messages are posted to the same window only (the relay never holds a
// reference to another window), so the target origin cannot widen delivery.
const TARGET_ORIGIN = '*';

let requestCounter = 0;

function nextRequestId(): string {
  requestCounter = (requestCounter + 1) % Number.MAX_SAFE_INTEGER;
  const random = Math.random().toString(36).slice(2, 10);
  return `prygif-${Date.now().toString(36)}-${requestCounter.toString(36)}-${random}`;
}

function normalizeDuration(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return fallback;
  return value;
}

function readDiagnostics(message: HookMessage): ExtractDiagnostics | undefined {
  const raw: unknown = message.diagnostics;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  const captureCount = record.captureCount;
  const cacheKeys = record.cacheKeys;
  if (typeof captureCount !== 'number' || !Number.isFinite(captureCount) || captureCount < 0) {
    return undefined;
  }
  if (!Array.isArray(cacheKeys) || !cacheKeys.every((key): key is string => typeof key === 'string')) {
    return undefined;
  }
  return { captureCount, cacheKeys: [...cacheKeys] };
}

function buildResultResponse(statusId: string, message: HookMessage): ExtractResponse {
  const seen = message.seen === true;
  // Page data is untrusted: validate and copy each item, dropping malformed ones.
  // An unseen result never carries media, even if a forged message attached some.
  const media = seen ? sanitizeMediaList(message.media) : [];
  const status = seen ? (media.length > 0 ? 'found' : 'no-media') : 'not-found';
  const diagnostics = readDiagnostics(message);
  if (diagnostics) {
    return { ok: true, statusId, status, media, diagnostics };
  }
  return { ok: true, statusId, status, media };
}

export function createExtractionRelay(
  win: WindowBus,
  options: ExtractionRelayOptions = {},
): ExtractionRelay {
  const waitMs = normalizeDuration(options.waitMs, EXTRACT_WAIT_MS);
  const pingMs = normalizeDuration(options.pingMs, HOOK_PING_TIMEOUT_MS);

  function query(statusId: string): Promise<ExtractResponse> {
    if (typeof statusId !== 'string' || statusId.length === 0) {
      return Promise.resolve({ ok: false, error: 'Invalid status ID.' });
    }

    return new Promise<ExtractResponse>((resolve) => {
      const requestId = nextRequestId();
      let phase: 'ping' | 'query' | 'done' = 'ping';
      let timer: ReturnType<typeof setTimeout> | undefined;

      const post = (message: HookMessage): void => {
        win.postMessage(message, TARGET_ORIGIN);
      };

      const cleanup = (): void => {
        if (timer !== undefined) {
          clearTimeout(timer);
          timer = undefined;
        }
        win.removeEventListener('message', onMessage);
      };

      const finish = (response: ExtractResponse): void => {
        if (phase === 'done') return;
        phase = 'done';
        cleanup();
        resolve(response);
      };

      const onTimeout = (): void => {
        timer = undefined;
        if (phase === 'ping') {
          finish({ ok: true, statusId, status: 'hook-missing', media: [] });
          return;
        }
        if (phase === 'query') {
          try {
            post({ channel: HOOK_CHANNEL, kind: 'cancel', requestId, statusId });
          } catch {
            // The timeout result still stands even if cancel cannot be posted.
          }
          finish({ ok: true, statusId, status: 'not-found', media: [] });
        }
      };

      const onMessage = (event: MessageEvent): void => {
        try {
          if (event.source !== (win as unknown)) return;
          const data: unknown = event.data;
          if (!isHookMessage(data)) return;
          if (data.requestId !== requestId) return;

          if (phase === 'ping') {
            if (data.kind !== 'pong') return;
            if (timer !== undefined) {
              clearTimeout(timer);
              timer = undefined;
            }
            phase = 'query';
            timer = setTimeout(onTimeout, waitMs);
            post({ channel: HOOK_CHANNEL, kind: 'query', requestId, statusId });
            return;
          }

          if (phase === 'query') {
            if (data.kind !== 'result') return;
            if (typeof data.seen !== 'boolean') return;
            const rawMedia: unknown = data.media;
            // A seen status must carry a media array; anything else is malformed.
            if (data.seen && !Array.isArray(rawMedia)) return;
            if (rawMedia !== undefined && !Array.isArray(rawMedia)) return;
            finish(buildResultResponse(statusId, data));
          }
        } catch {
          // Malformed events must never break the relay or its pending query.
        }
      };

      win.addEventListener('message', onMessage);
      timer = setTimeout(onTimeout, pingMs);
      try {
        post({ channel: HOOK_CHANNEL, kind: 'ping', requestId });
      } catch {
        finish({ ok: false, error: 'Could not reach the page.' });
      }
    });
  }

  return { query };
}
