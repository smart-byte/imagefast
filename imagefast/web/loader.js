/**
 * Runs the WebAssembly modules built from `imagefast.cabi` (every format but HEIC, with encoders), `imagefast.heic.cabi`
 * (the same with HEIC) and `imagefast.web.*` (one format each, decoding only) in browsers, workers, Node, Deno and Bun.
 *
 * @typedef {{ width: number, height?: number, cover?: boolean, cameraJpeg?: boolean }} Box Box in pixels; never enlarges.
 * Without `height` only the width counts. `cover` fills the box and cuts off what sticks out. RAW files give the JPEG that the
 * camera left in them if it is large enough; `cameraJpeg: false` always develops the sensor, which takes longer.
 * @typedef {{ width: number, height: number, sourceWidth: number, sourceHeight: number, orientation: number, format: string }} Info
 */

const FORMATS = ['jpeg', 'png', 'gif', 'webp', 'bmp', 'ico', 'qoi', 'pnm', 'tga', 'tiff', 'psd', 'heic', 'avif', 'jxl', 'raw'];
const ERRORS = { '-1': 'malformed', '-2': 'unsupported', '-3': 'too-large', '-4': 'buffer-too-small' };
const ENCODINGS = {
  'image/jpeg': 0,
  'image/webp': 1,
  'image/webp;lossless': 2,
  'image/png': 3,
  'image/png;fast': 4,
  'image/gif': 5,
  'image/bmp': 6,
  'image/qoi': 7,
  'image/x-portable-anymap': 8,
  'image/x-tga': 9,
  'image/avif': 10,
  'image/jxl': 11,
  'image/jxl;lossless': 12,
};
/** Memory never shrinks inside an instance, so one that grew past this is not used again. */
const KEEP_BYTES = 128 * 2 ** 20;
/** The most pixels the module takes, as its default `max_pixels`. */
const MAX_PIXELS = 268_435_456;
/** Memory that is grown to in one step before a decode. Beyond it the module grows its memory as it needs more. */
const MAX_STEP = 256 * 2 ** 20;

/**
 * `code` is `malformed`, `unsupported`, `too-large`, `out-of-memory`, `buffer-too-small` (a result beyond 1 GB), or
 * `trapped` or `failed` for a defect in the module. Whatever happened, the next call works again.
 */
export class ImageFastWasmError extends Error {
  /** @param {string} code @param {ErrorOptions} [options] */
  constructor(code, options) {
    super(`imagefast: ${code}`, options);
    this.code = code;
  }
}

/** Gives `value` for files that lack what was asked for. */
const without = (value) => (error) => {
  if (error.code !== 'unsupported') throw error;
  return value;
};

/**
 * Takes the bytes of a module, or `fetch(url)` from a server that sends it as `application/wasm`.
 * @param {BufferSource | WebAssembly.Module | Response | Promise<Response>} source
 */
export async function load(source) {
  // Checked by tag, not by constructor, so that buffers and modules from another realm (an iframe) count too.
  const tagged = (name) => Object.prototype.toString.call(source) === `[object ${name}]`;
  const module = tagged('WebAssembly.Module')
    ? source
    : ArrayBuffer.isView(source) || tagged('ArrayBuffer')
      ? await WebAssembly.compile(source)
      : await WebAssembly.compileStreaming(source);
  const exported = new Set(WebAssembly.Module.exports(module).map((e) => e.name));
  const demand = (name) => {
    if (!exported.has(name)) throw new ImageFastWasmError('unsupported');
  };

  /** @type {Promise<any> | undefined} Exports of the instance in use. Empty when the next call has to start one. */
  let instance = start();
  await instance;

  async function start() {
    const { exports } = await WebAssembly.instantiate(module);
    exports.__wasm_call_ctors?.();
    return exports;
  }

  /** One large step: the module itself grows its memory bit by bit, and engines collect garbage at every step. */
  function widen(memory, bytes) {
    const pages = Math.ceil((bytes - memory.buffer.byteLength) / 65536);
    try {
      if (pages > 0) memory.grow(pages);
    } catch {
      // Too much for this device. The module may still manage with less.
    }
  }

  /**
   * Copies `bytes` in, reserves `room` bytes for the result and six words of info, and frees all of it afterwards.
   * `need` is a guess at the memory for all of it.
   * @template T
   * @param {BufferSource} source
   * @param {number} room
   * @param {number} need
   * @param {(e: any, input: number, length: number, output: number, info: number) => number | bigint} call
   * @param {(status: number, output: Uint8Array, info: Info) => T} read
   */
  async function run(source, room, need, call, read) {
    const bytes = ArrayBuffer.isView(source) ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength) : new Uint8Array(source);
    let mine;
    let e;
    // Another call may give the instance up while this one waits for it.
    do {
      mine = instance ??= start();
      try {
        e = await mine;
      } catch (error) {
        if (instance === mine) instance = undefined;
        throw error;
      }
    } while (instance !== mine);

    const blocks = [];
    const reserve = (size) => {
      const at = e.blood_alloc(size, 16) >>> 0;
      if (!at) throw new ImageFastWasmError('out-of-memory');
      blocks.push([at, size]);
      return at;
    };
    // Until the module has returned, whatever is thrown may have stopped it half way, and its memory cannot be trusted.
    let sound = false;
    try {
      widen(e.memory, need);
      const input = reserve(bytes.length || 1);
      const output = reserve(room || 1);
      const info = reserve(24);
      new Uint8Array(e.memory.buffer).set(bytes, input);
      const status = Number(call(e, input, bytes.length, output, info));
      sound = true;
      if (status <= 0) throw new ImageFastWasmError(ERRORS[status] ?? 'failed');
      const [width, height, sourceWidth, sourceHeight, orientation, format] = new Uint32Array(e.memory.buffer, info, 6);
      return read(status, new Uint8Array(e.memory.buffer, output, room), { width, height, sourceWidth, sourceHeight, orientation, format: FORMATS[format] });
    } catch (error) {
      if (sound || error instanceof ImageFastWasmError) throw error;
      throw new ImageFastWasmError('trapped', { cause: error });
    } finally {
      if (sound) for (const [at, size] of blocks) e.blood_free(at, size);
      if (instance === mine && (!sound || e.memory.buffer.byteLength > KEEP_BYTES)) instance = undefined;
    }
  }

  /**
   * Stored size and orientation from the header. The first 64 KB of a file nearly always suffice, but TIFF and RAW files have
   * to be complete, and so do WebP and PNG files that carry their orientation behind the image data.
   * @param {BufferSource} bytes @returns {Promise<Info>}
   */
  const probe = (bytes) =>
    run(
      bytes,
      0,
      bytes.byteLength,
      (e, input, length, _, info) => e.imagefast_probe(input, length, info, 6),
      (_, __, info) => info,
    );

  /** Pictures of 12 to 24 megapixels take about this much, whatever the format. @param {BufferSource} bytes @param {Info} i @param {number} size */
  const need = (bytes, i, size) => bytes.byteLength + 2 * size + Math.min(4 * i.width * i.height, MAX_STEP);

  /** A header that claims more pixels than the module takes is refused before any memory is reserved for it. */
  const admit = (i) => {
    if (i.width * i.height > MAX_PIXELS) throw new ImageFastWasmError('too-large');
    return i;
  };

  const side = (n) => Math.min(Math.max(Math.floor(n), 1), 2 ** 32 - 1);

  /** The box in the numbers that the module takes: whole, below 2^32, and 0 for an open height. @param {Box} box */
  function whole({ width, height = 0, cover = false, cameraJpeg = true }) {
    if (!(width >= 1) || !(height >= 0)) throw new RangeError('imagefast: a box needs a width of at least 1');
    return { width: side(width), height: height && side(height), flags: (cover ? 1 : 0) + (cameraJpeg ? 0 : 2) };
  }

  /** Most bytes that the picture in this box can take as RGBA. @param {Info} i @param {{ width: number, height: number }} box */
  function room(i, box) {
    const [w, h] = i.orientation >= 5 ? [i.height, i.width] : [i.width, i.height];
    const width = Math.min(box.width, w);
    const height = Math.min(h, box.height || Math.ceil((width * h) / w) + 1);
    return width * height * 4;
  }

  return {
    probe,

    /**
     * An upright RGBA picture that fits the box.
     * @param {BufferSource} bytes @param {Box} box
     * @returns {Promise<Info & { data: Uint8ClampedArray }>}
     */
    async thumbnail(bytes, box) {
      const { width, height, flags } = whole(box);
      const source = admit(await probe(bytes));
      const size = room(source, { width, height });
      return run(
        bytes,
        size,
        need(bytes, source, size),
        (e, input, length, output, info) => e.imagefast_thumbnail(input, length, width, height, flags, output, size, info, 6),
        (_, output, info) => ({ ...info, data: new Uint8ClampedArray(output.slice(0, info.width * info.height * 4).buffer) }),
      );
    },

    /**
     * Decodes, scales and encodes. Only in modules that have encoders.
     * @param {BufferSource} bytes @param {Box & { type?: keyof typeof ENCODINGS, quality?: number }} options quality 0 to 100, for each
     *   format on its usual scale; 80 without it, 60 for AVIF
     * @returns {Promise<Info & { file: Uint8Array }>}
     */
    async transcode(bytes, options) {
      const { type = 'image/jpeg' } = options;
      const { quality = type === 'image/avif' ? 60 : 80 } = options;
      demand('imagefast_transcode');
      if (!Object.keys(ENCODINGS).includes(type)) throw new ImageFastWasmError('unsupported');
      const encoding = ENCODINGS[type];
      const { width, height, flags } = whole(options);
      const source = admit(await probe(bytes));
      // Files take less room than RGBA, except for noise, where some need up to twice as much.
      for (let size = room(source, { width, height }) + 65536; ; size *= 2) {
        try {
          return await run(
            bytes,
            size,
            need(bytes, source, size),
            (e, input, length, output, info) =>
              e.imagefast_transcode(input, length, width, height, flags, encoding, Math.min(Math.max(quality, 0), 100), output, size, info, 6),
            (written, output, info) => ({ ...info, file: output.slice(0, written) }),
          );
        } catch (error) {
          if (error.code !== 'buffer-too-small' || size > 2 ** 30) throw error;
        }
      }
    },

    /**
     * The JPEG that the camera left in a RAW file, `null` without one: the smallest without black bars whose longer side has
     * at least `longEdge` pixels, or else the largest, which is also what 0 asks for. Browsers show it upright, and the sizes
     * are those of the upright pictures. Only in modules that read RAW files.
     * @param {BufferSource} bytes @param {number} [longEdge]
     * @returns {Promise<(Info & { file: Uint8Array }) | null>}
     */
    async cameraJpeg(bytes, longEdge = 0) {
      demand('imagefast_camera_jpeg');
      const size = bytes.byteLength + 64;
      return run(
        bytes,
        size,
        3 * size,
        (e, input, length, output, info) => e.imagefast_camera_jpeg(input, length, longEdge && side(longEdge), output, size, info, 6),
        (written, output, info) => ({ ...info, file: output.slice(0, written) }),
      ).catch(without(null));
    },

    /** Maker and model of the camera that took a RAW file, empty if it does not say. @param {BufferSource} bytes @returns {Promise<string>} */
    async cameraName(bytes) {
      demand('imagefast_camera_name');
      return run(
        bytes,
        512,
        bytes.byteLength,
        (e, input, length, output) => e.imagefast_camera_name(input, length, output, 512),
        (written, output) => new TextDecoder().decode(output.slice(0, written)),
      ).catch(without(''));
    },
  };
}
