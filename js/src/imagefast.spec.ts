import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createImageFast } from './imagefast';

const u32 = (n: number) => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
/** A PNG with its signature, an IHDR of `w` by `h`, and an empty IDAT. */
const pngHeader = (w: number, h: number) =>
  new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...u32(13),
    ...ascii('IHDR'),
    ...u32(w),
    ...u32(h),
    8,
    6,
    0,
    0,
    0,
    ...u32(0),
    ...u32(0),
    ...ascii('IDAT'),
  ]);

/** A worker whose `postMessage` refuses everything, as a browser does for a non-cloneable message. */
class RefusingWorker {
  static made: RefusingWorker[] = [];
  terminated = false;
  constructor() {
    RefusingWorker.made.push(this);
  }
  postMessage(): void {
    throw new DOMException('could not be cloned', 'DataCloneError');
  }
  terminate(): void {
    this.terminated = true;
  }
}

describe('createImageFast', () => {
  const globals = globalThis as Record<string, unknown>;
  const saved = { Worker: globals.Worker, OffscreenCanvas: globals.OffscreenCanvas, createImageBitmap: globals.createImageBitmap };

  beforeEach(() => {
    globals.Worker = RefusingWorker;
    globals.OffscreenCanvas = class {};
    globals.createImageBitmap = () => Promise.reject(new Error('unused'));
    RefusingWorker.made = [];
  });

  afterEach(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete globals[name];
      else globals[name] = value;
    }
    vi.restoreAllMocks();
  });

  it('refuses sizes that are not positive numbers before any work is queued', async () => {
    const fast = createImageFast({ workers: 0 });
    for (const width of [0, -1, NaN, '640']) {
      await expect(fast.thumbnail(new Blob(), { width: width as number })).rejects.toBeInstanceOf(RangeError);
    }
    await expect(fast.bitmap(new Blob(), { width: 100, height: -0.5 })).rejects.toBeInstanceOf(RangeError);
    expect(fast.stats()).toMatchObject({ workers: 0, queued: 0 });
  });

  it('rejects calls on the calling thread that are still pending when terminate is called', async () => {
    const png = pngHeader(8, 6);
    const fast = createImageFast({ workers: 0 });
    const pending = fast.dimensions(new Blob([png]));
    fast.terminate();
    await expect(pending).rejects.toMatchObject({ code: 'terminated' });
  });

  it('terminates a worker whose startup message cannot be posted, and rejects the call as worker-crashed', async () => {
    const fast = createImageFast({ workers: 1, plugins: [{ module: 'data:text/javascript,' }] });
    await expect(fast.dimensions(new Blob([new Uint8Array(16)]))).rejects.toMatchObject({ code: 'worker-crashed' });
    expect(RefusingWorker.made).toHaveLength(1);
    expect(RefusingWorker.made[0]!.terminated).toBe(true);
    expect(fast.stats()).toMatchObject({ workers: 0, queued: 0 });
    fast.terminate();
  });
});
