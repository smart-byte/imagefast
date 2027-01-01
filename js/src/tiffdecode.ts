import pako from 'pako';
import UTIF from 'utif';
import { bitmapFromRgba, fitSize, orientBitmap } from './canvas.js';
import { ImageFastError } from './errors.js';
import type { Decoder } from './plugin.js';

/** 16384 squared, the canvas area limit in Chromium and Safari. A forged header could otherwise ask for gigabytes. */
const TIFF_MAX_PIXELS = 16384 * 16384;

/** More tiles than this no picture has: 16 x 16 pixels is the smallest size, and nothing else here has so many values. */
const TIFF_MAX_VALUES = TIFF_MAX_PIXELS / 256;

/** Compressions read here. 32946 is Deflate under its older tag, which is read as 8. */
const COMPRESSIONS = new Set([1, 3, 4, 5, 6, 7, 8, 32773, 32946]);

/** The tags that decoding a picture takes. */
const TAGS = new Set([256, 257, 258, 259, 262, 266, 273, 274, 277, 278, 279, 284, 292, 317, 320, 322, 323, 324, 325, 338, 339, 347]);

/** Bytes per value of the TIFF field types for whole numbers, the only ones among these tags. */
const FIELD_SIZE: Record<number, number> = { 1: 1, 3: 2, 4: 4, 6: 1, 7: 1, 8: 2, 9: 4, 13: 4 };

/** An Adobe marker saying that the colours of a JPEG are not converted. */
const ADOBE_RGB = [0xff, 0xee, 0, 14, 0x41, 0x64, 0x6f, 0x62, 0x65, 0, 100, 0, 0, 0, 0, 0];

/** The tags of the first directory by number. `checkLayout` leaves only values that the rest can rely on. */
interface Ifd {
  [tag: `t${number}`]: number[] | undefined;
  width: number;
  height: number;
  /** How many strips or tiles have data of their own. */
  blocks?: number;
  /** The samples in rows without gaps, those of 16 bits with the low byte first. */
  data?: Uint8Array;
}

export interface TiffPixels {
  /** Stored size: the pixels are unrotated. */
  width: number;
  height: number;
  /** EXIF orientation 1 to 8; anything else reads as 1. */
  orientation: number;
  /** 8 bits per channel, straight alpha. */
  rgba: Uint8ClampedArray<ArrayBuffer>;
}

/** Fills `out`, the rows of one strip or tile, as far as `data` goes. */
const UNPACK: Record<number, (data: Uint8Array, out: Uint8Array, ifd: Ifd) => void> = {
  1: (data, out) => out.set(data),
  3: fax,
  4: fax,
  5: lzw,
  7: jpeg,
  8: inflate,
  32773: packBits,
};

/** Decodes the main image (IFD0) of a TIFF. Layouts that are not read here are refused, such as separate planes. */
export function decodeTiff(buf: ArrayBuffer): TiffPixels {
  const bytes = new Uint8Array(buf);
  const ifd = readIfd0(bytes);
  const width = (ifd.width = ifd.t256?.[0] ?? 0);
  const height = (ifd.height = ifd.t257?.[0] ?? 0);
  if (!width || !height) throw new ImageFastError('decode-failed', 'TIFF contains no image');
  if (width * height > TIFF_MAX_PIXELS) {
    throw new ImageFastError('decode-failed', `TIFF is too large to decode (${width} x ${height})`);
  }
  checkLayout(ifd, bytes);
  ifd.data = unpack(ifd, bytes);
  if (ifd.t258![0] === 16 && bytes[0] !== 0x49) swapBytes(ifd.data);
  if (ifd.t317![0] === 2) addLeft(ifd);
  const orientation = ifd.t274?.[0];
  return { width, height, orientation: orientation && orientation >= 1 && orientation <= 8 ? orientation : 1, rgba: tiffRgba(ifd) };
}

/** The entries of the first directory that decoding takes. */
function readIfd0(bytes: Uint8Array): Ifd {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const le = bytes[0] === 0x49;
  const start = bytes.length < 8 ? 0 : dv.getUint32(4, le);
  const end = start < 8 || start + 2 > bytes.length ? Infinity : start + 2 + 12 * dv.getUint16(start, le);
  if (end > bytes.length) throw new ImageFastError('decode-failed', 'TIFF is truncated');
  const ifd: Ifd = { width: 0, height: 0 };
  for (let entry = start + 2; entry < end; entry += 12) {
    const tag = dv.getUint16(entry, le);
    const size = FIELD_SIZE[dv.getUint16(entry + 2, le)] ?? 0;
    const count = dv.getUint32(entry + 4, le);
    const at = size * count > 4 ? dv.getUint32(entry + 8, le) : entry + 8;
    // As in libtiff, the first entry of a tag counts, and one whose values run past the end of the file does not.
    if (!TAGS.has(tag) || ifd[`t${tag}`] || !size || !count || count > TIFF_MAX_VALUES || at + size * count > bytes.length) continue;
    const read = size === 1 ? (o: number) => bytes[o]! : size === 2 ? (o: number) => dv.getUint16(o, le) : (o: number) => dv.getUint32(o, le);
    ifd[`t${tag}`] = Array.from({ length: count }, (_, i) => read(at + size * i));
  }
  return ifd;
}

/** Refuses what is not read here and puts the tags in order: afterwards a strip is a tile as wide as the picture. */
function checkLayout(ifd: Ifd, bytes: Uint8Array): void {
  const { width, height } = ifd;
  const refuse = (what: string) => {
    throw new ImageFastError('decode-failed', `TIFF with ${what} is not supported`);
  };
  let compression = ifd.t259?.[0] ?? 1;
  if (!COMPRESSIONS.has(compression)) refuse(`compression ${compression}`);
  if (compression === 32946) compression = 8;
  // Without the tag a sample has one bit, and some writers give one value for all samples.
  const given = ifd.t258 ?? [1];
  const spp = Math.max(given.length, ifd.t277?.[0] ?? 1);
  if (spp > 64) refuse(`${spp} samples per pixel`);
  const bits = (ifd.t258 = Array.from({ length: spp }, (_, i) => given[i] ?? given[0]!));
  const bps = bits[0]!;
  if (bits.some((b) => b !== bps)) refuse('samples of different sizes');
  if (![1, 2, 4, 8, 16].includes(bps)) refuse(`${bps} bits per sample`);
  if (spp > 1 && bps < 8) refuse(`${bps} bits per sample in several samples`);
  const stride = Math.ceil((width * bps * spp) / 8);
  // What 16-bit RGBA takes at the largest size.
  if (height * stride > 8 * TIFF_MAX_PIXELS) refuse(`${spp} samples per pixel at that size`);
  // 4 means undefined, which TIFF 6.0 wants read like unsigned integers.
  if (ifd.t339?.some((f) => f !== 1 && f !== 4)) refuse('samples that are not unsigned integers');
  if (ifd.t284?.[0] === 2 && spp > 1) refuse('separate planes');
  // The tag means nothing for compressions other than LZW and Deflate.
  const predictor = compression === 5 || compression === 8 ? (ifd.t317?.[0] ?? 1) : 1;
  if (predictor !== 1 && !(predictor === 2 && bps >= 8)) refuse(`predictor ${predictor} for ${bps} bits`);
  ifd.t317 = [predictor];

  const photometric = ifd.t262?.[0] ?? 2;
  const jpeg = compression === 6 || compression === 7;
  if (photometric === 6 ? !jpeg : ![0, 1, 2, 3, 5].includes(photometric)) refuse(`photometric interpretation ${photometric}`);
  if ((photometric === 2 || photometric === 6) && spp < 3) refuse('fewer than three colour samples');
  if (photometric === 5 && (spp < 4 || bps < 8)) refuse('CMYK samples other than 8 or 16 bits');
  if ((compression === 3 || compression === 4) && bps !== 1) refuse(`fax data of ${bps} bits per sample`);
  if (jpeg && bps !== 8) refuse(`JPEG data of ${bps} bits per sample`);
  if (photometric === 3 && (spp !== 1 || bps > 8 || (ifd.t320?.length ?? 0) < 3 * (1 << bps))) refuse('an incomplete palette');
  // JPEG data becomes RGB.
  ifd.t262 = [photometric === 6 ? 2 : photometric];

  // Some writers list tiles under the tags for strips.
  const offsets = ifd.t273 ?? ifd.t324;
  if (!offsets) throw new ImageFastError('decode-failed', 'TIFF image data is missing');
  const tiled = ifd.t322 !== undefined;
  const tileWidth = tiled ? ifd.t322![0]! : width;
  // One strip holds the whole picture, whatever the tag says. Several may be said to have 4294967295 rows.
  const tileLength = tiled ? (ifd.t323?.[0] ?? 0) : Math.min((offsets.length > 1 && ifd.t278?.[0]) || height, height);
  const tiles = Math.ceil(width / tileWidth) * Math.ceil(height / tileLength);
  const row = Math.ceil((tileWidth * bps * spp) / 8);
  // Rows below the picture are not unpacked, but a JPEG is decoded whole.
  const work = tiles * row * (jpeg ? tileLength : Math.min(tileLength, height));
  if (tiled) {
    const most = Math.max(4 * height * stride, jpeg ? 2 ** 26 : 2 ** 28);
    // One tile at a time is held beside the picture, and its rows are copied one by one.
    const rows = Math.min(tileLength, height);
    if (!tileWidth || !tileLength || work > most || rows * row > 2 ** 30 || rows * tiles > 2 ** 25) refuse(`tiles of ${tileWidth} x ${tileLength}`);
    if (offsets.length < tiles) refuse('missing tiles');
  }
  let counts: number[];
  if (compression === 1) {
    // As long as the rows that it has in the picture, whatever the tag says.
    const across = Math.ceil(width / tileWidth);
    counts = offsets.map((o, i) => (o ? row * Math.max(0, Math.min(tileLength, height - Math.floor(i / across) * tileLength)) : 0));
    // A small file must not make a large picture.
    if (offsets.length < tiles || offsets.some((o, i) => counts[i]! > 0 && o + counts[i]! > bytes.length)) {
      throw new ImageFastError('decode-failed', 'TIFF image data is truncated');
    }
  } else {
    // Without counts a block reaches to the next one, and some writers give zeros when they do not know them.
    let claimed = ifd.t279 ?? ifd.t325 ?? [];
    if (!claimed.some((n) => n > 0)) claimed = [];
    const starts = [...new Set(offsets)].sort((a, b) => a - b);
    const next = new Map(starts.map((o, i) => [o, starts[i + 1] ?? bytes.length]));
    // Blocks at the same place share their data.
    const sizes = new Map<number, number>();
    offsets.forEach((o, i) => sizes.set(o, Math.max(sizes.get(o) ?? 0, Math.min(claimed[i] ?? next.get(o)! - o, bytes.length - o))));
    // Some writers give the sizes before packing. No more than the file is read, however often its blocks overlap.
    if (total([...sizes.values()]) > bytes.length) sizes.forEach((n, o) => sizes.set(o, Math.min(n, next.get(o)! - o)));
    counts = offsets.map((o, i) => (o && claimed[i] !== 0 ? sizes.get(o)! : 0));
  }
  const blocks = new Set(offsets).size;
  if (jpeg) {
    // Old-style JPEG data that is whole reads like that of new style.
    if (compression === 6 && offsets.some((o) => o && !(bytes[o] === 0xff && bytes[o + 1] === 0xd8))) refuse('old-style JPEG data in parts');
    const tables = compression === 7 ? (ifd.t347 ?? []) : [];
    // They are read again for every block.
    if (tables.length * blocks > 4 * bytes.length + 2 ** 22) refuse('JPEG tables of that size');
    // Their end marker may be missing, and something else may follow it.
    let end = 2;
    while (tables[end] === 0xff && tables[end + 1] !== 0xd9) end += tables[end + 1] === 0xff ? 1 : 2 + ((tables[end + 2]! << 8) | tables[end + 3]!);
    ifd.t347 = [0xff, 0xd8, ...(compression === 7 && photometric === 2 ? ADOBE_RGB : []), ...tables.slice(2, end)];
    compression = 7;
  }
  Object.assign(ifd, { t259: [compression], t273: offsets, t279: counts, t322: [tileWidth], t323: [tileLength], blocks });
}

/** Puts the strips or tiles in their places. */
function unpack(ifd: Ifd, bytes: Uint8Array): Uint8Array {
  const { width, height } = ifd;
  const tileWidth = ifd.t322![0]!;
  const tileLength = ifd.t323![0]!;
  const bits = ifd.t258![0]! * ifd.t258!.length;
  const stride = Math.ceil((width * bits) / 8);
  const row = Math.ceil((tileWidth * bits) / 8);
  const across = Math.ceil(width / tileWidth);
  const out = new Uint8Array(height * stride);
  const tile = across > 1 || row > stride ? new Uint8Array(row * Math.min(tileLength, height)) : undefined;
  // Fill order 2 stores the bits of every byte backwards. It means nothing for JPEG data.
  const backwards = ifd.t266?.[0] === 2 && ifd.t259![0] !== 7;
  const offsets = ifd.t273!;
  // In the order of their data, so that what blocks share is unpacked once. The first of them has the most rows.
  const order = offsets.map((_, i) => i).sort((a, b) => offsets[a]! - offsets[b]!);
  let before = 0;
  let ready = out;
  for (const i of order) {
    const at = offsets[i]!;
    const count = ifd.t279![i]!;
    const top = Math.floor(i / across) * tileLength;
    const rows = Math.min(tileLength, height - top);
    // Blocks that hold only zeros may have no place in the file (GDAL).
    if (!count || rows <= 0) continue;
    const place = tile ? tile.subarray(0, rows * row) : out.subarray(top * stride, (top + rows) * stride);
    if (at !== before) {
      tile?.fill(0);
      const data = bytes.subarray(at, at + count);
      UNPACK[ifd.t259![0]!]!(backwards ? data.map(turned) : data, place, ifd);
    } else if (!tile) place.set(ready.subarray(0, place.length));
    before = at;
    ready = place;
    if (!tile) continue;
    const left = Math.ceil(((i % across) * tileWidth * bits) / 8);
    for (let y = 0; y < rows; y++) out.set(place.subarray(y * row, y * row + Math.min(row, stride - left)), (top + y) * stride + left);
  }
  return out;
}

const total = (values: number[]) => values.reduce((sum, n) => sum + n, 0);

/** A byte with its bits in the other order. */
function turned(b: number): number {
  b = (b >> 4) | (b << 4);
  b = ((b & 0xcc) >> 2) | ((b & 0x33) << 2);
  return ((b & 0xaa) >> 1) | ((b & 0x55) << 1);
}

/** The rows of the JPEG may be shorter or longer than those of the block, and more or fewer. */
function jpeg(data: Uint8Array, out: Uint8Array, ifd: Ifd): void {
  const tables = ifd.t347!;
  let from = data[0] === 0xff && data[1] === 0xd8 ? 2 : 0;
  // UTIF takes fill bytes behind the start marker, but not behind tables.
  while (data[from] === 0xff && data[from + 1] === 0xff) from++;
  // Data without an end marker is read too.
  const file = new Uint8Array(tables.length + data.length - from + 2);
  file.set(tables);
  file.set(data.subarray(from), tables.length);
  file.set([0xff, 0xd9], file.length - 2);
  const spp = ifd.t258!.length;
  const row = ifd.t322![0]! * spp;
  // UTIF decodes a JPEG at the size it claims, whatever its place. Some writers give the last strip as many rows as the others,
  // also when it is the only one.
  if (jpegSamples(file, spp, ifd.blocks!) > Math.max(2 * row * ifd.t323![0]!, 2 ** 26)) {
    throw new ImageFastError('decode-failed', 'TIFF with damaged or oversized JPEG data');
  }
  const decoder = new UTIF.JpegDecoder();
  decoder.parse(file);
  const pixels = decoder.getData(decoder.width, decoder.height);
  const line = decoder.width * spp;
  for (let y = 0; y < decoder.height && y * row < out.length; y++) out.set(pixels.subarray(y * line, y * line + Math.min(line, row)), y * row);
}

/**
 * Width x height x components of a JPEG of `spp` components, one of `blocks`. Infinity for any other, when a segment in front of
 * the frame holds more or less than it says, because UTIF goes by the contents, and for what UTIF reads wrongly or for too long.
 */
function jpegSamples(data: Uint8Array, spp: number, blocks: number): number {
  const u16 = (i: number) => (data[i]! << 8) | data[i + 1]!;
  for (let at = 2, end = 0; at + 9 < data.length; at = end) {
    const marker = u16(at);
    end = at + 2 + u16(at + 2);
    if (marker >= 0xffc0 && marker <= 0xffc2) {
      const height = u16(at + 5);
      const width = u16(at + 7);
      // How often each component has a sample, 1 to 4 times across and down.
      const factors = Array.from({ length: spp }, (_, i) => data[at + 11 + 3 * i]!);
      const fine = data[at + 9] === spp && factors.every((f) => f >> 4 >= 1 && f >> 4 <= 4 && (f & 15) >= 1 && (f & 15) <= 4);
      // Every square of 8 x 8 samples takes a bit at least. UTIF goes over all of them for every component of every scan.
      const across = Math.ceil(width / 8);
      const squares = across * Math.ceil(height / 8);
      let scans = 0;
      for (let i = at; i + 4 < data.length; i++) if (data[i] === 0xff && data[i + 1] === 0xda) scans += data[i + 4]!;
      const slow = squares > 8 * (data.length - at) || scans * squares * blocks > 2 ** 27;
      // It has room for one square beside the picture. With more, as in 4 x 2 sampling, the row below is overwritten.
      const most = Math.max(...factors.map((f) => f >> 4));
      const wrong = factors.some((f) => (f & 15) > 1 && (f >> 4) * Math.ceil(across / most) - Math.ceil((across * (f >> 4)) / most) > 1);
      return (fine && !slow && !wrong && width * height * spp) || Infinity;
    }
    let to = at + 4;
    // 0xffff is a fill byte in front of a marker.
    if (marker === 0xffff) to = end = at + 1;
    else if (marker === 0xffdb) while (to < end) to += data[to]! >> 4 ? 129 : 65;
    else if (marker === 0xffc4) while (to < end) to += 17 + total([...data.subarray(to + 1, to + 17)]);
    else if (marker === 0xffdd) to += 2;
    else if (marker === 0xfffe || (marker >= 0xffe0 && marker <= 0xffef)) to = Math.max(to, end);
    if (to !== end) return Infinity;
  }
  return Infinity;
}

const FULL = Symbol('full');

/** Fills `out`, however much more the Deflate data holds: 1 MB of it can make 1 GB. */
function inflate(data: Uint8Array, out: Uint8Array): void {
  const stream = new pako.Inflate();
  let at = 0;
  stream.onData = (chunk) => {
    out.set(chunk.subarray(0, out.length - at), at);
    at += chunk.length;
    if (at >= out.length) throw FULL; // the only way to stop pako
  };
  try {
    stream.push(data, true);
  } catch (e) {
    if (e === FULL) return;
    throw e;
  }
  if (stream.err) throw new ImageFastError('decode-failed', 'TIFF with damaged Deflate data');
}

function packBits(data: Uint8Array, out: Uint8Array): void {
  for (let from = 0, at = 0; from < data.length && at < out.length;) {
    const n = data[from++]!;
    if (n < 128) for (const end = Math.min(at + n + 1, out.length); at < end;) out[at++] = data[from++]!;
    else if (n > 128) {
      out.fill(data[from++]!, at, at + 257 - n);
      at += 257 - n;
    }
  }
}

/** For every value of `bits` bits the code it starts with, as its meaning << 4 | its length, or 0 for a wrong one. */
function lookup(codes: Record<string, number>, bits: number): Uint16Array {
  const table = new Uint16Array(1 << bits);
  for (const [code, meaning] of Object.entries(codes)) {
    const at = parseInt(code, 2) << (bits - code.length);
    table.fill((meaning << 4) | code.length, at, at + (1 << (bits - code.length)));
  }
  return table;
}

/** The lengths of white and of black runs. */
const RUNS = UTIF.decode._lens.map((codes) => lookup(codes, 13));
const PASS = 7;
const HORIZONTAL = 8;
/** What a row does with a change of the row above: takes it over 3 pixels to the left (0) up to 3 to the right (6), or one of the two others. */
const MODES = lookup({ 1: 3, '011': 4, '000011': 5, '0000011': 6, '010': 2, '000010': 1, '0000010': 0, '0001': PASS, '001': HORIZONTAL }, 7);

/**
 * Fax data of Group 3 or 4, one bit per pixel. A row is held as the places where its colour changes, to black at even indexes.
 * Damaged rows keep their start as in libtiff, and in Group 4 the picture ends there.
 */
function fax(data: Uint8Array, out: Uint8Array, ifd: Ifd): void {
  const width = ifd.t322![0]!;
  const lines = ifd.t259![0] === 3;
  const mixed = ((ifd.t292?.[0] ?? 0) & 1) === 1;
  let bit = 0;
  const one = () => (data[bit >>> 3]! >> (7 - (bit++ & 7))) & 1;
  const next = (table: Uint16Array, bits: number) => {
    const i = bit >>> 3;
    const code = table[(((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!) >> (24 - (bit & 7) - bits)) & ((1 << bits) - 1)]!;
    bit += code & 15;
    return code ? code >> 4 : -1;
  };
  /** Goes behind the next end-of-line code: eleven zeros or more, and a one. */
  const endOfLine = () => {
    for (let zeros = 0; bit < 8 * data.length;) {
      if (!one()) zeros++;
      else if (zeros >= 11) return true;
      else zeros = 0;
    }
    return false;
  };
  let above: number[] = [];
  for (let row = 0; row < out.length; row += Math.ceil(width / 8)) {
    if (lines && !endOfLine()) return;
    const flat = lines && (!mixed || one() === 1);
    const here: number[] = [];
    let good = true;
    let x = -1; // left of the first pixel, where the row above can still have a change
    const run = () => {
      let [length, part] = [0, 0];
      do length += part = next(RUNS[here.length & 1]!, 13);
      while (part >= 64);
      good = part >= 0;
      if (good) here.push((x = Math.min(Math.max(x, 0) + length, width)));
    };
    for (let up = 0; good && x < width;) {
      if (flat) {
        run();
        continue;
      }
      const mode = next(MODES, 7);
      // The next change above that starts the other colour.
      up = (up & ~1) | (here.length & 1);
      while (up > 1 && above[up - 2]! > x) up -= 2;
      while (above[up]! <= x) up += 2;
      if (mode === PASS) x = above[up + 1] ?? width;
      else if (mode === HORIZONTAL) {
        run();
        if (good) run();
      } else {
        const to = (above[up] ?? width) + mode - 3;
        good = mode >= 0 && to >= Math.max(x, 0) && to <= width;
        if (good) here.push((x = to));
        else if (mode < 0) x = width; // an early end of the line, which keeps its colour
      }
    }
    // Behind a wrong code the row is white.
    if (!good && here.length & 1) here.push(x);
    for (let i = 0; i < here.length; i += 2) {
      for (let p = here[i]!; p < (here[i + 1] ?? width); p++) out[row + (p >> 3)]! |= 128 >> (p & 7);
    }
    if (!good && !lines) return;
    above = here;
  }
}

/** TIFF's LZW. Every string is a piece of what is already written, so its place and length are all there is to keep. */
function lzw(data: Uint8Array, out: Uint8Array): void {
  const places = new Uint32Array(4097);
  const lengths = new Uint32Array(4097);
  let bits = 9;
  let next = 258;
  let last = 0;
  let at = 0;
  for (let bit = 0; at < out.length;) {
    const i = Math.floor(bit / 8);
    if (i >= data.length) return;
    const code = (((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!) >> (24 - (bit % 8) - bits)) & ((1 << bits) - 1);
    bit += bits;
    if (code === 257) return;
    if (code === 256) {
      bits = 9;
      next = 258;
      last = 0;
      continue;
    }
    // The string before this one and the first byte of this one make a new string. They are neighbours in `out`.
    if (last && next < 4096) {
      places[next] = at - last;
      lengths[next++] = last + 1;
    }
    if (code < 256) {
      out[at] = code;
      last = 1;
    } else {
      if (code >= next) throw new ImageFastError('decode-failed', 'TIFF with damaged LZW data');
      last = lengths[code]!;
      for (let j = 0, from = places[code]!; j < last; j++) out[at + j] = out[from + j]!;
    }
    at += last;
    // The codes grow one string early.
    if (next + 1 === 1 << bits && bits < 12) bits++;
  }
}

function swapBytes(data: Uint8Array): void {
  for (let i = 1; i < data.length; i += 2) {
    const high = data[i - 1]!;
    data[i - 1] = data[i]!;
    data[i] = high;
  }
}

/** Undoes horizontal prediction: each sample is stored as the difference to its left neighbour in the tile. */
function addLeft(ifd: Ifd): void {
  const data = ifd.data!;
  const tile = ifd.t322![0]!;
  const samples = ifd.t258![0] === 16 ? new Uint16Array(data.buffer, 0, data.length >> 1) : data;
  const spp = ifd.t258!.length;
  const row = ifd.width * spp;
  for (let start = 0; start < samples.length; start += row) {
    for (let left = start; left < start + row; left += tile * spp) {
      const end = Math.min(left + tile * spp, start + row);
      for (let i = left + spp; i < end; i++) samples[i]! += samples[i - spp]!;
    }
  }
}

/** One sample of a packed row, as its raw value; a 16-bit sample gives its high byte. */
function sample(data: Uint8Array, row: number, index: number, bps: number): number {
  if (bps === 8) return data[row + index]!;
  if (bps === 16) return data[row + 2 * index + 1]!;
  const bit = index * bps;
  return (data[row + (bit >> 3)]! >> (8 - bps - (bit & 7))) & ((1 << bps) - 1);
}

/**
 * 8-bit RGBA from the unpacked samples. Follows TIFF 6.0: WhiteIsZero inverts, a palette indexes
 * its colour map, CMYK is ink, and of the extra samples only an alpha (type 1 or 2) counts, or the fourth sample of RGB
 * without the tag, which some writers forget. Associated alpha is divided out. 16-bit samples keep their high byte.
 */
export function tiffRgba(ifd: Ifd): Uint8ClampedArray<ArrayBuffer> {
  const w = ifd.width;
  const h = ifd.height;
  const data = ifd.data!;
  const bps = ifd.t258![0]!;
  const spp = ifd.t258!.length;
  const photometric = ifd.t262?.[0] ?? 2;
  const colours = photometric === 2 ? 3 : photometric === 5 ? 4 : 1;
  const extra = ifd.t338 ?? (photometric === 2 && spp === 4 ? [2] : []);
  const at = extra.findIndex((v) => v === 1 || v === 2);
  const alpha = at >= 0 && colours + at < spp ? colours + at : -1;
  const associated = alpha >= 0 && extra[at] === 1;
  const scale = bps < 8 ? 255 / ((1 << bps) - 1) : 1;
  const invert = photometric === 0;
  const stride = Math.ceil((w * bps * spp) / 8);
  const levels = 1 << bps;
  const map = ifd.t320 ?? [];
  // Some writers give palettes of 8 bits per channel.
  const narrow = map.every((v) => v < 256) ? 0 : 8;
  const out = new Uint8ClampedArray(w * h * 4);
  if (bps === 8 && photometric === 2 && alpha < 0) {
    for (let y = 0, o = 0; y < h; y++) {
      for (let x = 0, s = y * stride; x < w; x++, o += 4, s += spp) {
        out[o] = data[s]!;
        out[o + 1] = data[s + 1]!;
        out[o + 2] = data[s + 2]!;
        out[o + 3] = 255;
      }
    }
    return out;
  }
  for (let y = 0; y < h; y++) {
    const row = y * stride;
    for (let x = 0, o = y * w * 4; x < w; x++, o += 4) {
      const s = x * spp;
      let r: number;
      let g: number;
      let b: number;
      if (photometric === 3) {
        const i = sample(data, row, x, bps);
        r = map[i]! >> narrow;
        g = map[levels + i]! >> narrow;
        b = map[2 * levels + i]! >> narrow;
      } else if (photometric === 5) {
        const k = 255 - sample(data, row, s + 3, bps);
        r = Math.round(((255 - sample(data, row, s, bps)) * k) / 255);
        g = Math.round(((255 - sample(data, row, s + 1, bps)) * k) / 255);
        b = Math.round(((255 - sample(data, row, s + 2, bps)) * k) / 255);
      } else {
        r = sample(data, row, s, bps) * scale;
        g = colours === 3 ? sample(data, row, s + 1, bps) * scale : r;
        b = colours === 3 ? sample(data, row, s + 2, bps) * scale : r;
        if (invert) {
          r = 255 - r;
          g = 255 - g;
          b = 255 - b;
        }
      }
      const a = alpha < 0 ? 255 : sample(data, row, s + alpha, bps) * scale;
      if (associated) {
        r = a === 0 ? 0 : (r * 255) / a;
        g = a === 0 ? 0 : (g * 255) / a;
        b = a === 0 ? 0 : (b * 255) / a;
      }
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = a;
    }
  }
  return out;
}

export const tiffDecoder: Decoder = {
  decode: async (file, opts) => {
    const { width, height, orientation, rgba } = decodeTiff(await file.arrayBuffer());
    const swap = orientation >= 5;
    // Fitted once, in the oriented picture. The pixels are stored unrotated, so the target's axes are swapped back.
    const fit = fitSize(swap ? height : width, swap ? width : height, opts);
    const target = swap ? { width: fit.height, height: fit.width } : fit;
    const bitmap = await orientBitmap(await bitmapFromRgba(rgba, width, height, target, opts.resampling), orientation);
    return { bitmap, width: swap ? height : width, height: swap ? width : height };
  },
};
