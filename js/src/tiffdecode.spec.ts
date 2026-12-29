import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import UTIF from 'utif';
import { decodeTiff, tiffDecoder } from './tiffdecode';
import { tiffHeader } from './probe';

/**
 * A TIFF with one IFD. `tags` maps tag numbers to values (LONG), `blocks` are the strips or tiles in order; their
 * offsets and byte counts are written here. An empty block has no place in the file, and one that comes again shares its place.
 */
function tiffFile(tags: Record<number, number[]>, blocks: number[][], tiled = false, le = true): ArrayBuffer {
  const offsetTag = tiled ? 324 : 273;
  const countTag = tiled ? 325 : 279;
  const values: Record<number, number[]> = { [countTag]: blocks.map((b) => b.length), ...tags };
  const tagList = [...Object.keys(values).map(Number), offsetTag].sort((a, b) => a - b);
  const length = (tag: number) => (tag === offsetTag ? blocks.length : values[tag]!.length);
  const ifdEnd = 10 + 12 * tagList.length + 4;
  const pixels = ifdEnd + tagList.reduce((sum, t) => sum + (length(t) > 1 ? 4 * length(t) : 0), 0);
  const places = new Map<number[], number>();
  let at = pixels;
  for (const b of blocks) {
    if (places.has(b)) continue;
    places.set(b, b.length ? at : 0);
    at += b.length;
  }
  values[offsetTag] = blocks.map((b) => places.get(b)!);
  const out = new Uint8Array(at);
  const dv = new DataView(out.buffer);
  out.set(le ? [0x49, 0x49, 42, 0, 8, 0, 0, 0] : [0x4d, 0x4d, 0, 42, 0, 0, 0, 8]);
  dv.setUint16(8, tagList.length, le);
  let extra = ifdEnd;
  tagList.forEach((tag, i) => {
    const entry = 10 + 12 * i;
    const v = values[tag]!;
    dv.setUint16(entry, tag, le);
    dv.setUint16(entry + 2, 4, le);
    dv.setUint32(entry + 4, v.length, le);
    if (v.length > 1) {
      dv.setUint32(entry + 8, extra, le);
      v.forEach((x, j) => dv.setUint32(extra + 4 * j, x, le));
      extra += 4 * v.length;
    } else dv.setUint32(entry + 8, v[0] ?? 0, le);
  });
  for (const [b, place] of places) out.set(b, place);
  return out.buffer;
}

/**
 * A little-endian TIFF whose IFD0 has the given entries (`['at', k]` points k bytes into `data`, which follows the IFD).
 */
function rawTiff(entries: [number, number, number, number | ['at', number]][], data: number[]): ArrayBuffer {
  const dataAt = 8 + 2 + 12 * entries.length + 4;
  const out = new Uint8Array(dataAt + data.length);
  const dv = new DataView(out.buffer);
  out.set([0x49, 0x49, 42, 0, 8, 0, 0, 0]);
  dv.setUint16(8, entries.length, true);
  entries.forEach(([tag, type, count, value], i) => {
    const e = 10 + 12 * i;
    const v = typeof value === 'number' ? value : dataAt + value[1];
    dv.setUint16(e, tag, true);
    dv.setUint16(e + 2, type, true);
    dv.setUint32(e + 4, count, true);
    if (type === 3 && count === 1) dv.setUint16(e + 8, v, true);
    else dv.setUint32(e + 8, v, true);
  });
  out.set(data, dataAt);
  return out.buffer;
}

/** 16-bit little-endian samples. */
const u16le = (values: number[]) => values.flatMap((v) => [v & 0xff, v >> 8]);

/** A run of one byte as TIFF's LZW, with codes below `codes`: most writers clear the table before 12 bits are used up. */
function lzwRun(value: number, count: number, end = true, codes = 4094): number[] {
  const out: number[] = [];
  let pending = 0;
  let held = 0;
  let width = 9;
  const put = (code: number) => {
    pending = (pending << width) | code;
    for (held += width; held >= 8; held -= 8) out.push((pending >> (held - 8)) & 255);
    pending &= (1 << held) - 1;
  };
  for (let left = count; left > 0;) {
    put(256);
    width = 9;
    // The strings of a run get one byte longer each time: `value`, then the codes from 258 on.
    for (let next = 257; next < codes && left > 0; next++) {
      const length = Math.min(next - 256, left);
      put(length === 1 ? value : 256 + length);
      left -= length;
      if (next + 2 === 1 << width && width < 12) width++;
    }
  }
  if (end) put(257);
  if (held) out.push((pending << (8 - held)) & 255);
  return out;
}

/** 8 x 8 pixels of one colour, whose three components are red, green and blue without a marker that says so. */
const RGB_JPEG =
  '/9j/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/wAARCAAIAAgDAREAAhEAAxEA/8QAFQABAQAAAAAAAAAAAAAAAAAACAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIAAwAAPwBgJoF7/9k=';

/** That JPEG with another size in its header. */
const jpegOf = (width: number, height: number) => {
  const jpeg = [...Buffer.from(RGB_JPEG, 'base64')];
  const size = jpeg.findIndex((b, i) => b === 0xff && jpeg[i + 1] === 0xc0) + 5;
  jpeg.splice(size, 4, height >> 8, height & 255, width >> 8, width & 255);
  return jpeg;
};

/** Zeros and ones as bytes, filled up with zeros. */
const bitsOf = (bits: string) => bits.match(/.{1,8}/g)!.map((b) => parseInt(b.padEnd(8, '0'), 2));

/** The base tags of an image `w` x `h` with `bps` bits per sample, `spp` samples per pixel and photometric `photo`. */
const base = (w: number, h: number, bps: number[], photo: number, extra: number[] = []): Record<number, number[]> =>
  extra.length ? { 256: [w], 257: [h], 258: bps, 262: [photo], 338: extra } : { 256: [w], 257: [h], 258: bps, 262: [photo] };

describe('tiffDecoder', () => {
  const box = { width: 100, quality: 0.8 };

  it('refuses a header that claims more pixels than a canvas can hold, before anything is allocated for them', async () => {
    const bytes = new Uint8Array(UTIF.encodeImage(new Uint8Array(16).fill(200), 2, 2));
    const dv = new DataView(bytes.buffer);
    const { ifd, le } = tiffHeader(bytes)!;
    for (let i = 0; i < dv.getUint16(ifd, le); i++) {
      const entry = ifd + 2 + i * 12;
      const tag = dv.getUint16(entry, le);
      if (tag !== 256 && tag !== 257) continue;
      if (dv.getUint16(entry + 2, le) === 3) dv.setUint16(entry + 8, 60000, le);
      else dv.setUint32(entry + 8, 60000, le);
    }
    await expect(tiffDecoder.decode(new Blob([bytes]), box)).rejects.toMatchObject({
      code: 'decode-failed',
      message: expect.stringContaining('60000'),
    });
  });

  it('rejects a TIFF without an image with decode-failed instead of a TypeError from the decoder', async () => {
    const empty = new Blob([new Uint8Array([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0])]);
    await expect(tiffDecoder.decode(empty, box)).rejects.toMatchObject({ code: 'decode-failed' });
  });
});

describe('decodeTiff', () => {
  it('reads 8-bit RGB as opaque pixels', () => {
    const r = decodeTiff(tiffFile(base(2, 1, [8, 8, 8], 2), [[1, 2, 3, 4, 5, 6]]));
    expect([...r.rgba]).toEqual([1, 2, 3, 255, 4, 5, 6, 255]);
  });

  it('reads RGB with associated alpha as straight alpha', () => {
    const r = decodeTiff(tiffFile(base(2, 1, [8, 8, 8, 8], 2, [1]), [[128, 0, 0, 128, 0, 0, 0, 0]]));
    expect([...r.rgba]).toEqual([255, 0, 0, 128, 0, 0, 0, 0]);
  });

  it('keeps unassociated alpha as it is', () => {
    const r = decodeTiff(tiffFile(base(1, 1, [8, 8, 8, 8], 2, [2]), [[128, 0, 0, 128]]));
    expect([...r.rgba]).toEqual([128, 0, 0, 128]);
  });

  it('treats an extra sample without a meaning as padding, not as alpha', () => {
    const r = decodeTiff(tiffFile(base(1, 1, [8, 8, 8, 8], 2, [0]), [[1, 2, 3, 0]]));
    expect([...r.rgba]).toEqual([1, 2, 3, 255]);
  });

  it('takes the fourth sample of RGB as alpha when the tag for extra samples is missing', () => {
    const r = decodeTiff(tiffFile(base(1, 1, [8, 8, 8, 8], 2), [[1, 2, 3, 7]]));
    expect([...r.rgba]).toEqual([1, 2, 3, 7]);
  });

  it('reads one bit per sample when the file does not say how many there are', () => {
    const r = decodeTiff(tiffFile({ 256: [2], 257: [1], 262: [0] }, [[0b01000000]]));
    expect([...r.rgba]).toEqual([255, 255, 255, 255, 0, 0, 0, 255]);
  });

  it('takes one value of bits for all samples of a pixel', () => {
    const r = decodeTiff(tiffFile({ ...base(1, 1, [8], 2), 277: [3] }, [[1, 2, 3]]));
    expect([...r.rgba]).toEqual([1, 2, 3, 255]);
  });

  it('reads samples of undefined format like unsigned integers, and refuses signed ones', () => {
    const file = (format: number) => tiffFile({ ...base(1, 1, [8], 1), 339: [format] }, [[200]]);
    expect(decodeTiff(file(4)).rgba[0]).toBe(200);
    expect(() => decodeTiff(file(2))).toThrow(/unsigned/);
  });

  it('reads gray with alpha as two samples per pixel', () => {
    const r = decodeTiff(tiffFile(base(2, 1, [8, 8], 1, [2]), [[40, 0, 30, 128]]));
    expect([...r.rgba]).toEqual([40, 40, 40, 0, 30, 30, 30, 128]);
  });

  it('reads CMYK without alpha as opaque, including the last pixel', () => {
    const r = decodeTiff(tiffFile(base(2, 1, [8, 8, 8, 8], 5), [[0, 0, 0, 0, 0, 255, 255, 0]]));
    expect([...r.rgba]).toEqual([255, 255, 255, 255, 255, 0, 0, 255]);
  });

  it('reads 16-bit CMYK at its depth', () => {
    const r = decodeTiff(tiffFile(base(2, 1, [16, 16, 16, 16], 5), [[...u16le([0, 0, 0, 0]), ...u16le([0, 0xff00, 0xff00, 0])]]));
    expect([...r.rgba]).toEqual([255, 255, 255, 255, 255, 0, 0, 255]);
  });

  it('reads 16-bit WhiteIsZero gray instead of an empty buffer', () => {
    const r = decodeTiff(tiffFile(base(2, 1, [16], 0), [u16le([0, 0xff00])]));
    expect([...r.rgba]).toEqual([255, 255, 255, 255, 0, 0, 0, 255]);
  });

  it('reads 4-bit BlackIsZero gray', () => {
    const r = decodeTiff(tiffFile(base(2, 1, [4], 1), [[0x0f]]));
    expect([...r.rgba]).toEqual([0, 0, 0, 255, 255, 255, 255, 255]);
  });

  it('reads packed 4-bit palette indexes', () => {
    const colours = new Array(48).fill(0);
    colours[16 + 1] = 0xff00; // green plane, entry 1
    // Index 1 is green, index 0 is black: the byte 0x10 holds index 1 then index 0.
    const r = decodeTiff(tiffFile({ ...base(2, 1, [4], 3), 320: colours }, [[0x10]]));
    expect([...r.rgba]).toEqual([0, 255, 0, 255, 0, 0, 0, 255]);
  });

  it('decodes Deflate under the tag 32946', () => {
    const samples = [33, 55, 77, 99];
    const packed = new Uint8Array(deflateSync(Uint8Array.from(samples)));
    const r = decodeTiff(tiffFile({ ...base(4, 1, [8], 1), 259: [32946] }, [[...packed]]));
    expect([...r.rgba]).toEqual(samples.flatMap((v) => [v, v, v, 255]));
  });

  it('refuses a compression it cannot decode, instead of returning an empty picture', () => {
    expect(() => decodeTiff(tiffFile({ ...base(2, 1, [8], 1), 259: [34712] }, [[1, 2]]))).toThrow(/compression 34712/);
  });

  it('unpacks PackBits data that is as long as the picture, instead of taking the bytes as samples', () => {
    const r = decodeTiff(tiffFile({ ...base(2, 1, [8], 1), 259: [32773] }, [[255, 7]]));
    expect([...r.rgba]).toEqual([7, 7, 7, 255, 7, 7, 7, 255]);
  });

  it('reads PackBits literals and runs, in strips as long as the whole picture unpacked', () => {
    const file = (rows: number, strips: number[][]) => tiffFile({ ...base(1, 6, [8], 1), 259: [32773], 278: [rows] }, strips);
    const gray = (buf: ArrayBuffer) => [...decodeTiff(buf).rgba].filter((_, i) => i % 4 === 0);
    expect(
      gray(
        file(3, [
          [0, 10, 0, 20, 0, 30],
          [128, 128, 128, 254, 40, 99],
        ]),
      ),
    ).toEqual([10, 20, 30, 40, 40, 40]);
    expect(gray(file(6, [[1, 7, 8, 200, 9, 0, 1]]))).toEqual([7, 8, 9, 9, 9, 9]);
  });

  it('refuses separate planes instead of reading them as interleaved pixels', () => {
    expect(() => decodeTiff(tiffFile({ ...base(1, 1, [8, 8, 8], 2), 284: [2] }, [[1, 2, 3]]))).toThrow(/separate planes/);
  });

  it.each([
    [8, true],
    [16, true],
    [16, false],
  ])('undoes horizontal prediction in tiles (%i bits, little-endian: %s)', (bps, le) => {
    // Three pixels in two tiles of two: each tile starts anew, and the last one reaches past the picture.
    const bytes = (values: number[]) => values.flatMap((v) => (bps === 8 ? [v] : le ? [0, v] : [v, 0]));
    const tile = (values: number[]) => [...deflateSync(Uint8Array.from(bytes(values)))];
    const tags = { 256: [3], 257: [2], 258: [bps], 259: [8], 262: [1], 317: [2], 322: [2], 323: [2] };
    const r = decodeTiff(tiffFile(tags, [tile([10, 5, 20, 5]), tile([30, 99, 40, 99])], true, le));
    expect([...r.rgba].filter((_, i) => i % 4 === 0)).toEqual([10, 15, 30, 20, 25, 40]);
  });

  it('reads large plain areas in LZW', () => {
    const r = decodeTiff(tiffFile({ ...base(3000, 2500, [8], 1), 259: [5] }, [lzwRun(200, 7_500_000, true, 4096)]));
    expect(r.rgba.every((v, i) => v === (i % 4 === 3 ? 255 : 200))).toBe(true);
  });

  it('refuses LZW data with a code that stands for nothing yet', () => {
    // The code that clears the table, and 300.
    expect(() => decodeTiff(tiffFile({ ...base(4, 1, [8], 1), 259: [5] }, [bitsOf('100000000100101100')]))).toThrow(/damaged LZW data/);
  });

  it('starts every tile empty, also behind one that holds more, and refuses a picture without all of its tiles', () => {
    const file = (tiles: number[][]) => tiffFile({ ...base(4, 2, [8], 1), 259: [5], 322: [2], 323: [2] }, tiles, true);
    expect([...decodeTiff(file([lzwRun(9, 4), lzwRun(8, 1)])).rgba].filter((_, i) => i % 4 === 0)).toEqual([9, 9, 8, 0, 9, 9, 0, 0]);
    expect(() => decodeTiff(file([lzwRun(9, 4)]))).toThrow(/missing tiles/);
  });

  it('ends at the end of LZW data without an end code', () => {
    const r = decodeTiff(tiffFile({ ...base(100, 100, [8], 1), 259: [5] }, [lzwRun(200, 5_000, false)]));
    expect([r.rgba[0], r.rgba[4 * 4_999], r.rgba[4 * 9_999]]).toEqual([200, 200, 0]);
  });

  it('reads LZW strips without an end code, each for itself', () => {
    const strips = [200, 100, 50].map((v) => lzwRun(v, 1000, false));
    const r = decodeTiff(tiffFile({ ...base(1000, 3, [8], 1), 259: [5], 278: [1] }, strips));
    expect([0, 1999, 2999].map((i) => r.rgba[4 * i])).toEqual([200, 100, 50]);
  });

  it('stops unpacking a Deflate block that is full, however much more it holds', () => {
    // The check sum at the end is wrong, which only a reader notices that unpacks the whole megabyte.
    const packed = [...deflateSync(new Uint8Array(1 << 20).fill(9))];
    packed.push(packed.pop()! ^ 1);
    const file = (side: number) => tiffFile({ ...base(side, side, [8], 1), 259: [8] }, [packed]);
    expect(decodeTiff(file(1)).rgba[0]).toBe(9);
    expect(() => decodeTiff(file(1025))).toThrow(/damaged Deflate data/);
  });

  it.each([
    [1, [9, 9, 9, 9]],
    [5, lzwRun(9, 4)],
    [8, [...deflateSync(Uint8Array.from([9, 9, 9, 9]))]],
    [32773, [253, 9]],
  ])('reads a strip that has no place in the file as zeros (compression %i)', (compression, strip) => {
    const r = decodeTiff(tiffFile({ ...base(4, 3, [8], 1), 259: [compression], 278: [1] }, [strip, [], strip]));
    expect([0, 4, 8].map((i) => r.rgba[4 * i])).toEqual([9, 0, 9]);
  });

  it('looks for the length of its blocks where all byte counts are zero, and takes a single zero for an empty block', () => {
    const file = (counts: number[]) => tiffFile({ ...base(4, 3, [8], 1), 259: [5], 278: [1], 279: counts }, [lzwRun(7, 4), lzwRun(8, 4), lzwRun(9, 4)]);
    const rows = (buf: ArrayBuffer) => [0, 1, 2].map((y) => decodeTiff(buf).rgba[16 * y]);
    expect(rows(file([0, 0, 0]))).toEqual([7, 8, 9]);
    expect(rows(file([99, 0, 99]))).toEqual([7, 0, 9]);
    // An empty one can have the place of the next.
    const strip = lzwRun(9, 4);
    expect(rows(tiffFile({ ...base(4, 3, [8], 1), 259: [5], 278: [1], 279: [0, strip.length, 0] }, [strip, strip, strip]))).toEqual([0, 9, 0]);
    // The strips from the bottom up: the last one comes first in the file.
    const buf = file([0, 0, 0]);
    const dv = new DataView(buf);
    const entry = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => 10 + 12 * i).find((e) => dv.getUint16(e, true) === 273)!;
    const places = new Uint32Array(3).map((_, i) => dv.getUint32(dv.getUint32(entry + 8, true) + 4 * i, true));
    places.reverse().forEach((place, i) => dv.setUint32(dv.getUint32(entry + 8, true) + 4 * i, place, true));
    expect(rows(buf)).toEqual([9, 8, 7]);
  });

  it('reads tiles without compression that share one block, also where they reach beyond the picture', () => {
    const tile = new Array(256).fill(77);
    const r = decodeTiff(tiffFile({ ...base(40, 40, [8], 1), 322: [16], 323: [16] }, new Array(9).fill(tile), true));
    expect(r.rgba.every((v, i) => v === (i % 4 === 3 ? 255 : 77))).toBe(true);
    // As PackBits the block is longer than the tile, and the tiles are far wider than the picture.
    const packed = [127, ...tile.slice(0, 128), 127, ...tile.slice(0, 128)];
    const narrow = tiffFile({ ...base(1, 1600, [8], 1), 259: [32773], 322: [16], 323: [16] }, new Array(100).fill(packed), true);
    expect(decodeTiff(narrow).rgba[4 * 1599]).toBe(77);
  });

  it('leaves the rows of a tile alone that lie below the picture, and refuses tiles that are far wider', () => {
    const file = (w: number, h: number, tile: number[]) =>
      tiffFile({ ...base(w, h, [8], 1), 259: [5], 322: [tile[0]!], 323: [tile[1]!] }, new Array(100).fill(lzwRun(7, 2)), true);
    expect(decodeTiff(file(100, 1, [1, 1 << 30])).rgba[0]).toBe(7);
    expect(() => decodeTiff(file(1, 100, [1 << 28, 1]))).toThrow(/tiles of 268435456 x 1/);
  });

  it('refuses a tile that would take gigabytes beside the picture, and tiles so narrow that putting them together takes long', () => {
    const file = (w: number, h: number, spp: number, bps: number, tile: number[], tiles: number) =>
      tiffFile(
        { ...base(w, h, new Array(spp).fill(bps), spp > 1 ? 2 : 1), 259: [32773], 322: [tile[0]!], 323: [tile[1]!] },
        new Array(tiles).fill([129, 7]),
        true,
      );
    expect(() => decodeTiff(file(8192, 16384, 4, 16, [32768, 16384], 1))).toThrow(/tiles of 32768 x 16384/);
    expect(() => decodeTiff(file(16384, 4096, 1, 8, [1, 4096], 16384))).toThrow(/tiles of 1 x 4096/);
  });

  it.each([
    [1, [1, 2, 3, 4, 5, 6]],
    [8, [...deflateSync(Uint8Array.from([1, 2, 3, 4, 5, 6]))]],
    [32773, [5, 1, 2, 3, 4, 5, 6]],
  ])('reads strips that share one block, also a last one with fewer rows (compression %i)', (compression, block) => {
    const r = decodeTiff(tiffFile({ ...base(3, 5, [8], 1), 259: [compression], 278: [2] }, [block, block, block]));
    expect([0, 3, 6, 9, 12].map((i) => r.rgba[4 * i])).toEqual([1, 4, 1, 4, 1]);
  });

  it('unpacks what strips share once, and no byte of the file twice where they overlap', () => {
    // A row of eight pixels behind a million fill bits, for each of 4096 strips: more than ten seconds if every one reads them.
    const block = () => [...new Array(1 << 17).fill(0), ...bitsOf('0000000000011000' + '11' + '1000')];
    const buf = tiffFile({ ...base(8, 4096, [1], 0), 259: [3], 278: [1] }, new Array(2048).fill([block(), block()]).flat());
    const black = () => [...decodeTiff(buf).rgba.subarray(-32)].flatMap((v, i) => (i % 4 === 0 && v === 0 ? [i / 4] : []));
    expect(black()).toEqual([3, 4]);
    // Now every strip starts one byte later than the one before. Only the last two reach their row.
    const dv = new DataView(buf);
    const entry = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => 10 + 12 * i).find((e) => dv.getUint16(e, true) === 273)!;
    const places = dv.getUint32(entry + 8, true);
    for (let i = 0; i < 4096; i++) dv.setUint32(places + 4 * i, dv.getUint32(places + 4 * i, true) + i, true);
    expect(black()).toEqual([3, 4]);
  });

  it('reads a block no further than the file goes, whatever its byte count says', () => {
    const r = decodeTiff(tiffFile({ ...base(16, 2, [1], 0), 259: [4], 279: [0x7fffffff] }, [[0xc0]]));
    expect(r.rgba[0]).toBe(255);
  });

  it('reads the components of a JPEG as red, green and blue when the file calls them so', () => {
    const jpeg = [...Buffer.from(RGB_JPEG, 'base64')];
    const r = decodeTiff(tiffFile({ ...base(8, 8, [8, 8, 8], 2), 259: [7] }, [jpeg]));
    [200, 100, 50].forEach((v, i) => expect(Math.abs(r.rgba[i]! - v)).toBeLessThan(3));
  });

  it('reads the first rows of a JPEG that is higher than its place, and refuses one that is far larger', () => {
    const file = (jpeg: number[]) => tiffFile({ ...base(8, 4, [8, 8, 8], 6), 259: [7] }, [jpeg]);
    const { rgba } = decodeTiff(file(jpegOf(8, 8)));
    expect(rgba).toHaveLength(8 * 4 * 4);
    // Read as YCbCr here, as the file says.
    [91, 255, 150].forEach((v, i) => expect(Math.abs(rgba[i]! - v)).toBeLessThan(3));
    expect(() => decodeTiff(file([...jpegOf(8192, 8192), ...new Array(1 << 17).fill(0)]))).toThrow(/oversized JPEG/);
  });

  it('refuses a JPEG that is shorter than its squares can be, instead of taking gigabytes for it', () => {
    const file = (rest: number) => tiffFile({ ...base(4096, 4096, [8, 8, 8], 2), 259: [7] }, [[...jpegOf(4096, 4096), ...new Array(rest).fill(0)]]);
    expect(() => decodeTiff(file(0))).toThrow(/oversized JPEG/);
    expect(() => decodeTiff(file(1 << 15))).not.toThrow(/oversized JPEG/);
  });

  it('reads a lone strip whose JPEG has the rows of a whole one, which is far more than the picture', () => {
    const { rgba } = decodeTiff(tiffFile({ ...base(8, 1, [8, 8, 8], 2), 259: [7], 278: [128] }, [jpegOf(8, 8)]));
    expect(rgba).toHaveLength(32);
    expect(rgba[0]).toBeGreaterThan(190);
  });

  it('refuses a JPEG with 4 x 2 colour sampling where UTIF writes over the row below', () => {
    const jpeg = jpegOf(48, 16);
    jpeg[jpeg.findIndex((b, i) => b === 0xff && jpeg[i + 1] === 0xc0) + 11] = 0x42;
    const file = (width: number) => {
      const size = jpeg.findIndex((b, i) => b === 0xff && jpeg[i + 1] === 0xc0) + 7;
      return tiffFile({ ...base(width, 16, [8, 8, 8], 6), 259: [7] }, [jpeg.map((b, i) => (i === size + 1 ? width : b))]);
    };
    expect(() => decodeTiff(file(48))).toThrow(/oversized JPEG/);
    expect(() => decodeTiff(file(64))).not.toThrow(/oversized JPEG/);
  });

  it('fits a JPEG into its place whatever its size, and leaves the rest empty', () => {
    const rows = (width: number, jpeg: number[]) => {
      const { rgba } = decodeTiff(tiffFile({ ...base(width, 8, [8, 8, 8], 2), 259: [7] }, [jpeg]));
      return [0, 7].map((y) => Array.from({ length: width }, (_, x) => (rgba[4 * (y * width + x)]! > 190 ? 'r' : '-')).join(''));
    };
    expect(rows(12, jpegOf(8, 8))).toEqual(['rrrrrrrr----', 'rrrrrrrr----']);
    expect(rows(5, jpegOf(8, 8))).toEqual(['rrrrr', 'rrrrr']);
  });

  it('refuses a small picture in one large JPEG tile', () => {
    const tags = { ...base(1, 1, [8, 8, 8], 2), 259: [7], 322: [8192], 323: [4096] };
    expect(() => decodeTiff(tiffFile(tags, [jpegOf(8, 8)], true))).toThrow(/tiles of 8192 x 4096/);
  });

  it('refuses a JPEG that would take longer than its size tells', () => {
    const jpeg = jpegOf(8, 8);
    const frame = jpeg.findIndex((b, i) => b === 0xff && jpeg[i + 1] === 0xc0);
    const read = (...parts: number[][]) => decodeTiff(tiffFile({ ...base(8, 8, [8, 8, 8], 2), 259: [7] }, [parts.flat()]));
    const changed = (at: number, value: number) => jpeg.map((b, i) => (i === at ? value : b));
    // UTIF reads a table to its end, whatever its length says: here it holds another, smaller frame.
    const table = [0xff, 0xdb, 0, 3, 0, ...jpegOf(1, 1).slice(frame, frame + 19), ...new Array(45).fill(1)];
    expect(() => read(jpeg.slice(0, 2), table, jpegOf(4000, 4000).slice(2))).toThrow(/oversized JPEG/);
    // More components than samples, and more blocks for each component than the standard allows.
    expect(() => read(changed(frame + 9, 255))).toThrow(/oversized JPEG/);
    expect(() => read(changed(frame + 11, 0x1f))).toThrow(/oversized JPEG/);
    // UTIF goes over the whole picture for every component of every scan. The last bytes look like one more scan.
    const scans = new Array(200).fill([0xff, 0xda, 0, 12, 3]).flat();
    expect(read(jpeg, scans, [0xff, 0xda]).rgba[0]).toBeGreaterThan(190);
    // In front of the frame they are something else, for example a colour profile.
    const large = jpegOf(4096, 4096);
    const rest = new Array(1 << 15).fill(0);
    const file = (...strips: number[][]) => tiffFile({ ...base(4096, 4096 * strips.length, [8, 8, 8], 2), 259: [7], 278: [4096] }, strips);
    expect(() => decodeTiff(file([...large, ...scans, ...rest]))).toThrow(/oversized JPEG/);
    const half = () => [...large, ...scans.slice(500), ...rest];
    expect(() => decodeTiff(file(half()))).not.toThrow(/oversized JPEG/);
    expect(() => decodeTiff(file(half(), half()))).toThrow(/oversized JPEG/);
    const profile = [0xff, 0xe2, (scans.length + 2) >> 8, (scans.length + 2) & 255, ...scans];
    expect(() => decodeTiff(file([...large.slice(0, 2), ...profile, ...large.slice(2), ...rest]))).not.toThrow(/oversized JPEG/);
  });

  it('refuses large JPEG tables for many blocks, which are read again for each one, but not for empty ones', () => {
    const comment = [0xff, 0xfe, 0xff, 0xff, ...new Array(65533).fill(0)];
    const file = (tiles: number[][]) =>
      tiffFile({ ...base(160, 160, [8, 8, 8], 2), 259: [7], 322: [16], 323: [16], 347: [0xff, 0xd8, ...comment] }, tiles, true);
    expect(() => decodeTiff(file(Array.from({ length: 100 }, () => jpegOf(8, 8))))).toThrow(/JPEG tables/);
    expect(decodeTiff(file([...new Array(99).fill([]), jpegOf(8, 8)])).rgba[4 * (144 * 160 + 144)]).toBeGreaterThan(190);
  });

  it('reads JPEG data with fill bytes behind its start marker', () => {
    const jpeg = jpegOf(8, 8);
    const { rgba } = decodeTiff(tiffFile({ ...base(8, 8, [8, 8, 8], 2), 259: [7] }, [[0xff, 0xd8, 0xff, 0xff, 0xff, ...jpeg.slice(2)]]));
    expect(rgba[0]).toBeGreaterThan(190);
  });

  it('reads JPEG tables and data without end markers', () => {
    const jpeg = jpegOf(8, 8);
    const frame = jpeg.findIndex((b, i) => b === 0xff && jpeg[i + 1] === 0xc0);
    const file = (tables: number[]) => tiffFile({ ...base(8, 8, [8, 8, 8], 2), 259: [7], 347: tables }, [[0xff, 0xd8, ...jpeg.slice(frame, -2)]]);
    for (const rest of [[], [0], [0xff, 0xd9], [0xff, 0xff, 0xd9, 0]]) {
      expect(decodeTiff(file([...jpeg.slice(0, frame), ...rest])).rgba).toEqual(decodeTiff(tiffFile({ ...base(8, 8, [8, 8, 8], 2), 259: [7] }, [jpeg])).rgba);
    }
  });

  it('reads old-style JPEG data that is whole in every strip, and refuses it in parts', () => {
    const file = (strips: number[][]) => tiffFile({ ...base(8, 8 * strips.length, [8, 8, 8], 6), 259: [6], 278: [8] }, strips);
    const both = decodeTiff(file([jpegOf(8, 8), jpegOf(8, 8)])).rgba;
    expect(both.slice(0, 256)).toEqual(decodeTiff(file([jpegOf(8, 8)])).rgba);
    expect(both.slice(256)).toEqual(both.slice(0, 256));
    expect(() => decodeTiff(file([jpegOf(8, 8).slice(2)]))).toThrow(/old-style JPEG data in parts/);
  });

  it('turns the bits of files with the lowest bit first', () => {
    // Both strips are the same block.
    const file = (compression: number, block: number[]) => tiffFile({ ...base(4, 2, [8], 1), 259: [compression], 266: [2], 278: [1] }, [block, block]);
    const samples = (buf: ArrayBuffer) => [...decodeTiff(buf).rgba].filter((_, i) => i % 4 === 0);
    expect(samples(file(1, [0x80, 0x40, 0xc0, 0x0f]))).toEqual([1, 2, 3, 0xf0, 1, 2, 3, 0xf0]);
    expect(samples(file(32773, [0xc0, 0x80, 0x40, 0xc0, 0x0f]))).toEqual([1, 2, 3, 0xf0, 1, 2, 3, 0xf0]);
    // The fill order says nothing about JPEG data.
    const jpeg = (order: number) => decodeTiff(tiffFile({ ...base(8, 8, [8, 8, 8], 2), 259: [7], 266: [order] }, [jpegOf(8, 8)])).rgba;
    expect(jpeg(2)).toEqual(jpeg(1));
  });

  it('reads a palette that has 8 bits per channel', () => {
    const colours = new Array(768).fill(0).map((_, i) => i % 256);
    expect([...decodeTiff(tiffFile({ ...base(1, 1, [8], 3), 320: colours }, [[77]])).rgba]).toEqual([77, 77, 77, 255]);
  });

  it('reads one- and two-dimensional fax data, whichever came first', () => {
    const EOL = '000000000001';
    const file = (options: number, bits: string) => {
      return tiffFile({ ...base(8, 2, [1], 0), 259: [3], 292: [options] }, [bitsOf(bits)]);
    };
    // Three white, two black and three white pixels; then the same again, or a white line.
    const [stripe, blank] = ['100011' + '1000', '10011'];
    const rows = (buf: ArrayBuffer) =>
      [0, 1].map((y) =>
        [...decodeTiff(buf).rgba]
          .filter((_, i) => i % 4 === 0 && i >> 5 === y)
          .map((v) => (v ? '-' : '#'))
          .join(''),
      );
    expect(rows(file(1, `${EOL}1${stripe}${EOL}0111`))).toEqual(['---##---', '---##---']);
    expect(rows(file(0, `${EOL}${stripe}${EOL}${blank}`))).toEqual(['---##---', '--------']);
    expect(rows(file(1, `${EOL}1${stripe}${EOL}0111`))).toEqual(['---##---', '---##---']);
  });

  it.each([
    [4, 0, 'JqM6jOozqM6jOozqPDE4EBkIrBFWEwxLggnUEBuQX4gvzPAueBc8C54F8kYETeOUYCwyLhCLhBBkU1kEoQSjNAQ0BDQENATDIwFwZBcYCIwLJlQMTQYg1ABABA=='],
    [3, 1, 'ABmo9R6j1HqPUeo0AAoYnAgMhFYIqwkAGahRQEFAQUFABSC/EF+Z4FzwLngXPAvABmpGA0/DM5GB2AChkXCEXCCDIpqADNQSgJQEoCUBKAlATAAUMjAXBkFxgIjAoAM1MqGVDKhjgA=='],
    [3, 0, 'ABNR6j1HqPUeo9RoABNRFYRWEVhFYQcAE1CigIKAgoKACagvwL8C/AvwL8C/Au4AJqRgNPwzORgdgAmoouEFwguKACaglASgJQEoCUBKAmAAmoYGAuMBcYC4wKACamVDKhlQxw=='],
  ])('reads every code of fax data (compression %i, options %i)', (compression, options, packed) => {
    const rows =
      '/gAD+AAP4AA/gAD+AAP4AA/gAP+AAAA/8AAAB/4AAAD/wAAAH/j/4AAAAAP/4AAAAAP/4AAAAAP8//8D//wP//A//8D//wP//A//8PwAAAA/////+A////8CAAAAH8D/AAAAAAP/AAAAAAP/AAAAAAP8//gD/+AP/4A//gD/+AP/4A//gP/+AAA//8AAB//4AAD//wAAH/z4AAAAAAP4AAAAAAP4AAAAAAP4';
    const file = (kind: number, data: string) => tiffFile({ ...base(150, 9, [1], 0), 259: [kind], 292: [options] }, [[...Buffer.from(data, 'base64')]]);
    expect(decodeTiff(file(compression, packed)).rgba).toEqual(decodeTiff(file(1, rows)).rgba);
  });

  it('finds the change above that comes next, also to the left of the one before', () => {
    // Changes at 3, 6, 7 and 20. Then a run up to 1, one up to 3, the change at 7 taken over 3 pixels to the left, and all behind it.
    const rows = ['0011000' + '10' + '001000111' + '00000100' + '1', '001000111' + '11' + '0000010' + '1111' + '1'];
    const { rgba } = decodeTiff(tiffFile({ ...base(24, 2, [1], 0), 259: [4] }, [bitsOf(rows.join(''))]));
    const black = [...rgba].flatMap((v, i) => (i % 4 === 0 && v === 0 ? [i / 4] : []));
    expect(black.filter((i) => i < 24)).toEqual([3, 4, 5, ...Array.from({ length: 13 }, (_, i) => 7 + i)]);
    expect(black.filter((i) => i >= 24).map((i) => i - 24)).toEqual([1, 2, 4, 5, ...Array.from({ length: 13 }, (_, i) => 7 + i)]);
  });

  it('reads fax data in tiles', () => {
    // Three white, two black and eleven white pixels, and fifteen rows like that.
    const block = bitsOf(`0011000111${'111'.repeat(15)}`);
    const tags = { ...base(32, 16, [1], 0), 259: [4], 322: [16], 323: [16] };
    const row = [...decodeTiff(tiffFile(tags, [[], block], true)).rgba].filter((_, i) => i % 4 === 0).slice(-32);
    expect(row).toEqual([...new Array(19).fill(255), 0, 0, ...new Array(11).fill(255)]);
  });

  it('keeps the rows before a wrong code in fax data, and does not go through the rest of it', () => {
    // Trying longer and longer codes up to the end of the data would take time that grows with the square of its length.
    // The third row has a black run before that code. The second time it goes one pixel past the edge instead, and the row
    // behind it does not count.
    for (const wrong of ['001100011', '11011' + '111']) {
      const block = [...bitsOf('0011000111' + '111' + wrong), ...new Array(60_000).fill(0)];
      const r = decodeTiff(tiffFile({ ...base(16, 4, [1], 0), 259: [4] }, [block]));
      const black = [...r.rgba].flatMap((v, i) => (i % 4 === 0 && v === 0 ? [i / 4] : []));
      expect(black).toEqual([3, 4, 19, 20, 35, 36]);
    }
  });

  it('ends at the last row of fax data, however much follows', () => {
    // Every further 1 bit is one more row like the one before.
    const block = [...bitsOf('0011000111'), ...new Array(60_000).fill(255)];
    expect(decodeTiff(tiffFile({ ...base(4000, 1, [1], 0), 259: [4] }, [block])).rgba).toHaveLength(16_000);
  });

  it('reads rows of Group 3 behind any number of fill bits, and leaves the rest of a damaged one white', () => {
    const EOL = `${'0'.repeat(5000)}000000000001`;
    const stripe = '1000' + '11' + '1000'; // three white, two black, three white pixels
    // The second row has no code for black after its three white pixels.
    const black = (options: number, bits: string) =>
      [...decodeTiff(tiffFile({ ...base(8, 3, [1], 0), 259: [3], 292: [options] }, [bitsOf(bits)])).rgba].flatMap((v, i) =>
        i % 4 === 0 && v === 0 ? [i / 4] : [],
      );
    expect(black(0, `${EOL}${stripe}${EOL}1000${EOL}${stripe}`)).toEqual([3, 4, 19, 20]);
    // In two dimensions a line that ends early keeps the colour it is at, here black.
    expect(black(1, `${EOL}1${stripe}${EOL}01${EOL}1${stripe}`)).toEqual([3, 4, 11, 12, 13, 14, 15, 19, 20]);
  });

  it('reads tiles whose places are listed under the tags for strips', () => {
    const tile = (value: number) => new Array(256).fill(value);
    const r = decodeTiff(tiffFile({ ...base(20, 16, [8], 1), 322: [16], 323: [16] }, [tile(10), tile(20)]));
    expect([r.rgba[0], r.rgba[4 * 19]]).toEqual([10, 20]);
  });

  it('ignores prediction where the compression has none', () => {
    const r = decodeTiff(tiffFile({ ...base(2, 1, [8], 1), 317: [2] }, [[10, 20]]));
    expect([r.rgba[0], r.rgba[4]]).toEqual([10, 20]);
  });

  it('refuses a file that was cut off before its directory, instead of reading one from the header', () => {
    const buf = tiffFile(base(2, 1, [8], 1), [[10, 20]]);
    new DataView(buf).setUint32(4, 1 << 30, true);
    expect(() => decodeTiff(buf)).toThrow(/truncated/);
  });

  it('needs nothing behind the entries of the first directory', () => {
    // The offset of the next directory is cut off. The one pixel is the third byte of the file.
    const buf = rawTiff(
      [
        [256, 3, 1, 1],
        [257, 3, 1, 1],
        [258, 3, 1, 8],
        [262, 3, 1, 1],
        [273, 4, 1, 2],
        [279, 4, 1, 1],
      ],
      [],
    );
    expect(decodeTiff(buf.slice(0, -4)).rgba[0]).toBe(42);
  });

  it('does not follow a chain of directories, which can loop', () => {
    const buf = tiffFile(base(2, 1, [8], 1), [[10, 20]]);
    const dv = new DataView(buf);
    dv.setUint32(10 + 12 * dv.getUint16(8, true), 8, true); // the next-IFD offset points at IFD0 again
    expect(decodeTiff(buf).rgba.slice(0, 4)).toEqual(new Uint8ClampedArray([10, 10, 10, 255]));
  });

  it('reads an out-of-range orientation as 1, and the first of two', () => {
    expect(decodeTiff(tiffFile({ ...base(1, 1, [8], 1), 274: [9] }, [[5]])).orientation).toBe(1);
    const buf = tiffFile({ ...base(1, 1, [8], 1), 274: [6], 275: [3] }, [[5]]);
    const dv = new DataView(buf);
    const second = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => 10 + 12 * i).find((e) => dv.getUint16(e, true) === 275)!;
    dv.setUint16(second, 274, true);
    expect(decodeTiff(buf).orientation).toBe(6);
  });

  it('drops an entry whose values run past the end of the file, instead of reading them for seconds', () => {
    const picture: Parameters<typeof rawTiff>[0] = [
      [256, 4, 1, 1],
      [257, 4, 1, 1],
      [258, 3, 1, 8],
      [262, 3, 1, 1],
    ];
    const metadata = rawTiff([...picture, [273, 4, 1, ['at', 0]], [279, 4, 1, 1], [700, 1, 0x7fffffff, 8]], [9]);
    expect(decodeTiff(metadata).rgba[0]).toBe(9);
    // The sample format says "signed", for more samples than the file has bytes.
    const format = rawTiff([...picture, [273, 4, 1, ['at', 0]], [279, 4, 1, 1], [339, 3, 1000, ['at', 1]]], [9, 2, 0, 2, 0]);
    expect(decodeTiff(format).rgba[0]).toBe(9);
    expect(() => decodeTiff(rawTiff([...picture, [273, 4, 0x7fffffff, 8]], []))).toThrow(/image data is missing/);
  });

  it('does not look into a MakerNote, which can hold a TIFF that loops', () => {
    // The Nikon maker note is a TIFF whose one IFD links back to itself.
    const nested = [0x49, 0x49, 42, 0, 8, 0, 0, 0, 0, 0, 8, 0, 0, 0];
    const maker = [...'Nikon\0'].map((c) => c.charCodeAt(0));
    const buf = rawTiff(
      [
        [256, 3, 1, 1],
        [257, 3, 1, 1],
        [258, 3, 1, 8],
        [262, 3, 1, 1],
        [273, 4, 1, ['at', 0]],
        [279, 4, 1, 1],
        [37500, 7, maker.length + 4 + nested.length, ['at', 1]],
      ],
      [7, ...maker, 2, 0x10, 0, 0, ...nested],
    );
    expect(decodeTiff(buf).rgba.slice(0, 4)).toEqual(new Uint8ClampedArray([7, 7, 7, 255]));
  });

  it('refuses many samples per pixel in a large picture, instead of allocating gigabytes', () => {
    const tags = { ...base(16384, 8192, new Array(64).fill(16), 1), 259: [32773] };
    expect(() => decodeTiff(tiffFile(tags, [[129, 1]]))).toThrow(/64 samples per pixel at that size/);
  });

  it('refuses an uncompressed image that the file does not hold, instead of allocating it', () => {
    const buf = tiffFile({ 256: [16384], 257: [16384], 258: [8, 8, 8], 262: [2] }, [[1, 2, 3, 4, 5, 6]]);
    expect(() => decodeTiff(buf)).toThrow(/truncated/);
  });

  it.each([
    [5, 4, 16, 1],
    [20, 12, 8, 6],
  ])('reads big-endian 16-bit tiles, larger or smaller than the image (%i x %i)', (width, height, side, tiles) => {
    const tags = { 256: [width], 257: [height], 258: [16], 262: [1], 322: [side], 323: [side] };
    const tile = Array.from({ length: side * side }, () => [7, 200]).flat();
    const r = decodeTiff(tiffFile(tags, new Array(tiles).fill(tile), true, false));
    expect(r.rgba.every((v, i) => v === (i % 4 === 3 ? 255 : 7))).toBe(true);
  });

  it('puts many narrow tiles of a wide picture together in the time that its samples take', () => {
    // Swapping the bytes of a whole row of the picture for each tile would touch two billion samples here.
    const tags = { ...base(2_000_000, 1, [16], 1), 259: [32773], 322: [2000], 323: [1] };
    const tile = [...new Array(15).fill([129, 7, 129, 7]).flat(), 129, 7, 129, 7];
    const r = decodeTiff(tiffFile(tags, new Array(1000).fill(tile), true, false));
    expect([r.rgba[0], r.rgba[4 * 1_999_999]]).toEqual([7, 7]);
  });

  it('refuses Nikon compression 34713, whose maker note is not read', () => {
    expect(() => decodeTiff(tiffFile({ ...base(2, 1, [8], 1), 259: [34713] }, [[1, 2]]))).toThrow(/compression 34713/);
  });
});
