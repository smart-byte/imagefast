import { load } from '../loader.js';

let library;
onmessage = async ({ data: { id, bytes, options } }) => {
  let images, format;
  try {
    library ??= load(fetch('../imagefast.wasm'));
    images = await library;
    postMessage({ id, working: true });
    format = (await images.probe(bytes)).format;
    const before = performance.now();
    const made = await images.transcode(bytes, options);
    const time = performance.now() - before;
    postMessage({ id, made, time, camera: format === 'raw' ? await images.cameraName(bytes) : '' }, [made.file.buffer]);
  } catch (error) {
    if (!images) library = undefined;
    postMessage({ id, error: images ? (format === 'heic' ? 'heic' : (error.code ?? 'failed')) : 'load' });
  }
};
