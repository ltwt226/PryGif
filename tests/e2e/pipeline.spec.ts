import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type {
  OffscreenRunResponse,
  OffscreenStatus,
  PipelineResult,
} from '../../lib/messages';
import type { ConversionSnapshot } from '../../lib/types';
import { EXTENSION_DIST, launchWithExtension } from './helpers';

interface BridgeError {
  code?: unknown;
  message?: unknown;
}

interface BridgeMessage {
  type?: unknown;
  jobId?: unknown;
  phase?: unknown;
  result?: unknown;
  error?: BridgeError;
}

interface PrygifBridge {
  send(message: unknown): Promise<unknown>;
  getState(): Promise<unknown>;
  downloadsSearch(query: Record<string, unknown>): Promise<unknown>;
  messages: BridgeMessage[];
}

declare global {
  interface Window {
    prygifBridge: PrygifBridge;
  }
}

const FIXTURE_PATH = path.resolve('tests/fixtures/.cache/sample-360.mp4');
const BAD_VIDEO_BYTES = Buffer.alloc(100, 0x21);
const COMPACT_CONVERSION: ConversionSnapshot = { maxShortSide: 480, maxFps: 15, lossy: 30 };
const SCALED_CONVERSION: ConversionSnapshot = { maxShortSide: 240, maxFps: 12, lossy: 30 };

let server: Server | undefined;
let origin = '';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function profileDir(): string {
  const dir = test.info().outputPath('brave-profile');
  mkdirSync(dir, { recursive: true });
  return dir;
}

test.beforeAll(async () => {
  server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (request.method !== 'GET') {
      response.writeHead(405);
      response.end();
      return;
    }
    if (url.pathname === '/sample-360.mp4') {
      if (!existsSync(FIXTURE_PATH)) {
        response.writeHead(404);
        response.end();
        return;
      }
      response.writeHead(200, {
        'content-type': 'video/mp4',
        'content-length': String(statSync(FIXTURE_PATH).size),
      });
      createReadStream(FIXTURE_PATH).pipe(response);
      return;
    }
    if (url.pathname === '/bad.mp4') {
      response.writeHead(200, {
        'content-type': 'video/mp4',
        'content-length': String(BAD_VIDEO_BYTES.length),
      });
      response.end(BAD_VIDEO_BYTES);
      return;
    }
    response.writeHead(404);
    response.end();
  });
  await new Promise<void>((resolve, reject) => {
    server!.once('error', reject);
    server!.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address() as AddressInfo;
  origin = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => {
  if (!server) return;
  const current = server;
  server = undefined;
  await new Promise<void>((resolve) => current.close(() => resolve()));
});

function requireFixture(): void {
  test.skip(
    !existsSync(FIXTURE_PATH),
    'E2E fixture is missing: run "npm run fixtures:e2e" first (downloads tests/fixtures/.cache/sample-360.mp4).',
  );
}

function requireE2eBuild(): void {
  const bridgePath = path.join(EXTENSION_DIST, 'bridge.html');
  if (!existsSync(bridgePath)) {
    throw new Error(`E2E bridge not found at ${bridgePath}. Run "npm run build:e2e" first.`);
  }
}

async function bridgeSend<T>(page: Page, message: unknown): Promise<T> {
  return (await page.evaluate(async (payload) => {
    return await window.prygifBridge.send(payload);
  }, message)) as T;
}

async function readMessages(page: Page): Promise<BridgeMessage[]> {
  return await page.evaluate(() => window.prygifBridge.messages.slice());
}

async function readGifInfo(
  page: Page,
  blobUrl: string,
): Promise<{
  byteLength: number;
  header: string;
  width: number;
  height: number;
  loopCount: number | null;
  frameCount: number;
}> {
  return await page.evaluate(async (url) => {
    const response = await fetch(url);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const ascii = (start: number, length: number) =>
      Array.from(bytes.subarray(start, start + length), (byte) => String.fromCharCode(byte)).join('');
    const width = (bytes[6] ?? 0) | ((bytes[7] ?? 0) << 8);
    const height = (bytes[8] ?? 0) | ((bytes[9] ?? 0) << 8);
    const signature = 'NETSCAPE2.0';
    let loopCount: number | null = null;
    for (let i = 0; i + signature.length + 4 <= bytes.length; i += 1) {
      let matched = true;
      for (let j = 0; j < signature.length; j += 1) {
        if (bytes[i + j] !== signature.charCodeAt(j)) {
          matched = false;
          break;
        }
      }
      if (matched) {
        // 0x21 0xFF 0x0B "NETSCAPE2.0" 0x03 0x01 <loop lo> <loop hi> 0x00
        loopCount = (bytes[i + 13] ?? 0) | ((bytes[i + 14] ?? 0) << 8);
        break;
      }
    }

    // Count image descriptors while walking the GIF block structure.
    let offset = 13;
    const screenPacked = bytes[10] ?? 0;
    if (screenPacked & 0x80) {
      offset += 3 * (1 << ((screenPacked & 0x07) + 1));
    }
    const skipSubBlocks = () => {
      while (offset < bytes.length) {
        const size = bytes[offset++] ?? 0;
        if (size === 0) break;
        offset += size;
      }
    };
    let frameCount = 0;
    while (offset < bytes.length) {
      const marker = bytes[offset++] ?? 0;
      if (marker === 0x3b) break;
      if (marker === 0x21) {
        offset += 1; // extension label
        skipSubBlocks();
      } else if (marker === 0x2c) {
        frameCount += 1;
        const imagePacked = bytes[offset + 8] ?? 0;
        offset += 9;
        if (imagePacked & 0x80) {
          offset += 3 * (1 << ((imagePacked & 0x07) + 1));
        }
        offset += 1; // LZW minimum code size
        skipSubBlocks();
      } else {
        break;
      }
    }
    return { byteLength: bytes.length, header: ascii(0, 6), width, height, loopCount, frameCount };
  }, blobUrl);
}

async function readStatusAndMessages(
  page: Page,
): Promise<{ status: OffscreenStatus; messages: BridgeMessage[] }> {
  return await page.evaluate(async () => {
    const status = (await window.prygifBridge.send({
      type: 'PRYGIF_OFFSCREEN_STATUS',
    })) as OffscreenStatus;
    return { status, messages: window.prygifBridge.messages.slice() };
  });
}

async function closeOffscreen(page: Page): Promise<void> {
  try {
    await page.evaluate(async () => {
      await chrome.offscreen.closeDocument();
    });
  } catch {
    // The document may already be gone or the page may have closed.
  }
}

async function openBridge(context: Awaited<ReturnType<typeof launchWithExtension>>['context'], extensionId: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/bridge.html`);
  await page.waitForFunction(() => typeof window.prygifBridge?.send === 'function');
  return page;
}

async function waitForOffscreenReady(page: Page): Promise<void> {
  const deadline = Date.now() + 20_000;
  let lastError = '';
  while (Date.now() < deadline) {
    try {
      const status = await bridgeSend<OffscreenStatus>(page, { type: 'PRYGIF_OFFSCREEN_STATUS' });
      if (status && typeof status === 'object' && status.state === 'idle') return;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await delay(100);
  }
  throw new Error(`Offscreen document did not answer PRYGIF_OFFSCREEN_STATUS: ${lastError}`);
}

async function createOffscreenDocument(page: Page): Promise<void> {
  // Reason codes: the conversion needs workers and creates a Blob URL.
  await page.evaluate(async () => {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['WORKERS', 'BLOBS'],
      justification: 'Run the local GIF conversion pipeline for e2e coverage.',
    });
  });
  await waitForOffscreenReady(page);
}

async function withOffscreenBridge(run: (page: Page) => Promise<void>): Promise<void> {
  const { context, extensionId } = await launchWithExtension(profileDir());
  let page: Page | null = null;
  try {
    page = await openBridge(context, extensionId);
    await createOffscreenDocument(page);
    await run(page);
  } finally {
    if (page) {
      await closeOffscreen(page);
      await page.close().catch(() => {});
    }
    await context.close().catch(() => {});
  }
}

async function sendRun(
  page: Page,
  jobId: string,
  conversion: ConversionSnapshot,
  videoUrl: string,
): Promise<OffscreenRunResponse> {
  return await bridgeSend<OffscreenRunResponse>(page, {
    type: 'PRYGIF_OFFSCREEN_RUN',
    jobId,
    conversion,
    media: {
      kind: 'video',
      variants: [{ url: videoUrl, bitrate: 0, contentType: 'video/mp4' }],
    },
  });
}

interface JobSettlement {
  status: OffscreenStatus;
  messages: BridgeMessage[];
  error: BridgeMessage | undefined;
  sawResultReady: boolean;
}

async function waitForJobSettlement(
  page: Page,
  jobId: string,
  timeoutMs: number,
): Promise<JobSettlement> {
  const deadline = Date.now() + timeoutMs;
  let sawResultReady = false;
  let lastStatus: OffscreenStatus | null = null;
  let lastMessages: BridgeMessage[] = [];

  while (Date.now() < deadline) {
    const snapshot = await readStatusAndMessages(page);
    lastStatus = snapshot.status;
    lastMessages = snapshot.messages;

    if (snapshot.status.state === 'result-ready' && snapshot.status.jobId === jobId) {
      sawResultReady = true;
    }
    const error = snapshot.messages.find(
      (message) => message.type === 'PRYGIF_JOB_ERROR' && message.jobId === jobId,
    );
    const resultMessage = snapshot.messages.find(
      (message) => message.type === 'PRYGIF_JOB_RESULT' && message.jobId === jobId,
    );
    if (error || sawResultReady || resultMessage) {
      // Re-read so the returned status reflects the state after the message.
      const final = await readStatusAndMessages(page);
      const finalError = final.messages.find(
        (message) => message.type === 'PRYGIF_JOB_ERROR' && message.jobId === jobId,
      );
      return {
        status: final.status,
        messages: final.messages,
        error: finalError ?? error,
        sawResultReady:
          sawResultReady || (final.status.state === 'result-ready' && final.status.jobId === jobId),
      };
    }
    await delay(200);
  }

  throw new Error(
    `Timed out after ${timeoutMs} ms waiting for job ${jobId}: ` +
      `status=${JSON.stringify(lastStatus)} messages=${JSON.stringify(lastMessages)}`,
  );
}

test('converts a local MP4 into an optimized looping GIF with an explicit conversion snapshot', async () => {
  requireFixture();
  requireE2eBuild();

  const jobId = 'e2e-1';
  await withOffscreenBridge(async (page) => {
    const startedAt = Date.now();
    const response = await sendRun(page, jobId, COMPACT_CONVERSION, `${origin}/sample-360.mp4`);
    expect(response).toEqual({ ok: true });

    const settlement = await waitForJobSettlement(page, jobId, 120_000);
    const elapsedMs = Date.now() - startedAt;
    test.info().annotations.push({ type: 'timing', description: `conversion took ${elapsedMs} ms` });
    expect(settlement.error, `unexpected job error: ${JSON.stringify(settlement.error)}`).toBeUndefined();
    expect(settlement.status.state).toBe('result-ready');
    if (settlement.status.state !== 'result-ready') throw new Error('expected result-ready status');

    const result: PipelineResult = settlement.status.result;
    expect(result.outputWidth).toBe(640);
    expect(result.outputHeight).toBe(360);
    expect(result.bytes).toBeGreaterThan(0);
    expect(result.rawGifBytes).toBeGreaterThan(0);
    expect(result.bytes).not.toBe(result.rawGifBytes);
    expect(result.blobUrl.startsWith('blob:')).toBe(true);
    expect(result.durationSec).toBeGreaterThan(9);
    expect(result.durationSec).toBeLessThan(11);

    // The result notification follows the status transition; wait for it to land.
    await expect
      .poll(
        async () =>
          (await readMessages(page)).some(
            (message) => message.type === 'PRYGIF_JOB_RESULT' && message.jobId === jobId,
          ),
        { timeout: 5_000 },
      )
      .toBe(true);
    const messages = await readMessages(page);
    const phases = messages
      .filter((message) => message.type === 'PRYGIF_JOB_PROGRESS' && message.jobId === jobId)
      .map((message) => message.phase);
    expect(phases).toEqual(['fetching', 'converting', 'optimizing']);
    const resultMessage = messages.find(
      (message) => message.type === 'PRYGIF_JOB_RESULT' && message.jobId === jobId,
    );
    expect(resultMessage?.result).toEqual(result);

    const gif = await readGifInfo(page, result.blobUrl);

    expect(gif.byteLength).toBe(result.bytes);
    expect(gif.header).toBe('GIF89a');
    expect(gif.width).toBe(640);
    expect(gif.height).toBe(360);
    expect(gif.loopCount).toBe(0);
    expect(gif.frameCount).toBeGreaterThan(100);
  });
});

test('applies the conversion snapshot scale and frame-rate caps in real FFmpeg', async () => {
  requireFixture();
  requireE2eBuild();

  const jobId = 'e2e-scaled-1';
  await withOffscreenBridge(async (page) => {
    const response = await sendRun(page, jobId, SCALED_CONVERSION, `${origin}/sample-360.mp4`);
    expect(response).toEqual({ ok: true });

    const settlement = await waitForJobSettlement(page, jobId, 120_000);
    expect(settlement.error, `unexpected job error: ${JSON.stringify(settlement.error)}`).toBeUndefined();
    expect(settlement.status.state).toBe('result-ready');
    if (settlement.status.state !== 'result-ready') throw new Error('expected result-ready status');

    const result: PipelineResult = settlement.status.result;
    // 640x360 scaled to short side 240: 240/360 * 640 = 426.67, rounded to 427.
    expect(result.outputWidth).toBe(427);
    expect(result.outputHeight).toBe(240);
    expect(result.bytes).toBeGreaterThan(0);

    const gif = await readGifInfo(page, result.blobUrl);
    expect(gif.byteLength).toBe(result.bytes);
    expect(gif.header).toBe('GIF89a');
    expect(gif.width).toBe(427);
    expect(gif.height).toBe(240);
    expect(gif.loopCount).toBe(0);
    // ~10 s at 12 fps yields ~120 frames (the 30 fps source has ~300).
    expect(gif.frameCount).toBeGreaterThanOrEqual(100);
    expect(gif.frameCount).toBeLessThanOrEqual(135);
  });
});

test('retains an offscreen error for reconcile and runs cleanly on a fresh document', async () => {
  requireE2eBuild();

  const jobId = 'e2e-bad-1';
  await withOffscreenBridge(async (page) => {
    const response = await sendRun(page, jobId, COMPACT_CONVERSION, `${origin}/bad.mp4`);
    expect(response).toEqual({ ok: true });

    const settlement = await waitForJobSettlement(page, jobId, 30_000);
    expect(settlement.error).toBeDefined();
    expect(settlement.error?.type).toBe('PRYGIF_JOB_ERROR');
    expect(settlement.error?.error?.code).toBe('probe-failed');
    expect(settlement.error?.error?.message).toBe('Could not read video metadata.');
    expect(settlement.sawResultReady).toBe(false);
    expect(
      settlement.messages.some(
        (message) => message.type === 'PRYGIF_JOB_RESULT' && message.jobId === jobId,
      ),
    ).toBe(false);
    // The document retains the real failure until the background consumes it
    // and closes the document; it never falls back to a synthetic idle status.
    expect(settlement.status).toEqual({
      state: 'error',
      jobId,
      error: {
        code: settlement.error?.error?.code,
        message: settlement.error?.error?.message,
      },
    });

    // Closing the error-holding document clears it; a fresh document/run works.
    await closeOffscreen(page);
    await expect
      .poll(
        async () =>
          await page.evaluate(async () => {
            const contexts = await chrome.runtime.getContexts({
              contextTypes: ['OFFSCREEN_DOCUMENT'],
            });
            return contexts.length;
          }),
        { timeout: 10_000 },
      )
      .toBe(0);
    await createOffscreenDocument(page);

    const secondJobId = 'e2e-bad-2';
    const secondResponse = await sendRun(page, secondJobId, COMPACT_CONVERSION, `${origin}/bad.mp4`);
    expect(secondResponse).toEqual({ ok: true });
    const second = await waitForJobSettlement(page, secondJobId, 30_000);
    expect(second.error?.jobId).toBe(secondJobId);
    expect(second.sawResultReady).toBe(false);
    expect(second.status).toEqual({
      state: 'error',
      jobId: secondJobId,
      error: {
        code: second.error?.error?.code,
        message: second.error?.error?.message,
      },
    });
  });
});
