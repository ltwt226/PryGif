import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PopupView } from '../../components/popup/PopupView';
import type { ExtractionViewState, PopupActions, PopupPage, PopupViewModel } from '../../lib/popup/view';
import { DEFAULT_SETTINGS } from '../../lib/settings';
import type { ConversionSettings, JobRecord, JobState, MediaItem, PresetId } from '../../lib/types';

afterEach(cleanup);

const STATUS_ID = '2137645386617749792';
const FILENAME = 'prygif-2026-12-31_14-05-32.gif';
const VIDEO_THUMB = 'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/thumb.jpg';
const GIF_THUMB = 'https://pbs.twimg.com/tweet_video_thumb/2/pu/img/thumb.jpg';

const PAGE: PopupPage = { supported: true, handle: 'liyohehe', statusId: STATUS_ID };

const VIDEO: MediaItem = {
  id: 'media-video',
  kind: 'video',
  durationMs: 4500,
  width: 704,
  height: 1248,
  thumbnailUrl: VIDEO_THUMB,
  variants: [
    {
      url: 'https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/704x1248/high.mp4',
      bitrate: 2176000,
      width: 704,
      height: 1248,
      contentType: 'video/mp4',
    },
  ],
};

const GIF: MediaItem = {
  id: 'media-gif',
  kind: 'animated_gif',
  durationMs: 3500,
  width: 480,
  height: 382,
  thumbnailUrl: GIF_THUMB,
  variants: [
    {
      url: 'https://video.twimg.com/tweet_video/abc.mp4',
      bitrate: 0,
      width: 480,
      height: 382,
      contentType: 'video/mp4',
    },
  ],
};

function media(overrides: Partial<MediaItem> = {}): MediaItem {
  return { ...VIDEO, ...overrides };
}

function readyFound(items: MediaItem[] = [VIDEO]): ExtractionViewState {
  return { phase: 'ready', response: { ok: true, statusId: STATUS_ID, status: 'found', media: items } };
}

function readyStatus(status: 'no-media' | 'not-found' | 'hook-missing'): ExtractionViewState {
  return { phase: 'ready', response: { ok: true, statusId: STATUS_ID, status, media: [] } };
}

function makeView(overrides: Partial<PopupViewModel> = {}): PopupViewModel {
  return {
    page: PAGE,
    extraction: readyFound(),
    selectedMediaIndex: 0,
    preset: 'match-source',
    settings: DEFAULT_SETTINGS,
    settingsOpen: false,
    settingsError: null,
    job: null,
    actionError: null,
    starting: false,
    version: '1.2.3',
    ...overrides,
  };
}

function makeJob(state: JobState, overrides: Partial<JobRecord> = {}): JobRecord {
  return {
    id: 'job-1',
    schemaVersion: 1,
    statusId: STATUS_ID,
    preset: 'match-source',
    media: VIDEO,
    state,
    createdAt: 1000,
    updatedAt: 2000,
    filename: FILENAME,
    ...overrides,
  };
}

function makeActions() {
  return {
    onSelectMedia: vi.fn<(index: number) => void>(),
    onSelectPreset: vi.fn<(preset: PresetId) => void>(),
    onOpenSettings: vi.fn<() => void>(),
    onCloseSettings: vi.fn<() => void>(),
    onChangeSettings: vi.fn<(settings: ConversionSettings) => void>(),
    onGrab: vi.fn<() => void>(),
    onCancel: vi.fn<(jobId: string) => void>(),
    onDismiss: vi.fn<(jobId: string) => void>(),
    onShowInFolder: vi.fn<(jobId: string) => void>(),
  } satisfies PopupActions;
}

type Actions = ReturnType<typeof makeActions>;

function renderView(overrides: Partial<PopupViewModel> = {}, actions: Actions = makeActions()) {
  const view = makeView(overrides);
  return { view, actions, ...render(<PopupView view={view} actions={actions} />) };
}

describe('PopupView header', () => {
  it('shows the logo followed by "ryGif" and the version', () => {
    renderView({ version: '1.2.3' });

    const heading = screen.getByRole('heading', { name: 'PryGif' });
    expect(heading).toBeInTheDocument();
    // Visible text is only "ryGif"; the logo's P completes the wordmark.
    expect(heading).toHaveTextContent(/^ryGif$/);
    expect(screen.getByText('ryGif')).toBeInTheDocument();

    const logo = document.querySelector('.prygif-title-row img.prygif-logo');
    expect(logo).not.toBeNull();
    expect(logo).toHaveAttribute('src', '/icon/48.png');
    expect(logo).toHaveAttribute('alt', '');
    expect(logo).toHaveAttribute('aria-hidden', 'true');
    expect(heading.previousElementSibling).toBe(logo);

    expect(screen.getByText('v1.2.3')).toBeInTheDocument();
  });

  it('shows the appearance control and Settings gear in the header', () => {
    renderView();

    expect(screen.getByRole('radiogroup', { name: 'Appearance' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Settings' })).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('PopupView settings screen', () => {
  it('keeps Settings reachable on unsupported pages and opens via onOpenSettings', () => {
    const actions = makeActions();
    renderView({ page: { supported: false }, extraction: { phase: 'loading' } }, actions);
    const gear = screen.getByRole('button', { name: 'Settings' });

    expect(screen.getByText('Open a focused X post first.')).toBeInTheDocument();
    fireEvent.click(gear);

    expect(actions.onOpenSettings).toHaveBeenCalledTimes(1);
    expect(actions.onCloseSettings).not.toHaveBeenCalled();
  });

  it('replaces the post summary, grab controls, and job card while open and closes from gear or Back', () => {
    const actions = makeActions();
    renderView({ settingsOpen: true, job: makeJob('optimizing') }, actions);

    expect(screen.getByRole('heading', { level: 2, name: 'Settings' })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Theme' })).toBeInTheDocument();
    expect(screen.queryByText('@liyohehe')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grab/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Quality' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Current job' })).not.toBeInTheDocument();

    const gear = screen.getByRole('button', { name: 'Settings' });
    expect(gear).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(gear);
    expect(actions.onCloseSettings).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(actions.onCloseSettings).toHaveBeenCalledTimes(2);
  });

  it('shows only the settings error inside Settings', () => {
    renderView({
      settingsOpen: true,
      settingsError: 'Could not save settings. Please try again.',
      actionError: 'Could not start the conversion.',
    });

    expect(screen.getByRole('alert')).toHaveTextContent('Could not save settings. Please try again.');
    expect(screen.queryByText('Could not start the conversion.')).not.toBeInTheDocument();
  });

  it('uses the configured fps caps in the Quality hints', () => {
    renderView({
      settings: { lossy: 22, fpsCaps: { 'match-source': 24, balanced: null, compact: 8 } },
    });
    const group = screen.getByRole('radiogroup', { name: 'Quality' });

    expect(within(group).getByText('≤1080p · ≤24 fps')).toBeInTheDocument();
    expect(within(group).getByText('source fps · ≤720p short side')).toBeInTheDocument();
    expect(within(group).getByText('≤480p · ≤8 fps')).toBeInTheDocument();
  });
});

describe('PopupView page and extraction states', () => {
  it('shows the scope notice without Grab on unsupported pages', () => {
    renderView({ page: { supported: false }, extraction: { phase: 'loading' } });

    expect(screen.getByText('Open a focused X post first.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grab/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Quality' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Media' })).not.toBeInTheDocument();
  });

  it('never offers media controls on unsupported pages even if extraction found media', () => {
    renderView({ page: { supported: false } });

    expect(screen.getByText('Open a focused X post first.')).toBeInTheDocument();
    expect(screen.queryByText('Video · 4.5 s · 704×1248')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grab/ })).not.toBeInTheDocument();
  });

  it('keeps the job card visible on unsupported pages', () => {
    const actions = makeActions();
    const job = makeJob('done', { downloadId: 7, result: { bytes: 31_129_902 } });
    renderView({ page: { supported: false }, extraction: { phase: 'loading' }, job }, actions);

    expect(screen.getByText('Open a focused X post first.')).toBeInTheDocument();
    expect(screen.getByText('Saved to Downloads')).toBeInTheDocument();
    expect(screen.getByText(FILENAME)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(actions.onDismiss).toHaveBeenCalledWith(job.id);
    expect(screen.queryByRole('button', { name: /Grab/ })).not.toBeInTheDocument();
  });

  it('shows the loading message while reading the post and no Grab button', () => {
    renderView({ extraction: { phase: 'loading' } });

    expect(screen.getByText('Reading the post…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grab/ })).not.toBeInTheDocument();
  });

  it('shows the confirmed no-media message without Grab', () => {
    renderView({ extraction: readyStatus('no-media') });

    expect(screen.getByText('No video or GIF found in this post.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grab/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Quality' })).not.toBeInTheDocument();
  });

  it('treats a found result with zero usable items as no media', () => {
    renderView({ extraction: readyFound([]) });

    expect(screen.getByText('No video or GIF found in this post.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grab/ })).not.toBeInTheDocument();
  });

  it('shows the not-found-yet message without Grab', () => {
    renderView({ extraction: readyStatus('not-found') });

    expect(
      screen.getByText("PryGif couldn't read this post yet. Wait for the post to finish loading, then open PryGif again."),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grab/ })).not.toBeInTheDocument();
  });

  it('shows reload guidance when the page hook is missing', () => {
    renderView({ extraction: readyStatus('hook-missing') });

    expect(
      screen.getByText("PryGif couldn't read this page. Reload the post once, then click the PryGif icon again."),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grab/ })).not.toBeInTheDocument();
  });

  it('shows the returned error when extraction responds ok:false', () => {
    renderView({
      extraction: { phase: 'ready', response: { ok: false, error: 'Could not reach the PryGif relay on this page.' } },
    });

    expect(screen.getByText('Could not reach the PryGif relay on this page.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grab/ })).not.toBeInTheDocument();
  });

  it('shows the extraction error message without Grab', () => {
    renderView({
      extraction: { phase: 'error', message: 'PryGif could not read this page. Reload the post once and try again.' },
    });

    expect(screen.getByText('PryGif could not read this page. Reload the post once and try again.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grab/ })).not.toBeInTheDocument();
  });

  it('shows the post handle and status id on a supported page', () => {
    renderView();

    expect(screen.getByText('@liyohehe')).toBeInTheDocument();
    expect(screen.getByText(`status ${STATUS_ID}`)).toBeInTheDocument();
  });
});

describe('PopupView single media, presets, and grab', () => {
  it('shows a single summary and the best variant without a media radiogroup or thumbnail', () => {
    const { container } = renderView();

    expect(screen.queryByRole('radiogroup', { name: 'Media' })).not.toBeInTheDocument();
    expect(screen.getByText('Found 1 video/GIF item')).toBeInTheDocument();
    expect(screen.getByText('Video · 4.5 s · 704×1248')).toBeInTheDocument();
    expect(screen.getByText('MP4 · 704×1248 · highest quality selected')).toBeInTheDocument();
    expect(container.querySelector('main img')).toBeNull();
  });

  it('labels GIF media correctly and omits unknown duration and dimensions', () => {
    const gifOnly = media({
      id: 'gif-only',
      kind: 'animated_gif',
      durationMs: undefined,
      width: undefined,
      height: undefined,
      thumbnailUrl: undefined,
      variants: [{ url: 'https://video.twimg.com/tweet_video/abc.mp4', bitrate: 0, contentType: 'video/mp4' }],
    });
    renderView({ extraction: readyFound([gifOnly]) });

    expect(screen.getByText('GIF')).toBeInTheDocument();
    expect(screen.getByText('MP4 · highest quality selected')).toBeInTheDocument();
    expect(screen.queryByText(/ s$/)).not.toBeInTheDocument();
  });

  it('renders three quality presets in order with hints and checks view.preset', () => {
    renderView({ preset: 'match-source' });
    const group = screen.getByRole('radiogroup', { name: 'Quality' });
    const radios = within(group).getAllByRole('radio');

    expect(radios).toHaveLength(3);
    const names = ['Match source', 'Balanced', 'Compact'];
    const ordered = names.map(name => within(group).getByRole('radio', { name }));
    expect(ordered.map(radio => radios.indexOf(radio))).toEqual([0, 1, 2]);
    expect(ordered[0]).toBeChecked();
    expect(ordered[1]).not.toBeChecked();
    expect(ordered[2]).not.toBeChecked();
    expect(within(group).getByText('source fps · ≤1080p short side')).toBeInTheDocument();
    expect(within(group).getByText('≤720p · ≤15 fps')).toBeInTheDocument();
    expect(within(group).getByText('≤480p · ≤12 fps')).toBeInTheDocument();
  });

  it.each([
    ['match-source', 'Match source'],
    ['balanced', 'Balanced'],
    ['compact', 'Compact'],
  ] as const)('checks only the %s preset when selected', (preset, label) => {
    renderView({ preset });
    const group = screen.getByRole('radiogroup', { name: 'Quality' });
    const radios = within(group).getAllByRole('radio');

    expect(radios.filter(radio => (radio as HTMLInputElement).checked)).toHaveLength(1);
    expect(within(group).getByRole('radio', { name: label })).toBeChecked();
  });

  it('calls onSelectPreset when another preset is chosen', () => {
    const { actions } = renderView({ preset: 'match-source' });

    fireEvent.click(screen.getByRole('radio', { name: 'Balanced' }));
    expect(actions.onSelectPreset).toHaveBeenCalledTimes(1);
    expect(actions.onSelectPreset).toHaveBeenCalledWith('balanced');

    fireEvent.click(screen.getByRole('radio', { name: 'Compact' }));
    expect(actions.onSelectPreset).toHaveBeenLastCalledWith('compact');
  });

  it('calls onGrab from the Grab as GIF button', () => {
    const { actions } = renderView();
    const grab = screen.getByRole('button', { name: 'Grab as GIF' });

    expect(grab).toBeEnabled();
    fireEvent.click(grab);
    expect(actions.onGrab).toHaveBeenCalledTimes(1);
  });

  it('disables Grab while starting without showing the previous-job note', () => {
    renderView({ starting: true });

    expect(screen.getByRole('button', { name: 'Grab as GIF' })).toBeDisabled();
    expect(screen.queryByText('PryGif is still working on the previous GIF.')).not.toBeInTheDocument();
  });

  it('keeps the preset selector usable while a job is active', () => {
    const { actions } = renderView({ job: makeJob('optimizing') });

    fireEvent.click(screen.getByRole('radio', { name: 'Compact' }));
    expect(actions.onSelectPreset).toHaveBeenCalledWith('compact');
  });
});

describe('PopupView media picker', () => {
  it('lists one labeled radio per media item and reports the selected index', () => {
    const actions = makeActions();
    const { rerender } = renderView({ extraction: readyFound([VIDEO, GIF]) }, actions);
    const group = screen.getByRole('radiogroup', { name: 'Media' });
    const radios = within(group).getAllByRole('radio');
    const videoRadio = within(group).getByRole('radio', { name: 'Video · 4.5 s · 704×1248' });
    const gifRadio = within(group).getByRole('radio', { name: 'GIF · 3.5 s · 480×382' });

    expect(radios).toHaveLength(2);
    expect(screen.getByText('Found 2 video/GIF items')).toBeInTheDocument();
    expect(videoRadio).toBeChecked();
    expect(gifRadio).not.toBeChecked();
    expect(screen.queryByText(/highest quality selected/)).not.toBeInTheDocument();

    fireEvent.click(gifRadio);
    expect(actions.onSelectMedia).toHaveBeenCalledTimes(1);
    expect(actions.onSelectMedia).toHaveBeenCalledWith(1);

    // Re-render as the controlled parent would, then switch back to the first item.
    rerender(<PopupView view={makeView({ extraction: readyFound([VIDEO, GIF]), selectedMediaIndex: 1 })} actions={actions} />);
    expect(within(group).getByRole('radio', { name: 'GIF · 3.5 s · 480×382' })).toBeChecked();
    fireEvent.click(within(group).getByRole('radio', { name: 'Video · 4.5 s · 704×1248' }));
    expect(actions.onSelectMedia).toHaveBeenCalledTimes(2);
    expect(actions.onSelectMedia).toHaveBeenLastCalledWith(0);
  });

  it('checks the radio matching selectedMediaIndex', () => {
    renderView({ extraction: readyFound([VIDEO, GIF]), selectedMediaIndex: 1 });
    const group = screen.getByRole('radiogroup', { name: 'Media' });

    expect(within(group).getByRole('radio', { name: 'Video · 4.5 s · 704×1248' })).not.toBeChecked();
    expect(within(group).getByRole('radio', { name: 'GIF · 3.5 s · 480×382' })).toBeChecked();
  });

  it('renders allowed thumbnails only for multiple items and falls back on image error', () => {
    const { actions } = renderView({ extraction: readyFound([VIDEO, GIF]) });
    const group = screen.getByRole('radiogroup', { name: 'Media' });
    const images = Array.from(group.querySelectorAll('img'));

    expect(images).toHaveLength(2);
    for (const image of images) {
      expect(image).toHaveAttribute('alt', '');
      expect(image).toHaveAttribute('referrerpolicy', 'no-referrer');
    }
    expect(images[0]).toHaveAttribute('src', VIDEO_THUMB);
    expect(images[1]).toHaveAttribute('src', GIF_THUMB);

    const firstOption = images[0]!.closest('label');
    expect(firstOption).not.toBeNull();
    expect(firstOption!.querySelector('.prygif-thumb-placeholder')).toBeNull();

    fireEvent.error(images[0]!);
    expect(firstOption!.querySelector('img')).toBeNull();
    expect(firstOption!.querySelector('.prygif-thumb-placeholder')).not.toBeNull();
    expect(group.querySelectorAll('img')).toHaveLength(1);

    fireEvent.click(within(group).getByRole('radio', { name: 'GIF · 3.5 s · 480×382' }));
    expect(actions.onSelectMedia).toHaveBeenCalledWith(1);
  });

  it('never renders disallowed or missing thumbnail URLs', () => {
    const unsafeHost = media({ id: 'unsafe-host', durationMs: 1000, thumbnailUrl: 'https://evil.example/thumb.jpg' });
    const lookalikeHost = media({ id: 'lookalike', durationMs: 1500, thumbnailUrl: 'https://pbs.twimg.com.evil.example/thumb.jpg' });
    const insecure = media({ id: 'insecure', durationMs: 2000, thumbnailUrl: 'http://pbs.twimg.com/thumb.jpg' });
    const scriptUrl = media({ id: 'script', durationMs: 2500, thumbnailUrl: 'javascript:alert(1)' });
    const missing = media({ id: 'missing', durationMs: 3000, thumbnailUrl: undefined });

    const { container, actions } = renderView({
      extraction: readyFound([unsafeHost, lookalikeHost, insecure, scriptUrl, missing, VIDEO]),
    });
    const group = screen.getByRole('radiogroup', { name: 'Media' });
    const images = group.querySelectorAll('img');

    expect(images).toHaveLength(1);
    expect(images[0]).toHaveAttribute('src', VIDEO_THUMB);
    expect(group.querySelectorAll('.prygif-thumb-placeholder')).toHaveLength(5);
    expect(container.innerHTML).not.toContain('evil.example');
    expect(container.innerHTML).not.toContain('javascript:');
    expect(container.innerHTML).not.toContain('http://pbs.twimg.com');

    fireEvent.click(within(group).getByRole('radio', { name: 'Video · 4.5 s · 704×1248' }));
    expect(actions.onSelectMedia).toHaveBeenCalledWith(5);
  });

  it('does not name a radio with its thumbnail', () => {
    renderView({ extraction: readyFound([VIDEO, GIF]) });
    const group = screen.getByRole('radiogroup', { name: 'Media' });

    expect(within(group).getAllByRole('radio').map(radio => radio.closest('label')?.textContent?.trim())).toEqual([
      'Video · 4.5 s · 704×1248',
      'GIF · 3.5 s · 480×382',
    ]);
  });
});

describe('PopupView long-clip warning', () => {
  it('warns above 60 seconds and switches the primary action to Grab anyway', () => {
    const { actions } = renderView({ extraction: readyFound([media({ durationMs: 60_001 })]) });

    const warning = screen.getByRole('note');
    expect(warning).toHaveTextContent('60.0 s');
    expect(warning).toHaveTextContent(/very large/);
    expect(warning).toHaveTextContent(/slow or fail/);

    const grab = screen.getByRole('button', { name: 'Grab anyway' });
    expect(grab).toBeEnabled();
    expect(grab).toHaveAccessibleDescription(/60\.0 s.*very large/);
    expect(screen.queryByRole('button', { name: 'Grab as GIF' })).not.toBeInTheDocument();

    fireEvent.click(grab);
    expect(actions.onGrab).toHaveBeenCalledTimes(1);
  });

  it('does not warn at exactly 60 seconds', () => {
    renderView({ extraction: readyFound([media({ durationMs: 60_000 })]) });

    expect(screen.getByRole('button', { name: 'Grab as GIF' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Grab anyway' })).not.toBeInTheDocument();
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(screen.queryByText(/very large/)).not.toBeInTheDocument();
  });

  it('does not warn when the duration is unknown', () => {
    renderView({ extraction: readyFound([media({ durationMs: undefined })]) });

    expect(screen.getByText('Video · 704×1248')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Grab as GIF' })).toBeEnabled();
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('bases the warning on the selected item in a multi-item post', () => {
    const short = media({ id: 'short', durationMs: 4500 });
    const long = media({ id: 'long', durationMs: 125_000 });
    const actions = makeActions();
    const { rerender } = render(
      <PopupView view={makeView({ extraction: readyFound([short, long]), selectedMediaIndex: 0 })} actions={actions} />,
    );

    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Grab as GIF' })).toBeEnabled();

    rerender(
      <PopupView view={makeView({ extraction: readyFound([short, long]), selectedMediaIndex: 1 })} actions={actions} />,
    );

    expect(screen.getByRole('note')).toHaveTextContent('125.0 s');
    expect(screen.getByRole('button', { name: 'Grab anyway' })).toBeEnabled();
  });
});

describe('PopupView job card', () => {
  it('shows progress, the background note, and Cancel for an optimizing job', () => {
    const actions = makeActions();
    const job = makeJob('optimizing');
    renderView({ job }, actions);
    const card = screen.getByRole('region', { name: 'Current job' });

    expect(screen.getByRole('status', { name: 'Job status' })).toHaveAttribute('aria-live', 'polite');
    expect(within(card).getByText('Optimizing…')).toBeInTheDocument();
    expect(within(card).queryByText('Converting…')).not.toBeInTheDocument();
    expect(
      within(card).getByText('You can close this popup. The job keeps running in the background.'),
    ).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Dismiss' })).not.toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Show in folder' })).not.toBeInTheDocument();

    const grab = screen.getByRole('button', { name: 'Grab as GIF' });
    expect(grab).toBeDisabled();
    expect(grab).toHaveAccessibleDescription('PryGif is still working on the previous GIF.');
    expect(screen.getByText('PryGif is still working on the previous GIF.')).toBeInTheDocument();

    fireEvent.click(within(card).getByRole('button', { name: 'Cancel' }));
    expect(actions.onCancel).toHaveBeenCalledTimes(1);
    expect(actions.onCancel).toHaveBeenCalledWith(job.id);
  });

  it.each(['queued', 'fetching', 'converting'] as const)('shows Converting… and Cancel for a %s job', state => {
    const { actions } = renderView({ job: makeJob(state) });

    expect(screen.getByText('Converting…')).toBeInTheDocument();
    expect(screen.queryByText('Optimizing…')).not.toBeInTheDocument();
    expect(
      screen.getByText('You can close this popup. The job keeps running in the background.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Grab as GIF' })).toBeDisabled();
    expect(screen.getByText('PryGif is still working on the previous GIF.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(actions.onCancel).toHaveBeenCalledWith('job-1');
  });

  it('does not offer Cancel while the job is saving', () => {
    renderView({ job: makeJob('saving') });

    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(
      screen.getByText('You can close this popup. The job keeps running in the background.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Optimizing…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Grab as GIF' })).toBeDisabled();
    expect(screen.getByText('PryGif is still working on the previous GIF.')).toBeInTheDocument();
  });

  it('shows the done card with filename, size, Show in folder, and Dismiss', () => {
    const actions = makeActions();
    const job = makeJob('done', { downloadId: 42, result: { bytes: 31_129_902 } });
    renderView({ job }, actions);
    const card = screen.getByRole('region', { name: 'Current job' });

    expect(screen.getByRole('status', { name: 'Job status' })).toHaveAttribute('aria-live', 'polite');
    expect(within(card).getByText('Saved to Downloads')).toBeInTheDocument();
    expect(within(card).getByText(FILENAME)).toBeInTheDocument();
    expect(within(card).getByText('29.69 MB')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();

    fireEvent.click(within(card).getByRole('button', { name: 'Show in folder' }));
    expect(actions.onShowInFolder).toHaveBeenCalledTimes(1);
    expect(actions.onShowInFolder).toHaveBeenCalledWith(job.id);

    fireEvent.click(within(card).getByRole('button', { name: 'Dismiss' }));
    expect(actions.onDismiss).toHaveBeenCalledTimes(1);
    expect(actions.onDismiss).toHaveBeenCalledWith(job.id);

    expect(screen.queryByText('PryGif is still working on the previous GIF.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Grab as GIF' })).toBeEnabled();
  });

  it('prefers the basename of savedName over filename', () => {
    const job = makeJob('done', {
      savedName: 'C:\\Users\\me\\Downloads\\prygif-2026-12-31_14-05-32 (1).gif',
      downloadId: 1,
      result: { bytes: 512 },
    });
    renderView({ job });

    expect(screen.getByText('prygif-2026-12-31_14-05-32 (1).gif')).toBeInTheDocument();
    expect(screen.queryByText(FILENAME)).not.toBeInTheDocument();
    expect(screen.getByText('512 B')).toBeInTheDocument();
  });

  it('handles forward-slash savedName paths and falls back to filename when empty', () => {
    const { unmount } = renderView({
      job: makeJob('done', { savedName: 'downloads/sub/prygif-renamed.gif', downloadId: 1, result: { bytes: 574_667 } }),
    });
    expect(screen.getByText('prygif-renamed.gif')).toBeInTheDocument();
    expect(screen.getByText('561.2 KB')).toBeInTheDocument();

    unmount();
    renderView({ job: makeJob('done', { savedName: '   ', downloadId: 1, result: { bytes: 0 } }) });
    expect(screen.getByText(FILENAME)).toBeInTheDocument();
    expect(screen.getByText('0 B')).toBeInTheDocument();
  });

  it('omits Show in folder without a download id and shows a dash without a size', () => {
    renderView({ job: makeJob('done', { savedName: 'prygif-saved.gif' }) });

    expect(screen.getByText('prygif-saved.gif')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show in folder' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dismiss' })).toBeInTheDocument();
  });

  it('shows the error card with its message and keeps Grab available', () => {
    const actions = makeActions();
    const job = makeJob('error', {
      error: { code: 'conversion-failed', message: 'FFmpeg ran out of memory. Try the Compact preset.' },
    });
    renderView({ job }, actions);
    const card = screen.getByRole('region', { name: 'Current job' });

    expect(within(card).getByText("Couldn't create this GIF")).toBeInTheDocument();
    expect(within(card).getByText('FFmpeg ran out of memory. Try the Compact preset.')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Show in folder' })).not.toBeInTheDocument();

    fireEvent.click(within(card).getByRole('button', { name: 'Dismiss' }));
    expect(actions.onDismiss).toHaveBeenCalledWith(job.id);

    expect(screen.queryByText('PryGif is still working on the previous GIF.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Grab as GIF' })).toBeEnabled();
  });

  it('renders an error card without an error payload', () => {
    renderView({ job: makeJob('error') });

    expect(screen.getByText("Couldn't create this GIF")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dismiss' })).toBeInTheDocument();
  });

  it('shows Stopped for a cancelled job with no Show in folder and keeps Grab available', () => {
    const actions = makeActions();
    const job = makeJob('cancelled', { downloadId: 9 });
    renderView({ job }, actions);
    const card = screen.getByRole('region', { name: 'Current job' });

    expect(within(card).getByText('Stopped')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Show in folder' })).not.toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(within(card).queryByText(FILENAME)).not.toBeInTheDocument();

    fireEvent.click(within(card).getByRole('button', { name: 'Dismiss' }));
    expect(actions.onDismiss).toHaveBeenCalledWith(job.id);

    expect(screen.queryByText('PryGif is still working on the previous GIF.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Grab as GIF' })).toBeEnabled();
  });

  it('shows the busy note only when a Grab action is available', () => {
    renderView({ extraction: readyStatus('no-media'), job: makeJob('optimizing') });

    expect(screen.getByText('Optimizing…')).toBeInTheDocument();
    expect(screen.queryByText('PryGif is still working on the previous GIF.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grab/ })).not.toBeInTheDocument();
  });

  it('keeps a long-clip Grab anyway button disabled while busy', () => {
    renderView({
      extraction: readyFound([media({ durationMs: 60_001 })]),
      job: makeJob('converting'),
    });

    expect(screen.getByRole('button', { name: 'Grab anyway' })).toBeDisabled();
    expect(screen.getByRole('note')).toHaveTextContent('60.0 s');
    expect(screen.getByText('PryGif is still working on the previous GIF.')).toBeInTheDocument();
  });
});

describe('PopupView action errors', () => {
  it('renders actionError as an alert', () => {
    renderView({ actionError: 'Could not start the conversion.' });

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Could not start the conversion.');
  });

  it('renders no alert when actionError is unset or empty', () => {
    const { unmount } = renderView({ actionError: null });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    unmount();
    renderView({ actionError: '' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows actionError alongside a terminal job card', () => {
    renderView({
      actionError: 'The job could not be found.',
      job: makeJob('error', { error: { code: 'unknown', message: 'Conversion failed.' } }),
    });

    expect(screen.getByRole('alert')).toHaveTextContent('The job could not be found.');
    expect(screen.getByText("Couldn't create this GIF")).toBeInTheDocument();
  });
});

describe('PopupView loading, focus, and live status', () => {
  it('renders the header and loading message while the active page is still loading', () => {
    renderView({ page: null, extraction: { phase: 'loading' } });

    expect(screen.getByRole('heading', { name: 'PryGif' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.getByText('Reading the post…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grab/ })).not.toBeInTheDocument();
  });

  it('shows Post instead of @i/web for generic status URLs', () => {
    renderView({ page: { supported: true, handle: 'i/web', statusId: STATUS_ID } });

    expect(screen.getByText('Post')).toBeInTheDocument();
    expect(screen.queryByText('@i/web')).not.toBeInTheDocument();
    expect(screen.getByText(`status ${STATUS_ID}`)).toBeInTheDocument();
  });

  it('returns focus to the Settings gear after Back closes Settings', () => {
    const actions = makeActions();
    const { rerender } = render(
      <PopupView view={makeView({ settingsOpen: false })} actions={actions} />,
    );

    rerender(<PopupView view={makeView({ settingsOpen: true })} actions={actions} />);
    const back = screen.getByRole('button', { name: 'Back' });
    back.focus();
    expect(back).toHaveFocus();
    fireEvent.click(back);
    expect(actions.onCloseSettings).toHaveBeenCalledTimes(1);

    rerender(<PopupView view={makeView({ settingsOpen: false })} actions={actions} />);
    expect(screen.getByRole('button', { name: 'Settings' })).toHaveFocus();
  });

  it('keeps a persistent polite status region and announces job changes', () => {
    const actions = makeActions();
    const { rerender } = render(<PopupView view={makeView({ job: null })} actions={actions} />);
    const status = screen.getByRole('status', { name: 'Job status' });

    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toBeEmptyDOMElement();

    rerender(
      <PopupView view={makeView({ job: makeJob('fetching') })} actions={actions} />,
    );
    expect(screen.getByRole('status', { name: 'Job status' })).toBe(status);
    expect(status).toHaveTextContent('Converting…');

    rerender(
      <PopupView
        view={makeView({
          job: makeJob('done', {
            downloadId: 7,
            savedName: 'C:\\Users\\me\\Downloads\\prygif-x.gif',
          }),
        })}
        actions={actions}
      />,
    );
    expect(status).toHaveTextContent('Saved to Downloads');
    expect(status).toHaveTextContent('prygif-x.gif');

    rerender(
      <PopupView
        view={makeView({
          job: makeJob('error', {
            error: { code: 'conversion-failed', message: 'Try a smaller preset or try again.' },
          }),
        })}
        actions={actions}
      />,
    );
    expect(status).toHaveTextContent("Couldn't create this GIF");
    expect(status).toHaveTextContent('Try a smaller preset or try again.');
  });

  it('does not move focus to the job card when Cancel was never focused', () => {
    const actions = makeActions();
    const { rerender } = render(
      <PopupView
        view={makeView({ extraction: readyStatus('no-media'), job: makeJob('optimizing') })}
        actions={actions}
      />,
    );
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();

    rerender(
      <PopupView
        view={makeView({ extraction: readyStatus('no-media'), job: makeJob('saving') })}
        actions={actions}
      />,
    );
    expect(screen.getByRole('region', { name: 'Current job' })).not.toHaveFocus();
  });

  it('moves focus to the job card when Cancel is replaced after the job stops', () => {
    const actions = makeActions();
    const { rerender } = render(
      <PopupView view={makeView({ job: makeJob('converting') })} actions={actions} />,
    );
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    cancel.focus();
    expect(cancel).toHaveFocus();
    fireEvent.click(cancel);
    expect(actions.onCancel).toHaveBeenCalledWith('job-1');

    rerender(
      <PopupView view={makeView({ job: makeJob('cancelled') })} actions={actions} />,
    );
    const card = screen.getByRole('region', { name: 'Current job' });
    expect(card).toHaveAttribute('tabindex', '-1');
    expect(card).toHaveFocus();
  });
});
