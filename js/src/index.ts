export { createImageFast } from './imagefast.js';
export type { ImageFast, ImageFastOptions, CallOptions } from './imagefast.js';
export { ImageFastError } from './errors.js';
export type { ImageFastErrorCode } from './errors.js';
export type { ImageFastPlugin, PluginModule, Container, Decoder, Decoded, DecodeOptions, Fit, Matcher, Size } from './plugin.js';
export { isRawFile, RAW_EXTENSIONS, RAW_MIME_TYPES } from './raw.js';
export type { Dimensions, ThumbnailOptions, ThumbnailResult, BitmapOptions, BitmapResult, Resampling } from './ops.js';
export type { RawDecodeOptions, RawDecodeResult } from './rawdecode.js';
export type { PoolStats } from './pool.js';

// Lower-level helpers: not covered by semver before 1.0.
export { probeDimensions, jpegOrientation, hasMetadata } from './probe.js';
export { fitSize } from './canvas.js';
export type { Probed, ProbedFormat } from './probe.js';
