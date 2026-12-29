import type { DecodeOptions, Fit, Size } from './plugin.js';

/** The size a `width` x `height` image scales to so it fits inside (`contain`) or fills (`cover`) the box. Never upscales. */
export function fitSize(width: number, height: number, box: { width: number; height?: number; fit?: Fit }): Size {
  const cover = box.fit === 'cover';
  const sx = box.width / width;
  const sy = box.height == null ? (cover ? 0 : Infinity) : box.height / height;
  const s = Math.min(1, cover ? Math.max(sx, sy) : Math.min(sx, sy));
  return { width: Math.max(1, Math.round(width * s)), height: Math.max(1, Math.round(height * s)) };
}

export function grayToRgba(gray: Uint8Array, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0, j = 0; i < width * height; i++, j += 4) {
    data[j] = data[j + 1] = data[j + 2] = gray[i]!;
    data[j + 3] = 255;
  }
  return data;
}

export function rgbToRgba(rgb: Uint8Array, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const n = width * height;
  const data = new Uint8ClampedArray(n * 4);
  for (let i = 0, j = 0; i < n * 3; i += 3, j += 4) {
    data[j] = rgb[i]!;
    data[j + 1] = rgb[i + 1]!;
    data[j + 2] = rgb[i + 2]!;
    data[j + 3] = 255;
  }
  return data;
}

/** Bitmap from RGBA pixels, resized to `target` (a size from `fitSize`, in the pixels' own orientation). */
export function bitmapFromRgba(
  data: Uint8ClampedArray<ArrayBuffer>,
  width: number,
  height: number,
  target: Size,
  resampling: DecodeOptions['resampling'] = 'medium',
): Promise<ImageBitmap> {
  const img = new ImageData(data, width, height);
  if (target.width === width && target.height === height) return createImageBitmap(img);
  return createImageBitmap(img, { resizeWidth: target.width, resizeHeight: target.height, resizeQuality: resampling });
}

/** Applies an EXIF orientation (1-8) and closes the input bitmap. Returns the input itself for 1. */
export async function orientBitmap(bmp: ImageBitmap, orientation: number): Promise<ImageBitmap> {
  if (!(orientation > 1 && orientation <= 8)) return bmp;
  const swap = orientation >= 5;
  const canvas = new OffscreenCanvas(swap ? bmp.height : bmp.width, swap ? bmp.width : bmp.height);
  const ctx = canvas.getContext('2d')!;
  const w = bmp.width;
  const h = bmp.height;
  // prettier-ignore
  switch (orientation) {
    case 2: ctx.transform(-1, 0, 0, 1, w, 0); break;
    case 3: ctx.transform(-1, 0, 0, -1, w, h); break;
    case 4: ctx.transform(1, 0, 0, -1, 0, h); break;
    case 5: ctx.transform(0, 1, 1, 0, 0, 0); break;
    case 6: ctx.transform(0, 1, -1, 0, h, 0); break;
    case 7: ctx.transform(0, -1, -1, 0, h, w); break;
    case 8: ctx.transform(0, -1, 1, 0, 0, w); break;
  }
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return canvas.transferToImageBitmap();
}

/** Encodes through a 2D canvas: a bitmaprenderer canvas would encode the un-oriented buffer (see ops.ts). */
export async function bitmapToBlob(bmp: ImageBitmap, type: string, quality: number): Promise<Blob> {
  const canvas = new OffscreenCanvas(bmp.width, bmp.height);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0);
  return canvasToBlob(canvas, type, quality);
}

/** Encodes, then sizes the canvas to 0 × 0: a dropped canvas keeps its pixels until garbage collection. */
export async function canvasToBlob(canvas: OffscreenCanvas, type: string, quality: number): Promise<Blob> {
  const blob = await canvas.convertToBlob({ type, quality });
  canvas.width = canvas.height = 0;
  return blob;
}
