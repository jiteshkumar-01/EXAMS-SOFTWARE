declare module 'pdfjs-dist/legacy/build/pdf.mjs' {
  export const OPS: Record<string, number>;
  export function getDocument(src: unknown): {
    destroy(): Promise<void>;
    promise: Promise<{
      numPages: number;
      getPage(n: number): Promise<{
        getViewport(opts: { scale: number }): { width: number; height: number };
        getTextContent(): Promise<{ items: Array<{ str?: string; transform?: number[] }> }>;
        getOperatorList(): Promise<{ fnArray: number[] }>;
      }>;
      destroy(): Promise<void>;
    }>;
  };
}
