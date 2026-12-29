import createLibRaw, { type LibRawModule } from './libraw.js';
import { bitmapToBlob, canvasToBlob, fitSize, grayToRgba, orientBitmap, rgbToRgba } from './canvas.js';
import { jpegOrientation, orientJpeg, probeDimensions } from './probe.js';
import { ImageFastError } from './errors.js';
import { lazy } from './lazy.js';
import type { DecodeOptions, Decoder, Size } from './plugin.js';

let wasmUrl: string | undefined;

/** Called once per thread with `raw.options` (`wasm`: the URL of libraw.wasm, resolved by the consumer's bundler). */
export function configure(options: Record<string, string>): void {
  wasmUrl = options.wasm;
}

// The emscripten glue fetches the URL itself with instantiateStreaming: compiles while downloading, and lets the
// browser cache the compiled code for every other worker.
export const loadLibRaw = lazy((): Promise<LibRawModule> =>
  createLibRaw({ locateFile: () => wasmUrl! }).catch((e: unknown) => {
    throw new ImageFastError('decode-failed', `could not load libraw.wasm from ${wasmUrl}: ${e instanceof Error ? e.message : e}`);
  }),
);

// thumbs_list uses LibRaw's *internal* thumbnail enum (libraw_const.h: LibRaw_internal_thumbnail_formats).
// 16-bit PPM (8) is deliberately 'other': dcraw_make_mem_thumb keeps it 16-bit and imageToJpeg only takes 8-bit.
const ITHUMB_JPEG = 4;
const ITHUMB_PPM = 7;
const IMAGE_JPEG = 1; // libraw_processed_image_t.type
const IMAGE_BITMAP = 2;

export interface RawPreviewInfo {
  format: 'jpeg' | 'bitmap' | 'other';
  width: number;
  height: number;
}

export interface RawInfo {
  /** Oriented size of a full decode. */
  width: number;
  height: number;
  /** dcraw flip code: 0 none, 3 = 180°, 5 = 90° CCW, 6 = 90° CW. */
  flip: number;
  camera: string;
  previews: RawPreviewInfo[];
}

interface Session {
  m: LibRawModule;
  p: number;
  buf: number;
}

// One LibRaw module per worker, calls serialised. Parallelism comes from the worker pool, not from here.
let chain: Promise<unknown> = Promise.resolve();

async function withRaw<T>(file: Blob, fn: (s: Session) => Promise<T> | T): Promise<T> {
  const job = chain.then(async () => {
    const m = await loadLibRaw();
    // _malloc takes a 32-bit size (a larger one would wrap) and returns 0 when the heap cannot grow that far.
    const buf = file.size < 2 ** 32 ? m._malloc(file.size) : 0;
    if (!buf) throw new ImageFastError('decode-failed', `RAW file is too large to load (${Math.round(file.size / 2 ** 20)} MB)`);
    const p = m._lr_new();
    try {
      // Streamed straight into the heap: no second full-size copy of a 50-100 MB file on the JS side.
      const reader = file.stream().getReader();
      for (let off = 0, r; !(r = await reader.read()).done; off += r.value.byteLength) m.HEAPU8.set(r.value, buf + off);
      check(m, m._lr_open(p, buf, file.size), 'open');
      return await fn({ m, p, buf });
    } finally {
      m._lr_free(p);
      m._free(buf);
    }
  });
  chain = job.catch(() => undefined);
  return job;
}

function check(m: LibRawModule, code: number, what: string): void {
  if (code !== 0) throw new ImageFastError('decode-failed', `libraw ${what} failed: ${m.UTF8ToString(m._lr_strerror(code))}`);
}

/**
 * The oriented size from LibRaw's, which already swaps for flips 5 and 6 but not for 4 and 7 (the transposed
 * mirror and the transposed 180 degree turn).
 */
export function orientedSize(libWidth: number, libHeight: number, flip: number): Size {
  return flip === 4 || flip === 7 ? { width: libHeight, height: libWidth } : { width: libWidth, height: libHeight };
}

/**
 * Whether LibRaw's default preview covers `need`. Its own size is not exposed, so it is found among the listed previews
 * by width; with no listed preview of that width, its width alone has to be large enough.
 */
export function defaultPreviewCovers(previews: RawPreviewInfo[], defaultWidth: number, full: Size, need: Size, flip: number): boolean {
  const listed = previews.find((t) => t.width === defaultWidth);
  return listed ? previewCovers(listed, full, need, flip) : defaultWidth >= Math.max(need.width, need.height);
}

/**
 * Whether a JPEG preview of `size` is already upright: the size of the turned picture. A square picture cannot tell,
 * so its preview is always turned.
 */
export function isUpright(size: Size, full: Size, flip: number): boolean {
  return flip >= 4 && full.width !== full.height && size.width === full.width && size.height === full.height;
}

/**
 * Whether an embedded preview covers `need` (a box of the full picture's proportions) once it is turned as the
 * flip says. Previews are stored unrotated; a turn that swaps the axes is flips 4 to 7. Long edges are compared,
 * because a preview's short edge is often a pixel or two off.
 */
export function previewCovers(preview: Size, full: Size, need: Size, flip: number): boolean {
  if (Math.max(preview.width, preview.height) < Math.max(need.width, need.height)) return false;
  // LibRaw gives the size of Fujifilm's diagonal sensors before the picture is turned by 45 degrees: not its proportions.
  if (Math.abs(full.width - full.height) === 1) return true;
  const turned = flip >= 4;
  const aspect = turned ? preview.height / preview.width : preview.width / preview.height;
  // Cameras round the sides of small previews to multiples of 8: Leica's 320 x 216 is 1.4 % off. Black borders make 4.8 % or more.
  return Math.abs((aspect * full.height) / full.width - 1) <= 0.02;
}

function readInfo({ m, p }: Session): RawInfo {
  const previews: RawPreviewInfo[] = [];
  const n = m._lr_thumb_count(p);
  for (let i = 0; i < n; i++) {
    const f = m._lr_thumb_format(p, i);
    previews.push({
      format: f === ITHUMB_JPEG ? 'jpeg' : f === ITHUMB_PPM ? 'bitmap' : 'other',
      width: m._lr_thumb_width(p, i),
      height: m._lr_thumb_height(p, i),
    });
  }
  const flip = m._lr_flip(p);
  return {
    ...orientedSize(m._lr_width(p), m._lr_height(p), flip),
    flip,
    camera: `${m.UTF8ToString(m._lr_make(p))} ${m.UTF8ToString(m._lr_model(p))}`.trim(),
    previews,
  };
}

export function rawInfo(file: Blob): Promise<RawInfo> {
  return withRaw(file, readInfo);
}

export interface RawDecodeOptions {
  /** The smallest embedded preview that covers a box this wide is returned; without one, a half-size demosaic. Default 1024. */
  width?: number;
  /** JPEG quality when a preview has to be (re)encoded. Default 0.9. */
  quality?: number;
}

export interface RawDecodeResult {
  /**
   * The camera's own JPEG preview, with the camera orientation in its EXIF tag rather than baked into the pixels
   * (no re-encode, no generation loss). Browsers apply it; a consumer that strips EXIF loses the rotation.
   */
  blob: Blob;
  /** Dimensions of the RAW image (what a full decode would produce). */
  width: number;
  height: number;
  /** Oriented size of `blob`, as a browser displays it. */
  previewWidth: number;
  previewHeight: number;
  /** Where the preview came from: the file's embedded JPEG, or a demosaic of the sensor data. */
  method: 'embedded' | 'demosaic';
  /** Camera make and model as LibRaw reports them. */
  camera: string;
  /** Time spent on the decode itself (worker side); queueing and message transfer are not included. */
  ms: number;
}

/** The decoder behind `ops.decodeRaw`, which is the public entry and holds the defaults. */
export function decodeRaw(file: Blob, opts: DecodeOptions): Promise<RawDecodeResult> {
  const t0 = performance.now();
  return withRaw(file, async (s) => {
    const { m, p } = s;
    const info = readInfo(s);
    // Smallest listed preview that covers the box with the picture's proportions; else LibRaw's default preview if it
    // covers the box too (some entries, e.g. the full-size JPEG in CR3, are listed with unknown 0x0 size); else
    // demosaic. A preview of other proportions has black borders or the wrong frame: it is the last resort.
    const full = { width: info.width, height: info.height };
    const need = fitSize(info.width, info.height, opts);
    const large = info.previews
      .map((t, i) => ({ ...t, i }))
      .filter((t) => t.format !== 'other' && Math.max(t.width, t.height) >= Math.max(need.width, need.height))
      .sort((a, b) => a.width * a.height - b.width * b.height);
    const good = large.filter((t) => previewCovers(t, full, need, info.flip)).map((t) => t.i);
    if (!good.length && defaultPreviewCovers(info.previews, m._lr_thumb_default_width(p), full, need, info.flip)) good.push(-1);
    let img = 0;
    // A preview that LibRaw cannot read (corrupt, unsupported codec) is not fatal: the next one follows, then a demosaic.
    const take = (i: number) => {
      if (m._lr_unpack_thumb(p, i) !== 0 || !(img = m._lr_make_thumb(p))) return false;
      if ([IMAGE_JPEG, IMAGE_BITMAP].includes(m._lr_img_type(img))) return true;
      // LibRaw hands over the HEVC previews of Canon's HDR files undecoded.
      m._lr_free_image(img);
      img = 0;
      return false;
    };
    let embedded = good.some(take);
    try {
      if (!embedded) {
        const code = m._lr_process(p, 1, 1, 0, 0, 0);
        // After an error LibRaw has let go of the file, so its previews are there only once it is open again.
        embedded = code !== 0 && m._lr_open(p, s.buf, file.size) === 0 && large.some((t) => take(t.i));
        if (!embedded) {
          check(m, code, 'process');
          img = m._lr_make_image(p);
        }
      }
      if (!img) throw new ImageFastError('decode-failed', `libraw make_image failed: ${m.UTF8ToString(m._lr_strerror(m._lr_last_error()))}`);
      // Demosaic output already has the camera flip applied by dcraw_process; embedded previews do not.
      const preview = await imageToJpeg(m, img, embedded ? info.flip : 0, opts.quality, full);
      return {
        blob: preview.blob,
        width: info.width,
        height: info.height,
        previewWidth: preview.width,
        previewHeight: preview.height,
        method: embedded ? 'embedded' : 'demosaic',
        camera: info.camera,
        ms: performance.now() - t0,
      };
    } finally {
      if (img) m._lr_free_image(img);
    }
  });
}

/** A JPEG blob and its oriented pixel size (as a browser will display it). */
interface Jpeg {
  blob: Blob;
  width: number;
  height: number;
}

/** libraw_processed_image_t -> JPEG, applying `flip` as an EXIF tag (JPEG previews) or to the pixels (bitmaps). */
async function imageToJpeg(m: LibRawModule, img: number, flip: number, quality: number, full: Size): Promise<Jpeg> {
  const size = m._lr_img_size(img);
  const data = m.HEAPU8.slice(m._lr_img_data(img), m._lr_img_data(img) + size);
  if (m._lr_img_type(img) === IMAGE_JPEG) {
    // A preview that carries its own EXIF orientation is left alone (browsers apply it on decode, and Chrome
    // no longer lets us opt out via imageOrientation: 'none'). An untagged preview, or the lazy `1` some cameras
    // write, gets LibRaw's flip written into an EXIF tag: the camera's own pixels are kept byte for byte. A
    // preview that already has the picture's oriented size is upright, and gets no turn.
    const exif = FLIP_TO_EXIF[flip] ?? 1;
    const tagged = jpegOrientation(data);
    const dims = probeDimensions(data);
    const upright = dims != null && isUpright(dims, full, flip);
    const oriented = exif !== 1 && !upright && (tagged == null || tagged === 1) ? orientJpeg(data, exif) : data;
    if (oriented) {
      const blob = new Blob([oriented], { type: 'image/jpeg' });
      const probed = probeDimensions(oriented);
      if (probed) return { blob, width: probed.width, height: probed.height };
      return sized(blob, await createImageBitmap(blob)); // no SOF in the first bytes: decode to measure
    }
    // Too malformed to tag (no SOI): rotate the pixels instead, which at least goes through a real decoder.
    return rotate(await createImageBitmap(new Blob([data], { type: 'image/jpeg' })), flip, quality);
  }
  const width = m._lr_img_width(img);
  const height = m._lr_img_height(img);
  const colors = m._lr_img_colors(img);
  if ((colors !== 1 && colors !== 3) || m._lr_img_bits(img) !== 8) throw new ImageFastError('decode-failed', 'unexpected libraw bitmap layout');
  const rgba = colors === 1 ? grayToRgba(data, width, height) : rgbToRgba(data, width, height);
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')!.putImageData(new ImageData(rgba, width, height), 0, 0);
  if (!flip) return { blob: await canvasToBlob(canvas, 'image/jpeg', quality), width, height };
  return rotate(canvas.transferToImageBitmap(), flip, quality);
}

/** LibRaw flip code -> EXIF orientation: the inverse of the flip LibRaw reports for each orientation. */
export const FLIP_TO_EXIF: Record<number, number> = { 0: 1, 1: 2, 2: 4, 3: 3, 4: 5, 5: 8, 6: 6, 7: 7 };

async function rotate(bmp: ImageBitmap, flip: number, quality: number): Promise<Jpeg> {
  const oriented = await orientBitmap(bmp, FLIP_TO_EXIF[flip] ?? 1);
  return sized(await bitmapToBlob(oriented, 'image/jpeg', quality), oriented);
}

function sized(blob: Blob, bmp: ImageBitmap): Jpeg {
  const out = { blob, width: bmp.width, height: bmp.height };
  bmp.close();
  return out;
}

export const rawDecoder: Decoder = {
  dimensions: async (file) => {
    const info = await rawInfo(file);
    return { width: info.width, height: info.height };
  },
  decode: async (file, opts) => {
    const raw = await decodeRaw(file, opts);
    return { blob: raw.blob, width: raw.width, height: raw.height, raw };
  },
};
