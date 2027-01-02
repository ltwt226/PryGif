import type { OffscreenDocuments } from './offscreen';

export interface ChromeOffscreenDeps {
  getDocumentUrl(): string;
  getContexts(filter: {
    contextTypes: ['OFFSCREEN_DOCUMENT'];
    documentUrls: string[];
  }): Promise<unknown[]>;
  createDocument(options: {
    url: string;
    reasons: ['WORKERS', 'BLOBS'];
    justification: string;
  }): Promise<void>;
  closeDocument(): Promise<void>;
}

export function createChromeOffscreenDocuments(deps: ChromeOffscreenDeps): OffscreenDocuments {
  return {
    async hasDocument(): Promise<boolean> {
      const contexts = await deps.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [deps.getDocumentUrl()],
      });
      return contexts.length > 0;
    },
    async createDocument(): Promise<void> {
      await deps.createDocument({
        url: deps.getDocumentUrl(),
        reasons: ['WORKERS', 'BLOBS'],
        justification: 'Convert media to GIF locally',
      });
    },
    async closeDocument(): Promise<void> {
      await deps.closeDocument();
    },
  };
}
