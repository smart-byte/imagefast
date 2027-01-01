import type { Size } from './plugin.js';

export type ProbedFormat = 'jpeg' | 'png' | 'gif' | 'webp' | 'tiff' | 'heic' | 'avif' | 'jxl' | 'bmp' | 'psd';

export interface Probed extends Size {
  format: ProbedFormat;
}

/** Oriented width, height and format from a file's first bytes, without decoding. Null for an unknown format or a header that is not in `bytes`. */
export function probeDimensions(bytes: Uint8Array): Probed | null {
  const probed = probeHeader(bytes);
  return probed && probed.width > 0 && probed.height > 0 ? probed : null;
}

function probeHeader(bytes: Uint8Array): Probed | null {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u8 = (i: number) => bytes[i]!;
  const ascii = (i: number, n: number) => String.fromCharCode(...bytes.subarray(i, i + n));
  if (bytes.length < 16) return null;

  if (ascii(1, 3) === 'PNG' && u8(0) === 0x89 && ascii(12, 4) === 'IHDR' && bytes.length >= 24) {
    const o = pngOrientation(bytes, dv);
    return o === undefined ? null : oriented('png', dv.getUint32(16), dv.getUint32(20), o);
  }
  if (ascii(0, 4) === 'GIF8') {
    return { format: 'gif', width: dv.getUint16(6, true), height: dv.getUint16(8, true) };
  }
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
    const chunk = ascii(12, 4);
    if (chunk === 'VP8 ' && bytes.length >= 30) {
      return { format: 'webp', width: dv.getUint16(26, true) & 0x3fff, height: dv.getUint16(28, true) & 0x3fff };
    }
    if (chunk === 'VP8L' && bytes.length >= 25) {
      const b = dv.getUint32(21, true);
      return { format: 'webp', width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8X' && bytes.length >= 30) {
      const w = u8(24) | (u8(25) << 8) | (u8(26) << 16);
      const h = u8(27) | (u8(28) << 8) | (u8(29) << 16);
      return { format: 'webp', width: w + 1, height: h + 1 };
    }
    return null;
  }
  if (u8(0) === 0xff && u8(1) === 0xd8) return probeJpeg(bytes, dv);
  if (isPsd(bytes) && bytes.length >= 26) {
    return { format: 'psd', width: dv.getUint32(18), height: dv.getUint32(14) };
  }
  if (bytes.length >= 26 && ascii(0, 2) === 'BM' && BMP_HEADERS.has(dv.getUint32(14, true))) {
    const core = dv.getUint32(14, true) === 12; // OS/2 BITMAPCOREHEADER: 16-bit sizes
    const height = core ? dv.getUint16(20, true) : Math.abs(dv.getInt32(22, true)); // negative = stored top-down
    return { format: 'bmp', width: core ? dv.getUint16(18, true) : dv.getInt32(18, true), height };
  }
  if ((u8(0) === 0xff && u8(1) === 0x0a) || ascii(4, 8) === 'JXL \r\n\x87\n') return probeJxl(bytes, dv);
  const tiff = tiffHeader(bytes);
  if (tiff) return parseTiffIfd(bytes, tiff.ifd, tiff.le);
  const brands = ftypBrands(bytes);
  if (brands?.some(isAvifBrand)) return probeIsobmff(bytes, dv, 'avif');
  if (isHeic(bytes)) return probeIsobmff(bytes, dv, 'heic');
  return null;
}

/** Swaps width and height for the EXIF orientations 5 to 8 (a rotation of 90 or 270 degrees). */
function oriented(format: ProbedFormat, width: number, height: number, orientation: number): Probed {
  const swap = orientation >= 5 && orientation <= 8;
  return { format, width: swap ? height : width, height: swap ? width : height };
}

/**
 * EXIF orientation of a PNG, from the eXIf chunk that comes before the image data. Undefined when the chunks run out
 * of `bytes` before that point, so the caller can read more.
 */
function pngOrientation(bytes: Uint8Array, dv: DataView): number | undefined {
  for (let pos = 8; pos + 8 <= bytes.length; pos += 12 + dv.getUint32(pos)) {
    const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
    if (type === 'IDAT') return 1;
    if (type === 'eXIf') {
      const end = pos + 8 + dv.getUint32(pos);
      return end > bytes.length ? undefined : (exifOrientation(dv, pos + 8, end)?.value ?? 1);
    }
  }
  return undefined;
}

/** BMP info header sizes (core, V1 to V5). */
const BMP_HEADERS = new Set([12, 40, 52, 56, 64, 108, 124]);

const PNG_METADATA = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt']);

/**
 * Whether an image carries metadata that a re-encode would drop: EXIF or XMP (JPEG APP1, PNG eXIf/text chunks, WebP
 * EXIF/XMP chunks) or IPTC (JPEG APP13). JFIF headers and ICC profiles do not count. False for other formats.
 */
export function hasMetadata(bytes: Uint8Array): boolean {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (i: number) => String.fromCharCode(...bytes.subarray(i, i + 4));
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let pos = 2;
    while (pos + 4 <= bytes.length && bytes[pos] === 0xff) {
      const marker = bytes[pos + 1]!;
      if (marker === 0xff)
        pos++; // fill byte
      else if (marker === 0xd9)
        return false; // EOI
      else if (marker === 0xda)
        pos = nextMarker(bytes, pos + 2 + dv.getUint16(pos + 2)); // SOS: scan data, then maybe more segments
      else if (marker === 0xe1 || marker === 0xed) return true;
      else pos += 2 + dv.getUint16(pos + 2);
    }
    return false;
  }
  if (bytes[0] === 0x89 && tag(1).startsWith('PNG')) {
    for (let pos = 8; pos + 8 <= bytes.length; pos += 12 + dv.getUint32(pos)) if (PNG_METADATA.has(tag(pos + 4))) return true;
    return false;
  }
  if (tag(0) === 'RIFF' && tag(8) === 'WEBP') {
    // Chunks are padded to even sizes. Plain arithmetic: `& ~1` would turn a forged 4 GB size negative and never advance.
    for (let pos = 12, size = 0; pos + 8 <= bytes.length; pos += 8 + size + (size & 1)) {
      if (tag(pos) === 'EXIF' || tag(pos) === 'XMP ') return true;
      size = dv.getUint32(pos + 4, true);
    }
  }
  return false;
}

/** Position of the next marker at or after `pos`, past entropy-coded data (stuffed `FF 00` bytes and restart markers). */
function nextMarker(bytes: Uint8Array, pos: number): number {
  while (pos + 1 < bytes.length && !(bytes[pos] === 0xff && bytes[pos + 1] !== 0 && (bytes[pos + 1]! & 0xf8) !== 0xd0)) pos++;
  return pos;
}

/** Photoshop document magic (`8BPS`). */
export function isPsd(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x38 && bytes[1] === 0x42 && bytes[2] === 0x50 && bytes[3] === 0x53;
}

/** Byte order and IFD0 offset of a TIFF (also the base of NEF/CR2/DNG). */
export function tiffHeader(bytes: Uint8Array): { le: boolean; ifd: number } | null {
  if (bytes.length < 8) return null;
  const le = bytes[0] === 0x49 && bytes[1] === 0x49;
  const be = bytes[0] === 0x4d && bytes[1] === 0x4d;
  if (!le && !be) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint16(2, le) !== 42) return null;
  return { le, ifd: dv.getUint32(4, le) };
}

/**
 * Reads ImageWidth/ImageLength/Orientation from the IFD at `ifd` (relative to `bytes`). Big TIFFs keep
 * IFD0 at the end of the file, so callers may pass a slice taken at `tiffHeader().ifd` with `ifd = 0`.
 */
export function parseTiffIfd(bytes: Uint8Array, ifd: number, le: boolean): Probed | null {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (ifd + 2 > bytes.length) return null;
  const count = dv.getUint16(ifd, le);
  let width = 0;
  let height = 0;
  let orientation = 1;
  for (let i = 0; i < count; i++) {
    const e = ifd + 2 + i * 12;
    if (e + 12 > bytes.length) return null;
    const tag = dv.getUint16(e, le);
    const type = dv.getUint16(e + 2, le);
    const value = type === 3 ? dv.getUint16(e + 8, le) : dv.getUint32(e + 8, le);
    if (tag === 256) width = value;
    else if (tag === 257) height = value;
    else if (tag === 274) orientation = value;
  }
  if (!width || !height) return null;
  const swap = orientation >= 5 && orientation <= 8;
  return { format: 'tiff', width: swap ? height : width, height: swap ? width : height };
}

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1']);
const isAvifBrand = (b: string) => b.startsWith('avif') || b === 'avis';

/** Major and compatible brands of a leading `ftyp` box, or null when there is none. */
function ftypBrands(bytes: Uint8Array): string[] | null {
  if (bytes.length < 16 || String.fromCharCode(...bytes.subarray(4, 8)) !== 'ftyp') return null;
  const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  const brands: string[] = [];
  for (let o = 8; o + 4 <= Math.min(size, bytes.length); o += 4) {
    if (o === 12) continue; // minor version
    brands.push(String.fromCharCode(...bytes.subarray(o, o + 4)));
  }
  return brands;
}

/** ISO-BMFF with a HEIF brand (and not AVIF, which browsers decode natively). */
export function isHeic(bytes: Uint8Array): boolean {
  const brands = ftypBrands(bytes);
  return !!brands && !brands.some(isAvifBrand) && brands.some((b) => HEIC_BRANDS.has(b));
}

/** One child of an `ipco` box: its type, and the pixel size or rotation where it has one. */
type IsobmffProperty = { type: string; size?: Size; turns?: number };

/**
 * Size of the primary item (`pitm`): its `ispe` box, swapped for `irot` 90°/270°. Null when the primary item has no
 * size of its own, or has a clean aperture (`clap`) to crop to, so the caller decodes the file instead.
 */
function probeIsobmff(bytes: Uint8Array, dv: DataView, format: 'heic' | 'avif'): Probed | null {
  let primary = -1;
  const props: IsobmffProperty[] = [];
  const links = new Map<number, number[]>(); // item ID -> 1-based property indexes (`ipma`)
  const walk = (start: number, end: number, depth: number, inIpco = false) => {
    if (depth > 4) return; // meta > iprp > ipco is the deepest that matters; the limit keeps hostile nesting off the stack
    let pos = start;
    while (pos + 8 <= end) {
      let size = dv.getUint32(pos);
      const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
      let head = 8;
      if (size === 1) {
        if (pos + 16 > end) return;
        size = Number(dv.getBigUint64(pos + 8));
        head = 16;
      } else if (size === 0) size = end - pos; // box extends to the end
      if (size < head) return;
      const boxEnd = Math.min(pos + size, end);
      const body = pos + head;
      if (inIpco) props.push(isobmffProperty(bytes, dv, type, body, boxEnd));
      else if (type === 'meta')
        walk(body + 4, boxEnd, depth + 1); // full box
      else if (type === 'iprp') walk(body, boxEnd, depth + 1);
      else if (type === 'ipco') walk(body, boxEnd, depth + 1, true);
      else if (type === 'pitm' && body + 4 <= boxEnd) {
        const wide = bytes[body] !== 0; // version 1 has 32-bit item IDs
        if (body + (wide ? 8 : 6) <= boxEnd) primary = wide ? dv.getUint32(body + 4) : dv.getUint16(body + 4);
      } else if (type === 'ipma') readIpma(bytes, dv, body, boxEnd, links);
      pos = boxEnd;
    }
  };
  walk(0, bytes.length, 0);
  const own = links.get(primary) ?? [];
  let size: Size | undefined;
  let turns = 0;
  for (const index of own) {
    const p = props[index - 1];
    if (p?.type === 'clap') return null;
    if (p?.type === 'ispe' && !size) size = p.size;
    if (p?.type === 'irot') turns = p.turns!;
  }
  if (!size) return null;
  const swap = turns === 1 || turns === 3;
  return { format, width: swap ? size.height : size.width, height: swap ? size.width : size.height };
}

/** The fields of one `ipco` child that the probe reads. */
function isobmffProperty(bytes: Uint8Array, dv: DataView, type: string, at: number, end: number): IsobmffProperty {
  if (type === 'ispe' && at + 12 <= end) return { type, size: { width: dv.getUint32(at + 4), height: dv.getUint32(at + 8) } };
  if (type === 'irot' && at + 1 <= end) return { type, turns: bytes[at]! & 3 };
  return { type };
}

/** Reads `ipma`: which property indexes belong to each item, as far as the box goes. */
function readIpma(bytes: Uint8Array, dv: DataView, at: number, end: number, links: Map<number, number[]>): void {
  if (at + 8 > end) return;
  const version = bytes[at]!;
  const wide = (bytes[at + 3]! & 1) === 1; // flags: 15-bit property indexes
  const idSize = version < 1 ? 2 : 4;
  let p = at + 8; // version and flags, entry_count
  for (let i = dv.getUint32(at + 4); i > 0 && p + idSize + 1 <= end; i--) {
    const item = idSize === 2 ? dv.getUint16(p) : dv.getUint32(p);
    const count = bytes[p + idSize]!;
    p += idSize + 1;
    const list = links.get(item) ?? [];
    for (let j = 0; j < count && p + (wide ? 2 : 1) <= end; j++) {
      list.push(wide ? dv.getUint16(p) & 0x7fff : bytes[p]! & 0x7f);
      p += wide ? 2 : 1;
    }
    links.set(item, list);
  }
}

/** SizeHeader aspect ratios (index = the 3-bit `ratio` field), as numerator/denominator. */
const JXL_RATIOS = [null, [1, 1], [12, 10], [4, 3], [3, 2], [16, 9], [5, 4], [2, 1]] as const;

/** SizeHeader and orientation of a JPEG XL codestream (ISO/IEC 18181-1), bare or inside the ISO-BMFF container. */
function probeJxl(bytes: Uint8Array, dv: DataView): Probed | null {
  let start = 0;
  let limit = bytes.length; // end of the box the header starts in: a jxlp box is one piece of the codestream
  if (bytes[0] !== 0xff) {
    // Container: the codestream sits in a jxlc box, or is split over jxlp boxes that start with a 4-byte index.
    start = -1;
    for (let pos = 0; pos + 8 <= bytes.length && start < 0;) {
      const size = dv.getUint32(pos);
      const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
      const boxEnd = Math.min(size ? pos + size : bytes.length, bytes.length);
      if (type === 'jxlc') [start, limit] = [pos + 8, boxEnd];
      else if (type === 'jxlp') [start, limit] = [pos + 12, boxEnd];
      else if (size < 8) return null;
      else pos += size;
    }
    if (start < 0 || bytes[start] !== 0xff || bytes[start + 1] !== 0x0a) return null;
  }
  let bit = (start + 2) * 8;
  const read = (n: number) => {
    let v = 0;
    for (let i = 0; i < n; i++, bit++) v |= ((bytes[bit >> 3]! >> (bit & 7)) & 1) << i;
    return v;
  };
  const u32 = () => read([9, 13, 18, 30][read(2)]!) + 1;
  const small = read(1);
  const height = small ? (read(5) + 1) * 8 : u32();
  const ratio = JXL_RATIOS[read(3)];
  const width = ratio ? Math.floor((height * ratio[0]) / ratio[1]) : small ? (read(5) + 1) * 8 : u32();
  const orientation = !read(1) /* all_default */ && read(1) /* extra_fields */ ? read(3) + 1 : 1;
  if (bit > limit * 8) return null; // truncated, or split over boxes
  const swap = orientation > 4;
  return { format: 'jxl', width: swap ? height : width, height: swap ? width : height };
}

const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

/** An EXIF orientation tag found in a JPEG, with what it takes to overwrite it. */
interface ExifOrientationTag {
  value: number;
  /** Byte offset of the tag's 16-bit value within the JPEG. */
  offset: number;
  le: boolean;
}

/** Walks JPEG marker segments until SOF, collecting the EXIF orientation on the way. Null when not a JPEG. */
function scanJpeg(bytes: Uint8Array, dv: DataView): { sof: Size | null; orientation: ExifOrientationTag | null } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let pos = 2;
  let orientation: ExifOrientationTag | null = null;
  let exifSeen = false;
  while (pos + 4 <= bytes.length) {
    if (bytes[pos] !== 0xff) break;
    const marker = bytes[pos + 1]!;
    if (marker === 0xff) {
      pos++;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) break; // EOI / SOS before any SOF
    const len = dv.getUint16(pos + 2);
    if (SOF.has(marker)) {
      if (pos + 9 > bytes.length) break;
      return { sof: { width: dv.getUint16(pos + 7), height: dv.getUint16(pos + 5) }, orientation };
    }
    if (marker === 0xe1 && !exifSeen && String.fromCharCode(...bytes.subarray(pos + 4, pos + 10)) === 'Exif\0\0') {
      // Chromium orients by the first Exif APP1 only, even when that one has no orientation tag.
      exifSeen = true;
      orientation = exifOrientation(dv, pos + 10, Math.min(bytes.length, pos + 2 + len));
    }
    pos += 2 + len;
  }
  return { sof: null, orientation };
}

function probeJpeg(bytes: Uint8Array, dv: DataView): Probed | null {
  const j = scanJpeg(bytes, dv);
  if (!j?.sof) return null;
  const o = j.orientation?.value;
  const swap = o != null && o >= 5 && o <= 8;
  return { format: 'jpeg', width: swap ? j.sof.height : j.sof.width, height: swap ? j.sof.width : j.sof.height };
}

/** EXIF orientation (1-8) of a JPEG, or null when the file carries no orientation tag. */
export function jpegOrientation(bytes: Uint8Array): number | null {
  return scanJpeg(bytes, new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength))?.orientation?.value ?? null;
}

/**
 * APP1 marker, segment length (34), "Exif\0\0", a little-endian TIFF header pointing at IFD0, and an IFD0 holding
 * one Orientation entry (tag 0x0112, SHORT, count 1). 36 bytes, the smallest thing that states an orientation.
 */
const EXIF_APP1 = new Uint8Array([
  0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x12, 0x01, 0x03, 0x00, 0x01, 0x00,
  0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
]);
/** Where the orientation value sits inside `EXIF_APP1` (little endian). */
const EXIF_APP1_VALUE = 28;

/**
 * A copy of `bytes` that displays with EXIF `orientation` (1-8): an existing Orientation tag is overwritten,
 * otherwise a minimal Exif APP1 segment is inserted after SOI. The compressed pixels are copied verbatim, so
 * this costs no decode, no re-encode and no generation loss. Null when `bytes` is not a JPEG.
 */
export function orientJpeg(bytes: Uint8Array, orientation: number): Uint8Array<ArrayBuffer> | null {
  const scan = scanJpeg(bytes, new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  if (!scan) return null;
  const tag = scan.orientation;
  const out = new Uint8Array(bytes.length + (tag ? 0 : EXIF_APP1.length));
  if (tag) {
    out.set(bytes);
    new DataView(out.buffer).setUint16(tag.offset, orientation, tag.le);
    return out;
  }
  out.set(bytes.subarray(0, 2)); // SOI
  out.set(EXIF_APP1, 2);
  out.set(bytes.subarray(2), 2 + EXIF_APP1.length);
  new DataView(out.buffer).setUint16(2 + EXIF_APP1_VALUE, orientation, true);
  return out;
}

/** Parses the TIFF header at `start` for IFD0 tag 0x0112. */
function exifOrientation(dv: DataView, start: number, end: number): ExifOrientationTag | null {
  if (start + 8 > end) return null;
  const le = dv.getUint16(start) === 0x4949;
  if (dv.getUint16(start + 2, le) !== 0x2a) return null;
  const ifd = start + dv.getUint32(start + 4, le);
  if (ifd + 2 > end) return null;
  const count = dv.getUint16(ifd, le);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > end) return null;
    if (dv.getUint16(entry, le) === 0x0112) return { value: dv.getUint16(entry + 8, le), offset: entry + 8, le };
  }
  return null;
}
