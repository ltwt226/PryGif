import { describe, expect, it } from 'vitest';
import { createFirefoxOffscreenDocuments } from '../../lib/background/firefox-host';

const URL = 'moz-extension://test/offscreen.html';

function backgroundDoc(): Document {
  return document.implementation.createHTMLDocument('background');
}

describe('createFirefoxOffscreenDocuments', () => {
  it('creates one hidden same-extension iframe and reports it present', async () => {
    const doc = backgroundDoc();
    const documents = createFirefoxOffscreenDocuments(doc, URL);
    await expect(documents.hasDocument()).resolves.toBe(false);

    await documents.createDocument();
    const frames = doc.querySelectorAll('iframe');
    expect(frames).toHaveLength(1);
    const frame = frames[0] as HTMLIFrameElement;
    expect(frame.getAttribute('src')).toBe(URL);
    expect(frame.style.display).toBe('none');
    expect(frame.getAttribute('aria-hidden')).toBe('true');
    expect(frame.tabIndex).toBe(-1);
    await expect(documents.hasDocument()).resolves.toBe(true);

    await documents.createDocument();
    expect(doc.querySelectorAll('iframe')).toHaveLength(1);
  });

  it('creates a single hidden iframe under concurrent createDocument calls', async () => {
    const doc = backgroundDoc();
    const documents = createFirefoxOffscreenDocuments(doc, URL);

    await Promise.all([documents.createDocument(), documents.createDocument()]);

    const frames = doc.querySelectorAll('iframe');
    expect(frames).toHaveLength(1);
    const frame = frames[0] as HTMLIFrameElement;
    expect(frame.getAttribute('src')).toBe(URL);
    expect(frame.style.display).toBe('none');
    expect(frame.getAttribute('aria-hidden')).toBe('true');
    await expect(documents.hasDocument()).resolves.toBe(true);
  });

  it('falls back to documentElement when the document has no body', async () => {
    const doc = backgroundDoc();
    doc.documentElement.removeChild(doc.body);
    expect(doc.body).toBeNull();
    const documents = createFirefoxOffscreenDocuments(doc, URL);

    await documents.createDocument();

    const frames = doc.documentElement.querySelectorAll('iframe');
    expect(frames).toHaveLength(1);
    const frame = frames[0] as HTMLIFrameElement;
    expect(frame.parentElement).toBe(doc.documentElement);
    expect(frame.getAttribute('src')).toBe(URL);
    expect(frame.style.display).toBe('none');
    await expect(documents.hasDocument()).resolves.toBe(true);
  });

  it('closes idempotently and creates a fresh iframe after close or removal', async () => {
    const doc = backgroundDoc();
    const documents = createFirefoxOffscreenDocuments(doc, URL);

    await documents.createDocument();
    await documents.closeDocument();
    expect(doc.querySelectorAll('iframe')).toHaveLength(0);
    await expect(documents.hasDocument()).resolves.toBe(false);
    await documents.closeDocument();

    await documents.createDocument();
    const first = doc.querySelector('iframe') as HTMLIFrameElement;
    first.remove();
    await expect(documents.hasDocument()).resolves.toBe(false);
    await documents.createDocument();
    expect(doc.querySelectorAll('iframe')).toHaveLength(1);
    expect(doc.querySelector('iframe')).not.toBe(first);
  });
});
