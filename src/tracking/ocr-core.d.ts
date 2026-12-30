declare module "tesseract.js-core/tesseract-core-lstm.wasm.js" {
  type Reader = {
    Init(path: null, language: string, engine: number, config: string): number;
    SetImageFile(orientation: number, angle: number): number;
    GetUTF8Text(): string;
    End(): void;
  };
  export default function createCore(): Promise<{
    FS: { writeFile(path: string, contents: Uint8Array): void };
    TessBaseAPI: new () => Reader;
  }>;
}
