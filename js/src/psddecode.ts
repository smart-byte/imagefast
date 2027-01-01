import { bitmapFromRgba, fitSize } from './canvas.js';
import { ImageFastError } from './errors.js';
import type { Decoder } from './plugin.js';

export interface PsdPixels {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

export interface PsdThumb {
  width: number;
  height: number;
  jpeg: Uint8Array;
}

/** Composite images above this many pixels are skipped in favour of the embedded thumbnail. */
export const PSD_MAX_PIXELS = 40_000_000;

/**
 * Reads a Photoshop file: the flattened composite ("Maximize compatibility") when present and small enough,
 * otherwise the embedded JPEG thumbnail (image resource 1036). Supports raw and RLE, 8/16-bit, RGB, Grayscale
 * and CMYK.
 */
export function decodePsd(bytes: Uint8Array, maxPixels = PSD_MAX_PIXELS): PsdPixels | PsdThumb | null {
  try {
    return parsePsd(bytes, maxPixels);
  } catch (e) {
    if (e instanceof RangeError) return null; // truncated: an offset ran past the buffer
    throw e;
  }
}

/** Keys whose length has 8 bytes in large documents. */
const LONG_KEYS = new Set(['LMsk', 'Lr16', 'Lr32', 'Layr', 'Mt16', 'Mt32', 'Mtrn', 'Alph', 'FMsk', 'lnk2', 'FEid', 'FXid', 'PxSD']);

function key(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(...bytes.subarray(at, at + 4));
}

/** Whether the layer and mask section says that the merged picture has transparency. */
function mergedAlpha(bytes: Uint8Array, dv: DataView, start: number, end: number, psb: boolean): boolean {
  const lenSize = psb ? 8 : 4;
  if (end <= start) return false;
  const size = (at: number, wide: boolean) => (wide ? Number(dv.getBigUint64(at)) : dv.getUint32(at));
  const infoLen = size(start, psb);
  // "If the layer count is a negative number, the first alpha channel contains the transparency data for the merged
  // result." Otherwise extra channels are saved selections or spot colours, not transparency.
  if (infoLen >= 2 && dv.getInt16(start + lenSize) < 0) return true;
  let at = start + lenSize + infoLen;
  if (at + 4 > end) return false;
  at += 4 + dv.getUint32(at); // global mask
  // Additional layer information. Keys that mark merged transparency, or a layer count below zero in 16-bit files.
  // A record may be followed by a few padding bytes; anything more is not a record, so the scan stops there.
  let pad = 0;
  while (at + 12 <= end) {
    if (!['8BIM', '8B64'].includes(key(bytes, at))) {
      if (++pad > 3) break;
      at += 1;
      continue;
    }
    pad = 0;
    const k = key(bytes, at + 4);
    const wide = psb && LONG_KEYS.has(k);
    const n = size(at + 8, wide);
    const data = at + (wide ? 16 : 12);
    if (k === 'Mtrn' || k === 'Mt16' || k === 'Mt32') return true;
    if ((k === 'Layr' || k === 'Lr16' || k === 'Lr32') && n >= 2 && dv.getInt16(data) < 0) return true;
    at = data + n;
  }
  return false;
}

function parsePsd(bytes: Uint8Array, maxPixels: number): PsdPixels | PsdThumb | null {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 26 || String.fromCharCode(...bytes.subarray(0, 4)) !== '8BPS') return null;
  const psb = dv.getUint16(4) === 2;
  const channels = dv.getUint16(12);
  const height = dv.getUint32(14);
  const width = dv.getUint32(18);
  const depth = dv.getUint16(22);
  const mode = dv.getUint16(24); // 1 gray, 3 rgb, 4 cmyk
  let pos = 26;
  pos += 4 + dv.getUint32(pos); // color mode data
  const resLen = dv.getUint32(pos);
  const resources = scanResources(bytes, dv, pos + 4, pos + 4 + resLen);
  pos += 4 + resLen;
  const lenSize = psb ? 8 : 4;
  const len = (at: number) => (psb ? Number(dv.getBigUint64(at)) : dv.getUint32(at));
  const layers = pos + lenSize; // the layer & mask section
  const layersEnd = layers + len(pos);
  const colorChannels = mode === 3 ? 3 : mode === 1 ? 1 : 4;
  pos = layersEnd;
  // The thumbnail keeps the document's size: it is only a smaller copy of it.
  const thumb = (): PsdThumb | null => (resources.jpeg ? { width, height, jpeg: resources.jpeg } : null);

  const composite =
    pos + 2 <= bytes.length &&
    (mode === 1 || mode === 3 || mode === 4) &&
    channels >= colorChannels &&
    (depth === 8 || depth === 16) &&
    width * height <= maxPixels;
  // Version Info says when the composite is only a placeholder.
  if (!composite || !resources.merged) return thumb();
  // A file without layers or channel names (or identifiers) writes its extra channel for transparency only.
  const layerCount = layersEnd - layers >= lenSize + 2 && len(layers) >= 2 ? dv.getInt16(layers + lenSize) : 0;
  const transparent =
    mergedAlpha(bytes, dv, layers, layersEnd, psb) || (layerCount === 0 && !resources.names && !resources.alphaIds && channels > colorChannels);
  // Saved selections and spot colours behind these are never drawn, so they are not read either: a forged channel
  // count cannot make this allocate a plane per channel.
  const used = Math.min(channels, colorChannels + (transparent ? 1 : 0));
  const compression = dv.getUint16(pos);
  pos += 2;
  const bps = depth / 8;
  const planeLen = width * height * bps;
  const planes: Uint8Array[] = [];
  if (compression === 0) {
    if (pos + used * planeLen > bytes.length) return thumb(); // truncated: subarray would silently yield black pixels
    for (let c = 0; c < used; c++) planes.push(bytes.subarray(pos + c * planeLen, pos + (c + 1) * planeLen));
  } else if (compression === 1) {
    const rows = height * channels;
    const rowLenSize = psb ? 4 : 2;
    let data = pos + rows * rowLenSize;
    if (data > bytes.length) return thumb(); // truncated, as above
    for (let c = 0; c < used; c++) {
      const plane = new Uint8Array(planeLen);
      for (let y = 0; y < height; y++) {
        const r = c * height + y;
        const len = psb ? dv.getUint32(pos + r * 4) : dv.getUint16(pos + r * 2);
        if (data + len > bytes.length || !unpackBits(bytes, data, len, plane, y * width * bps, width * bps)) return thumb();
        data += len;
      }
      planes.push(plane);
    }
  } else {
    return thumb(); // zip-compressed composites are rare (Photoshop writes RLE)
  }
  const n = width * height;
  const out = new Uint8ClampedArray(n * 4);
  const px = (plane: Uint8Array, i: number) => plane[i * bps]!; // 16-bit: big-endian, high byte is enough for previews
  const alpha = transparent ? planes[colorChannels] : undefined; // only read when the file has merged transparency
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    if (mode === 3) {
      out[j] = px(planes[0]!, i);
      out[j + 1] = px(planes[1]!, i);
      out[j + 2] = px(planes[2]!, i);
    } else if (mode === 1) {
      out[j] = out[j + 1] = out[j + 2] = px(planes[0]!, i);
    } else {
      // Photoshop stores CMYK inverted, so channel value 255 = no ink.
      const k = px(planes[3]!, i);
      out[j] = (px(planes[0]!, i) * k) / 255;
      out[j + 1] = (px(planes[1]!, i) * k) / 255;
      out[j + 2] = (px(planes[2]!, i) * k) / 255;
    }
    out[j + 3] = alpha ? px(alpha, i) : 255;
  }
  if (alpha && mode !== 4) {
    for (let j = 0; j < out.length; j += 4) for (let c = 0; c < 3; c++) out[j + c] = unmatte(out[j + c]!, out[j + 3]!);
  }
  return { width, height, data: out };
}

/**
 * Gray and RGB composites with transparency store their colours on white: each sample s is a * c + (1 - a) * 255,
 * with a the alpha as a fraction. Gives the straight colour c back (a is given here in 0..255). Fully transparent
 * pixels have no colour.
 */
function unmatte(v: number, a: number): number {
  return a === 0 ? 0 : ((v - 255 + a) * 255) / a;
}

/** PackBits (Apple RLE) of one row into `dst` at `dstOff`, `max` bytes. False when the operands do not fill the row. */
function unpackBits(src: Uint8Array, off: number, len: number, dst: Uint8Array, dstOff: number, max: number): boolean {
  const end = off + len;
  let o = dstOff;
  const stop = dstOff + max;
  while (off < end && o < stop) {
    let n = src[off++]!;
    if (n > 128) {
      n = 257 - n;
      if (off >= end) return false;
      const v = src[off++]!;
      for (let k = 0; k < n && o < stop; k++) dst[o++] = v;
    } else if (n < 128) {
      n += 1;
      if (off + n > end) return false;
      for (let k = 0; k < n && o < stop; k++) dst[o++] = src[off++]!;
    }
  }
  return o === stop;
}

/** Image resources: the JPEG thumbnail (1036, or 1033), whether the composite is real (Version Info, 1057), and the channel names (1006) and identifiers (1053). */
function scanResources(
  bytes: Uint8Array,
  dv: DataView,
  start: number,
  end: number,
): { jpeg: Uint8Array | null; merged: boolean; names: boolean; alphaIds: boolean } {
  let jpeg: Uint8Array | null = null;
  let merged = true;
  let names = false;
  let alphaIds = false;
  let pos = start;
  while (pos + 12 <= end) {
    if (key(bytes, pos) !== '8BIM') break;
    const id = dv.getUint16(pos + 4);
    const nameLen = bytes[pos + 6]!;
    pos += 6 + ((nameLen + 1 + 1) & ~1); // pascal string padded to even
    const size = dv.getUint32(pos);
    pos += 4;
    if (id === 1057 && size >= 5) merged = bytes[pos + 4] !== 0;
    if (id === 1006 && size > 0) names = true;
    if (id === 1053 && size > 0) alphaIds = true;
    if ((id === 1036 || id === 1033) && !jpeg && dv.getUint32(pos) === 1 /* kJpegRGB */) jpeg = bytes.subarray(pos + 28, pos + size);
    pos += size + (size & 1); // padded to even; `& ~1` would turn a forged 4 GB size negative and walk backwards
  }
  return { jpeg, merged, names, alphaIds };
}

export const psdDecoder: Decoder = {
  decode: async (file, opts) => {
    const r = decodePsd(new Uint8Array(await file.arrayBuffer()));
    if (!r) throw new ImageFastError('decode-failed', 'not a readable PSD (truncated, or no composite image and no thumbnail)');
    if ('jpeg' in r) return { blob: new Blob([r.jpeg as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }), width: r.width, height: r.height };
    const fit = fitSize(r.width, r.height, opts);
    return { bitmap: await bitmapFromRgba(r.data, r.width, r.height, fit, opts.resampling), width: r.width, height: r.height };
  },
};
