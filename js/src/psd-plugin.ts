import workerUrl from './worker-psd.ts?worker&url';
import type { ImageFastPlugin } from './plugin.js';

/** PSD decoder for `createImageFast({ plugins: [psd] })` (2.0 KB gzipped): the flattened composite (raw or RLE, 8/16-bit, RGB, gray, CMYK), else the embedded JPEG thumbnail. */
export const psd: ImageFastPlugin = { module: workerUrl, container: 'psd' };
