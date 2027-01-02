import type { OffscreenDocuments } from './offscreen';

export function createFirefoxOffscreenDocuments(
  doc: Document,
  offscreenUrl: string,
): OffscreenDocuments {
  let frame: HTMLIFrameElement | null = null;

  function connectedFrame(): HTMLIFrameElement | null {
    if (frame !== null && !frame.isConnected) frame = null;
    return frame;
  }

  return {
    async hasDocument(): Promise<boolean> {
      return connectedFrame() !== null;
    },
    async createDocument(): Promise<void> {
      if (connectedFrame() !== null) return;
      const iframe = doc.createElement('iframe');
      iframe.src = offscreenUrl;
      iframe.style.display = 'none';
      iframe.setAttribute('aria-hidden', 'true');
      iframe.tabIndex = -1;
      (doc.body ?? doc.documentElement).appendChild(iframe);
      frame = iframe;
    },
    async closeDocument(): Promise<void> {
      const current = frame;
      frame = null;
      if (current !== null && current.isConnected) current.remove();
    },
  };
}
