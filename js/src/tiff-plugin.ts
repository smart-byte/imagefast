import workerUrl from './worker-tiff.ts?worker&url';
import type { ImageFastPlugin } from './plugin.js';

/** TIFF decoder for `createImageFast({ plugins: [tiff] })`: built in, with UTIF for JPEG data (34 KB gzipped). LZW, PackBits, Deflate, fax, JPEG-in-TIFF, 16-bit, CMYK. */
export const tiff: ImageFastPlugin = { module: workerUrl, container: 'tiff' };
