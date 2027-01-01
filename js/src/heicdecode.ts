import type { LibHeif } from 'libheif-js/libheif-wasm/libheif-bundle.mjs';
import { bitmapFromRgba, fitSize } from './canvas.js';
import { ImageFastError } from './errors.js';
import { lazy } from './lazy.js';
import type { Decoder } from './plugin.js';

let libheifUrl: string | undefined;

/** Called once per thread with `heic.options` (`libheif`: the URL of libheif-js's ESM bundle, resolved by the consumer's bundler). */
export function configure(options: Record<string, string>): void {
  libheifUrl = options.libheif;
}

const libheif = lazy(() =>
  import(/* @vite-ignore */ /* webpackIgnore: true */ libheifUrl!).then((m: { default: () => LibHeif | Promise<LibHeif> }) => m.default()),
);

/** 16384 squared, as for TIFF: the picture is held in memory as RGBA. */
const HEIC_MAX_PIXELS = 16384 * 16384;

export interface HeicPixels {
  width: number;
  height: number;
  /** RGBA, as libheif displays it (rotation and mirroring applied). */
  rgba: Uint8ClampedArray<ArrayBuffer>;
}

// libheif-js's decoder keeps one context per instance, and each decode() frees the context of the one before. So one
// decoder per thread bounds what a long batch holds. Its images share that context: jobs run one at a time.
let decoder: { heif: LibHeif; instance: InstanceType<LibHeif['HeifDecoder']> } | undefined;
let queue: Promise<unknown> = Promise.resolve();

/** Decodes the primary image of a HEIC file. Refuses a file whose primary image libheif cannot open, rather than a different one. */
export function heicPixels(heif: LibHeif, bytes: Uint8Array): Promise<HeicPixels> {
  const job = queue.then(() => decodeHeic(heif, bytes));
  queue = job.catch(() => undefined);
  return job;
}

async function decodeHeic(heif: LibHeif, bytes: Uint8Array): Promise<HeicPixels> {
  if (decoder?.heif !== heif) decoder = { heif, instance: new heif.HeifDecoder() };
  const images = decoder.instance.decode(bytes);
  try {
    if (!images.length) throw new ImageFastError('decode-failed', 'HEIC contains no image');
    const image = images.find((i) => i.is_primary());
    if (!image) throw new ImageFastError('decode-failed', 'HEIC primary image could not be opened');
    const width = image.get_width(); // libheif applies irot/imir, so this is the display size
    const height = image.get_height();
    if (!(width > 0 && height > 0 && width * height <= HEIC_MAX_PIXELS)) {
      throw new ImageFastError('decode-failed', `HEIC is too large to decode (${width} x ${height})`);
    }
    const rgba = new Uint8ClampedArray(width * height * 4);
    await new Promise<void>((resolve, reject) =>
      image.display({ data: rgba, width, height }, (r) => (r ? resolve() : reject(new ImageFastError('decode-failed', 'HEIC decode failed')))),
    );
    return { width, height, rgba };
  } finally {
    for (const i of images) i.free();
  }
}

export const heicDecoder: Decoder = {
  decode: async (file, opts) => {
    const heif = await libheif();
    const { width, height, rgba } = await heicPixels(heif, new Uint8Array(await file.arrayBuffer()));
    return { bitmap: await bitmapFromRgba(rgba, width, height, fitSize(width, height, opts), opts.resampling), width, height };
  },
};
