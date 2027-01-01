// node --test imagefast/web/loader.test.mjs
//
// A module made of JavaScript stands in for the real one, so that it can fail on demand and tell what it was given.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { load } from './loader.js';

const EMPTY = Uint8Array.of(0, 0x61, 0x73, 0x6d, 1, 0, 0, 0);

/** The bytes of a module that exports an empty function under these names. */
function exporting(...names) {
  const exports = names.flatMap((name) => [name.length, ...new TextEncoder().encode(name), 0, 0]);
  return new Uint8Array([
    ...EMPTY,
    ...[1, 4, 1, 0x60, 0, 0], // the type of a function without parameters
    ...[3, 2, 1, 0], // one function of this type
    ...[7, exports.length + 1, names.length, ...exports],
    ...[10, 4, 1, 2, 0, 0x0b], // its empty body
  ]);
}

/** Loads a stand-in for pictures of `w` by `h` pixels. `act` runs in place of each function and may give a status. */
async function stand(t, w, h, act = () => undefined) {
  const instances = [];
  t.mock.method(WebAssembly, 'instantiate', async () => {
    const memory = new WebAssembly.Memory({ initial: 1 });
    const self = { id: instances.length, live: new Map() };
    let top = 16;
    const serve =
      (name) =>
      (input, length, ...rest) => {
        const info = rest.at(-2);
        const call = { name, self, bytes: new Uint8Array(memory.buffer, input, length).slice(), width: rest[0], rest };
        const status = act(call);
        new Uint32Array(memory.buffer, info, 6).set([w, h, w, h, 1, 0]);
        return status ?? 1;
      };
    instances.push(self);
    return {
      exports: {
        memory,
        blood_alloc: (size) => {
          const at = top;
          top += Math.ceil(size / 16) * 16;
          if (top > memory.buffer.byteLength) memory.grow(Math.ceil((top - memory.buffer.byteLength) / 65536));
          self.live.set(at, size);
          return at;
        },
        blood_free: (at, size) => assert.ok(self.live.get(at) === size && self.live.delete(at)),
        imagefast_probe: serve('probe'),
        imagefast_thumbnail: serve('thumbnail'),
        imagefast_transcode: serve('transcode'),
        imagefast_camera_jpeg: serve('camera jpeg'),
        imagefast_camera_name: (input, length, output) => {
          const { written } = new TextEncoder().encodeInto('Leica M8', new Uint8Array(memory.buffer, output, 512));
          return act({ name: 'camera name' }) ?? written;
        },
      },
    };
  });
  return { images: await load(exporting('imagefast_transcode', 'imagefast_camera_jpeg', 'imagefast_camera_name')), instances };
}

test('a narrow box that is to be covered gets room for its whole height', async (t) => {
  let capacity;
  const { images } = await stand(t, 1000, 1000, ({ name, rest }) => {
    if (name === 'thumbnail') capacity = rest[4];
  });
  await images.thumbnail(EMPTY, { width: 100, height: 500, cover: true });
  assert.ok(capacity >= 100 * 500 * 4);
});

test('calls that wait when the module stops half way go to a new instance', async (t) => {
  for (const stop of [new WebAssembly.RuntimeError('unreachable'), new RangeError('stack')]) {
    const used = [];
    let first = true;
    const { images, instances } = await stand(t, 10, 10, ({ self }) => {
      used.push(self.id);
      if (first) {
        first = false;
        throw stop;
      }
    });
    const results = await Promise.allSettled([images.probe(EMPTY), images.probe(EMPTY), images.probe(EMPTY)]);
    assert.equal(results[0].reason.code, 'trapped');
    assert.equal(results[0].reason.cause, stop);
    assert.deepEqual(
      results.slice(1).map((r) => r.status),
      ['fulfilled', 'fulfilled'],
    );
    assert.deepEqual(used, [0, 1, 1]);
    assert.equal(instances[1].live.size, 0);
  }
});

test('all memory is given back after success and after an error', async (t) => {
  let status = 1;
  const { images, instances } = await stand(t, 10, 10, () => status);
  await images.thumbnail(EMPTY, { width: 5 });
  status = -1;
  await assert.rejects(images.probe(EMPTY), { code: 'malformed' });
  assert.equal(instances.length, 1);
  assert.equal(instances[0].live.size, 0);
});

test('a file that is larger than expected gets a larger buffer', async (t) => {
  const { images } = await stand(t, 10, 10, ({ name, rest }) => (name === 'transcode' ? (rest[6] < 100_000 ? -4 : 90_000) : 1));
  assert.equal((await images.transcode(EMPTY, { width: 10 })).file.length, 90_000);
});

test('unknown types and boxes without a width are refused, and numbers are kept in range', async (t) => {
  const calls = [];
  const { images } = await stand(t, 10, 10, (call) => void calls.push(call));
  await assert.rejects(images.transcode(EMPTY, { width: 10, type: 'image/heic' }), { code: 'unsupported' });
  for (const box of [{}, { width: 0 }, { width: -5 }, { width: 5, height: -1 }]) await assert.rejects(images.thumbnail(EMPTY, box), RangeError);
  assert.equal(calls.length, 0);
  await images.transcode(EMPTY, { width: Infinity, height: 0.5, quality: -1 });
  assert.deepEqual(calls.at(-1).rest.slice(0, 5), [2 ** 32 - 1, 1, 0, 0, 0]);
  for (const [options, flags] of [
    [{ cover: true }, 1],
    [{ cameraJpeg: false }, 2],
    [{ cover: true, cameraJpeg: false }, 3],
    [{ cameraJpeg: true }, 0],
  ]) {
    await images.thumbnail(EMPTY, { width: 10, ...options });
    assert.equal(calls.at(-1).rest[2], flags);
  }
});

test('files come as any kind of buffer', async (t) => {
  const seen = [];
  const { images } = await stand(t, 10, 10, ({ bytes }) => void seen.push([...bytes.slice(0, 8)]));
  const { buffer } = Uint8Array.of(1, 2, 3, 4);
  for (const file of [buffer, new DataView(buffer, 1, 2), new Uint16Array(buffer, 2, 1)]) await images.probe(file);
  assert.deepEqual(seen, [
    [1, 2, 3, 4],
    [2, 3],
    [3, 4],
  ]);
});

test('what a RAW file lacks is no error, but what a module lacks is', async (t) => {
  let status;
  const calls = [];
  const { images } = await stand(t, 30, 20, (call) => (calls.push(call), status));
  assert.equal(await images.cameraName(EMPTY), 'Leica M8');
  status = 5;
  const jpeg = await images.cameraJpeg(EMPTY, 1024.5);
  assert.deepEqual([jpeg.file.length, jpeg.width, calls.at(-1).rest[0]], [5, 30, 1024]);
  await images.cameraJpeg(EMPTY);
  assert.equal(calls.at(-1).rest[0], 0);
  status = -2;
  assert.equal(await images.cameraName(EMPTY), '');
  assert.equal(await images.cameraJpeg(EMPTY), null);
  status = -1;
  await assert.rejects(images.cameraJpeg(EMPTY), { code: 'malformed' });
  const other = await load(exporting('imagefast_probe'));
  for (const name of ['cameraJpeg', 'cameraName', 'transcode']) await assert.rejects(other[name](EMPTY, { width: 1 }), { code: 'unsupported' });
});

test('a header that claims more pixels than the module takes is refused before the module decodes', async (t) => {
  const calls = [];
  const { images } = await stand(t, 20000, 20000, ({ name }) => {
    calls.push(name);
  });
  await assert.rejects(images.thumbnail(EMPTY, { width: 64 }), { code: 'too-large' });
  await assert.rejects(images.transcode(EMPTY, { width: 64, type: 'image/jpeg' }), { code: 'too-large' });
  assert.deepEqual(calls, ['probe', 'probe']);
});

test('a header that claims a large picture does not take all the memory for it in advance', async (t) => {
  const grow = t.mock.method(WebAssembly.Memory.prototype, 'grow');
  const { images } = await stand(t, 16384, 16384);
  await images.thumbnail(EMPTY, { width: 64 });
  const most = Math.max(...grow.mock.calls.map((call) => call.arguments[0] * 65536));
  assert.ok(most <= 257 * 2 ** 20, `${most} bytes in one step`);
});

test('buffers and modules from another realm load without a response', async () => {
  const bytes = Array.from(EMPTY);
  const buffer = vm.runInNewContext('new Uint8Array(bytes).buffer', { bytes });
  const module = vm.runInNewContext('new WebAssembly.Module(new Uint8Array(bytes))', { bytes });
  assert.ok(await load(buffer));
  assert.ok(await load(module));
});
