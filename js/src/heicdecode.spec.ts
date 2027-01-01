import { describe, expect, it } from 'vitest';
import type { HeifImage, LibHeif } from 'libheif-js/libheif-wasm/libheif-bundle.mjs';
import { heicPixels } from './heicdecode';

interface Spec {
  w: number;
  h: number;
  primary: boolean;
}

/** A stand-in for libheif-js whose decode() returns the given images, and which counts constructions and frees. */
function fakeHeif(images: () => Spec[]) {
  const stats = { constructed: 0, freed: 0 };
  const heif = {
    HeifDecoder: class {
      constructor() {
        stats.constructed++;
      }
      decode() {
        return images().map(
          (spec) =>
            ({
              get_width: () => spec.w,
              get_height: () => spec.h,
              is_primary: () => spec.primary,
              display: (target: { data: Uint8ClampedArray }, cb: (r: unknown) => void) => {
                target.data.fill(9);
                cb(target);
              },
              free: () => {
                stats.freed++;
              },
            }) as unknown as HeifImage,
        );
      }
    },
  } as unknown as LibHeif;
  return { heif, stats };
}

const bytes = new Uint8Array([0]);

describe('heicPixels', () => {
  it('decodes the primary image and frees every handle', async () => {
    const { heif, stats } = fakeHeif(() => [
      { w: 2, h: 1, primary: true },
      { w: 1, h: 1, primary: false },
    ]);
    const r = await heicPixels(heif, bytes);
    expect([r.width, r.height, [...r.rgba.slice(0, 4)]]).toEqual([2, 1, [9, 9, 9, 9]]);
    expect(stats.freed).toBe(2);
  });

  it('refuses a file whose primary image cannot be opened, instead of decoding another one', async () => {
    const { heif, stats } = fakeHeif(() => [{ w: 128, h: 72, primary: false }]);
    await expect(heicPixels(heif, bytes)).rejects.toMatchObject({ code: 'decode-failed', message: expect.stringContaining('primary') });
    expect(stats.freed).toBe(1);
  });

  it('refuses a picture whose size is too large before allocating it, and still frees the handles', async () => {
    const { heif, stats } = fakeHeif(() => [{ w: 65535, h: 65535, primary: true }]);
    await expect(heicPixels(heif, bytes)).rejects.toMatchObject({ code: 'decode-failed', message: expect.stringContaining('too large') });
    expect(stats.freed).toBe(1);
  });

  it('reuses one decoder for successive files, so each one frees the context of the last', async () => {
    const { heif, stats } = fakeHeif(() => [{ w: 1, h: 1, primary: true }]);
    await heicPixels(heif, bytes);
    await heicPixels(heif, bytes);
    expect(stats.constructed).toBe(1);
    expect(stats.freed).toBe(2);
  });
});
