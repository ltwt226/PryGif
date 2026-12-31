declare module 'gifsicle-wasm-browser' {
  export interface GifsicleInput {
    name: string;
    file: string | Blob | File | ArrayBuffer;
  }

  export interface GifsicleRunOptions {
    input?: GifsicleInput[];
    command?: string[];
    folder?: string[];
    isStrict?: boolean;
    start?: (input: GifsicleInput[]) => void;
  }

  export interface GifsicleOutput {
    name: string;
    file?: Uint8Array;
  }

  export interface GifsicleTool {
    workerLocalUrl: string;
    workerBlobUrl: string;
    worker(): string;
  }

  const gifsicle: {
    tool: GifsicleTool;
    run(options?: GifsicleRunOptions): Promise<Array<GifsicleOutput | File> | null>;
  };

  export default gifsicle;
}
