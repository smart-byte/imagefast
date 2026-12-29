declare module 'utif' {
  const UTIF: {
    decode: {
      /** Codes of white and of black runs, as zeros and ones, with their lengths in pixels. */
      _lens: Record<string, number>[];
    };
    JpegDecoder: new () => {
      /** Set by `parse`. */
      width: number;
      height: number;
      parse(data: Uint8Array): void;
      getData(width: number, height: number): Uint8ClampedArray;
    };
    encodeImage(rgba: Uint8Array, width: number, height: number, metadata?: Record<string, unknown>): ArrayBuffer;
  };
  export default UTIF;
}

declare module 'pako' {
  class Inflate {
    /** 0, or the code of an error. */
    err: number;
    onData(chunk: Uint8Array): void;
    push(data: Uint8Array, last: boolean): boolean;
  }
  const pako: { Inflate: typeof Inflate };
  export default pako;
}
