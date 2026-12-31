import type { MediaItem } from '../types';

/** How long the relay waits for a not-yet-seen status to arrive from the page hook. */
export const EXTRACT_WAIT_MS = 5000;
/** How long the relay waits for the MAIN-world hook to answer a ping. */
export const HOOK_PING_TIMEOUT_MS = 500;
/** window.postMessage channel shared only by the page hook and the relay. */
export const HOOK_CHANNEL = 'prygif-page-hook';
/** Runtime message type the popup sends to the relay content script. */
export const EXTRACT_MESSAGE_TYPE = 'PRYGIF_EXTRACT';

export type ExtractStatus = 'found' | 'no-media' | 'not-found' | 'hook-missing';

export interface ExtractDiagnostics {
  captureCount: number;
  cacheKeys: string[];
}

export interface ExtractRequest {
  type: typeof EXTRACT_MESSAGE_TYPE;
  statusId: string;
}

export type ExtractResponse =
  | {
      ok: true;
      statusId: string;
      status: ExtractStatus;
      media: MediaItem[];
      diagnostics?: ExtractDiagnostics;
    }
  | { ok: false; error: string };

export type HookMessageKind = 'ping' | 'query' | 'cancel' | 'pong' | 'result';

export interface HookMessage {
  channel: typeof HOOK_CHANNEL;
  kind: HookMessageKind;
  requestId: string;
  statusId?: string;
  seen?: boolean;
  media?: MediaItem[];
  diagnostics?: ExtractDiagnostics;
}

const HOOK_MESSAGE_KINDS: ReadonlySet<string> = new Set([
  'ping',
  'query',
  'cancel',
  'pong',
  'result',
]);

/** Structural guard for window messages crossing the MAIN/ISOLATED boundary. */
export function isHookMessage(value: unknown): value is HookMessage {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    record.channel === HOOK_CHANNEL &&
    typeof record.kind === 'string' &&
    HOOK_MESSAGE_KINDS.has(record.kind) &&
    typeof record.requestId === 'string' &&
    record.requestId.length > 0
  );
}
