import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { SimpleResponse, StartJobResponse } from '../../lib/messages';
import type { JobRecord, PersistedState } from '../../lib/types';
import { EXTENSION_DIST, launchWithExtension } from './helpers';

const FIXTURE_PATH = path.resolve('tests/fixtures/.cache/sample-360.mp4');
const GIF_FILENAME_PATTERN = /^prygif-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.gif$/;
const NON_TERMINAL_STATES: readonly JobRecord['state'][] = [
  'queued',
  'fetching',
  'converting',
  'optimizing',
  'saving',
];

interface BridgeDownloadItem {
  id: number;
  filename: string;
  state: string;
  error?: string;
}

interface ParsedGif {
  header: string;
  width: number;
  height: number;
  loopCount: number | null;
}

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
    if (url.pathname === '/sample-360.mp4' && existsSync(FIXTURE_PATH)) {
      response.writeHead(200, {
        'content-type': 'video/mp4',
        'content-length': String(statSync(FIXTURE_PATH).size),
      });
      createReadStream(FIXTURE_PATH).pipe(response);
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

async function openBridge(
  context: Awaited<ReturnType<typeof launchWithExtension>>['context'],
  extensionId: string,
): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/bridge.html`);
  await page.waitForFunction(() => {
    const bridge = (window as unknown as { prygifBridge?: { send?: unknown } }).prygifBridge;
    return typeof bridge?.send === 'function';
  });
  return page;
}

async function bridgeSend<T>(page: Page, message: unknown): Promise<T> {
  return (await page.evaluate(async (payload) => {
    const bridge = (window as unknown as { prygifBridge: { send(message: unknown): Promise<unknown> } })
      .prygifBridge;
    return await bridge.send(payload);
  }, message)) as T;
}

async function getState(page: Page): Promise<PersistedState | undefined> {
  return (await page.evaluate(async () => {
    const bridge = (window as unknown as { prygifBridge: { getState(): Promise<unknown> } })
      .prygifBridge;
    return await bridge.getState();
  })) as PersistedState | undefined;
}

async function downloadsSearch(
  page: Page,
  query: Record<string, unknown>,
): Promise<BridgeDownloadItem[]> {
  return (await page.evaluate(async (searchQuery) => {
    const bridge = (
      window as unknown as {
        prygifBridge: { downloadsSearch(query: Record<string, unknown>): Promise<unknown> };
      }
    ).prygifBridge;
    return await bridge.downloadsSearch(searchQuery);
  }, query)) as BridgeDownloadItem[];
}

async function offscreenContextCount(page: Page): Promise<number> {
  return await page.evaluate(async () => {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    return contexts.length;
  });
}

async function startSampleJob(
  page: Page,
  preset = 'compact',
  statusId = '123456789',
): Promise<StartJobResponse> {
  return await bridgeSend<StartJobResponse>(page, {
    type: 'PRYGIF_START_JOB',
    statusId,
    preset,
    media: {
      kind: 'video',
      variants: [{ url: `${origin}/sample-360.mp4`, bitrate: 0, contentType: 'video/mp4' }],
    },
  });
}

async function waitForJobState(
  page: Page,
  jobId: string,
  states: readonly JobRecord['state'][],
  timeoutMs: number,
): Promise<JobRecord> {
  const deadline = Date.now() + timeoutMs;
  let lastState: PersistedState | undefined;
  let lastJob: JobRecord | undefined;
  while (Date.now() < deadline) {
    const state = await getState(page);
    lastState = state;
    const job = state?.jobs?.find((item) => item.id === jobId);
    if (job) {
      lastJob = job;
      if (states.includes(job.state)) return job;
      if (job.state === 'error' && !states.includes('error')) {
        throw new Error(`Job ${jobId} failed unexpectedly: ${JSON.stringify(job.error)}`);
      }
    }
    await delay(150);
  }
  throw new Error(
    `Timed out after ${timeoutMs} ms waiting for job ${jobId} to reach ${JSON.stringify(states)}; ` +
      `lastJob=${JSON.stringify(lastJob)} lastState=${JSON.stringify(lastState)}`,
  );
}

function basename(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const separator = normalized.lastIndexOf('/');
  return separator === -1 ? normalized : normalized.slice(separator + 1);
}

function parseGif(bytes: Buffer): ParsedGif {
  const ascii = (start: number, length: number) =>
    Array.from(bytes.subarray(start, start + length), (byte) => String.fromCharCode(byte)).join('');
  const header = ascii(0, 6);
  const width = bytes.readUInt16LE(6);
  const height = bytes.readUInt16LE(8);
  const signature = Buffer.from('NETSCAPE2.0', 'ascii');
  let loopCount: number | null = null;
  const index = bytes.indexOf(signature);
  if (index !== -1 && index + 15 <= bytes.length) {
    loopCount = bytes.readUInt16LE(index + 13);
  }
  return { header, width, height, loopCount };
}

test('saves a looping GIF, reports busy while active, and records the download', async () => {
  requireFixture();
  requireE2eBuild();
  test.setTimeout(180_000);

  const { context, extensionId } = await launchWithExtension(profileDir());
  try {
    const page = await openBridge(context, extensionId);
    const startedAt = Date.now();

    const customSettings = {
      lossy: 24,
      fpsCaps: { 'match-source': null, balanced: 12, compact: 15 },
    };
    const savedSettings = await bridgeSend<SimpleResponse>(page, {
      type: 'PRYGIF_SET_SETTINGS',
      settings: customSettings,
    });
    expect(savedSettings).toEqual({ ok: true });

    const first = await startSampleJob(page, 'compact');
    expect(first.ok, `start failed: ${JSON.stringify(first)}`).toBe(true);
    if (!first.ok) throw new Error(`start failed: ${JSON.stringify(first)}`);
    const jobId = first.job.id;
    const expectedConversion = { maxShortSide: 480, maxFps: 15, lossy: 24 };
    expect(first.job.conversion).toEqual(expectedConversion);
    expect(first.job.filename).toMatch(GIF_FILENAME_PATTERN);

    const second = await startSampleJob(page, 'compact', '987654321');
    expect(second.ok).toBe(false);
    if (second.ok || second.code !== 'busy') {
      throw new Error(`expected busy, got ${JSON.stringify(second)}`);
    }
    expect(second.code).toBe('busy');
    expect(second.job.id).toBe(jobId);
    expect(NON_TERMINAL_STATES).toContain(second.job.state);

    const done = await waitForJobState(page, jobId, ['done'], 120_000);
    test.info().annotations.push({
      type: 'timing',
      description: `happy-path job took ${Date.now() - startedAt} ms`,
    });

    expect(done.state).toBe('done');
    expect(done.conversion).toEqual(expectedConversion);
    expect(done.result).toBeDefined();
    expect(done.result!.bytes).toBeGreaterThan(0);
    expect(done.result!.outputWidth).toBe(640);
    expect(done.result!.outputHeight).toBe(360);
    expect(typeof done.downloadId).toBe('number');
    expect(Number.isFinite(done.downloadId)).toBe(true);
    expect(done.filename).toMatch(GIF_FILENAME_PATTERN);
    expect(done.finishedAt).toBeGreaterThanOrEqual(done.createdAt);

    const downloads = await downloadsSearch(page, { id: done.downloadId });
    expect(downloads).toHaveLength(1);
    const item = downloads[0]!;
    expect(item.state).toBe('complete');
    expect(typeof item.filename).toBe('string');
    expect(item.filename.length).toBeGreaterThan(0);

    const savedBase = basename(item.filename);
    expect(typeof done.savedName).toBe('string');
    expect(done.savedName!.length).toBeGreaterThan(0);
    // savedName is always the basename of the finished download path. When the
    // browser/Playwright does not rewrite the path, it equals the requested
    // timestamp name; the requested name is always recorded on the job.
    expect(done.savedName).toBe(savedBase);
    if (savedBase === done.filename) {
      expect(done.savedName).toBe(done.filename);
    } else {
      test.info().annotations.push({
        type: 'download-path',
        description: `requested ${done.filename}; on disk ${item.filename}`,
      });
    }

    const bytes = readFileSync(item.filename);
    expect(bytes.length).toBe(done.result!.bytes);
    const gif = parseGif(bytes);
    expect(gif.header).toBe('GIF89a');
    expect(gif.width).toBe(640);
    expect(gif.height).toBe(360);
    expect(gif.loopCount).toBe(0);

    await expect.poll(async () => await offscreenContextCount(page), { timeout: 10_000 }).toBe(0);
  } finally {
    await context.close().catch(() => {});
  }
});

test('cancels an active job without saving and allows a new job to complete', async () => {
  requireFixture();
  requireE2eBuild();
  test.setTimeout(180_000);

  const { context, extensionId } = await launchWithExtension(profileDir());
  try {
    const page = await openBridge(context, extensionId);
    const downloadsBefore = await downloadsSearch(page, {});

    const started = await startSampleJob(page, 'compact');
    expect(started.ok, `start failed: ${JSON.stringify(started)}`).toBe(true);
    if (!started.ok) throw new Error(`start failed: ${JSON.stringify(started)}`);
    const jobId = started.job.id;

    const active = await waitForJobState(page, jobId, ['converting', 'optimizing'], 60_000);
    expect(['converting', 'optimizing']).toContain(active.state);

    const cancelledAt = Date.now();
    const cancel = await bridgeSend<SimpleResponse>(page, { type: 'PRYGIF_CANCEL_JOB', jobId });
    expect(cancel).toEqual({ ok: true });

    const cancelled = await waitForJobState(page, jobId, ['cancelled'], 10_000);
    test.info().annotations.push({
      type: 'timing',
      description: `cancel settled in ${Date.now() - cancelledAt} ms from state ${active.state}`,
    });
    expect(cancelled.state).toBe('cancelled');
    expect(cancelled.finishedAt).toBeGreaterThanOrEqual(cancelled.createdAt);

    // Give any late offscreen result or download a chance to surface.
    await delay(500);
    const afterCancel = await getState(page);
    const settled = afterCancel?.jobs.find((job) => job.id === jobId);
    expect(settled?.state).toBe('cancelled');
    expect(settled?.downloadId).toBeUndefined();
    expect(settled?.result).toBeUndefined();
    expect(settled?.savedName).toBeUndefined();
    expect(settled?.error).toBeUndefined();

    const downloadsAfterCancel = await downloadsSearch(page, {});
    expect(downloadsAfterCancel).toHaveLength(downloadsBefore.length);
    expect(
      downloadsAfterCancel.filter((item) => item.filename.includes(started.job.filename)),
    ).toHaveLength(0);

    await expect.poll(async () => await offscreenContextCount(page), { timeout: 10_000 }).toBe(0);

    const restartedAt = Date.now();
    const restarted = await startSampleJob(page, 'compact');
    expect(restarted.ok, `restart failed: ${JSON.stringify(restarted)}`).toBe(true);
    if (!restarted.ok) throw new Error(`restart failed: ${JSON.stringify(restarted)}`);
    expect(restarted.job.id).not.toBe(jobId);

    const done = await waitForJobState(page, restarted.job.id, ['done'], 120_000);
    test.info().annotations.push({
      type: 'timing',
      description: `second job after cancel took ${Date.now() - restartedAt} ms`,
    });
    expect(done.state).toBe('done');
    expect(done.result?.bytes).toBeGreaterThan(0);
    expect(done.result?.outputWidth).toBe(640);
    expect(done.result?.outputHeight).toBe(360);
    expect(typeof done.downloadId).toBe('number');

    // The new grab replaces the cancelled job's notification once it finishes.
    const finalState = await getState(page);
    expect(finalState?.jobs.map((job) => job.id)).toEqual([restarted.job.id]);

    const downloads = await downloadsSearch(page, { id: done.downloadId });
    expect(downloads).toHaveLength(1);
    expect(downloads[0]!.state).toBe('complete');
    expect(existsSync(downloads[0]!.filename)).toBe(true);
  } finally {
    await context.close().catch(() => {});
  }
});

test('reports a specific download error and releases the offscreen document for an unreachable source', async () => {
  requireE2eBuild();
  test.setTimeout(90_000);

  const { context, extensionId } = await launchWithExtension(profileDir());
  try {
    const page = await openBridge(context, extensionId);
    const expectedError = {
      code: 'fetch-failed',
      message: 'Could not download the video. Check your connection and try again.',
    };
    const started = await bridgeSend<StartJobResponse>(page, {
      type: 'PRYGIF_START_JOB',
      statusId: '555555555',
      preset: 'compact',
      media: {
        kind: 'video',
        variants: [{ url: `${origin}/missing.mp4`, bitrate: 0, contentType: 'video/mp4' }],
      },
    });
    expect(started.ok, `start failed: ${JSON.stringify(started)}`).toBe(true);
    if (!started.ok) throw new Error(`start failed: ${JSON.stringify(started)}`);

    const failed = await waitForJobState(page, started.job.id, ['error'], 30_000);
    expect(failed.state).toBe('error');
    expect(failed.error).toEqual(expectedError);
    expect(failed.downloadId).toBeUndefined();
    expect(failed.result).toBeUndefined();
    expect(await downloadsSearch(page, {})).toEqual([]);
    await expect.poll(async () => await offscreenContextCount(page), { timeout: 10_000 }).toBe(0);

    // Reconcile after the failure keeps the specific error instead of rewriting
    // it as interrupted.
    const reconcile = await bridgeSend<SimpleResponse>(page, { type: 'PRYGIF_RECONCILE' });
    expect(reconcile).toEqual({ ok: true });
    const after = await getState(page);
    expect(after?.jobs.find((job) => job.id === started.job.id)).toMatchObject({
      id: started.job.id,
      state: 'error',
      error: expectedError,
    });
  } finally {
    await context.close().catch(() => {});
  }
});

test('dismisses a completed job and reconciles cleanly afterwards', async () => {
  requireFixture();
  requireE2eBuild();
  test.setTimeout(180_000);

  const { context, extensionId } = await launchWithExtension(profileDir());
  try {
    const page = await openBridge(context, extensionId);
    const startedAt = Date.now();
    const started = await startSampleJob(page, 'compact');
    expect(started.ok, `start failed: ${JSON.stringify(started)}`).toBe(true);
    if (!started.ok) throw new Error(`start failed: ${JSON.stringify(started)}`);
    const done = await waitForJobState(page, started.job.id, ['done'], 120_000);
    test.info().annotations.push({
      type: 'timing',
      description: `dismiss-path job took ${Date.now() - startedAt} ms`,
    });
    expect(done.state).toBe('done');
    expect(typeof done.downloadId).toBe('number');

    const dismiss = await bridgeSend<SimpleResponse>(page, {
      type: 'PRYGIF_DISMISS_JOB',
      jobId: done.id,
    });
    expect(dismiss).toEqual({ ok: true });

    const afterDismiss = await getState(page);
    expect(afterDismiss?.version).toBe(1);
    expect(afterDismiss?.jobs).toEqual([]);

    // Dismissing removes the record but never deletes the downloaded file.
    const downloads = await downloadsSearch(page, { id: done.downloadId });
    expect(downloads).toHaveLength(1);
    expect(downloads[0]!.state).toBe('complete');
    expect(existsSync(downloads[0]!.filename)).toBe(true);

    const reconcile = await bridgeSend<SimpleResponse>(page, { type: 'PRYGIF_RECONCILE' });
    expect(reconcile).toEqual({ ok: true });

    const afterReconcile = await getState(page);
    expect(afterReconcile?.version).toBe(1);
    expect(afterReconcile?.jobs).toEqual([]);
    expect(['match-source', 'balanced', 'compact']).toContain(afterReconcile?.lastPreset);

    const again = await bridgeSend<SimpleResponse>(page, {
      type: 'PRYGIF_DISMISS_JOB',
      jobId: done.id,
    });
    expect(again.ok).toBe(false);
  } finally {
    await context.close().catch(() => {});
  }
});
