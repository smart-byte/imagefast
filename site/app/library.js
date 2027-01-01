let worker;
let last = 0;
const waits = new Map();

function start() {
  worker = new Worker(new URL('worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    const wait = waits.get(data.id);
    if (data.working) return wait.working();
    waits.delete(data.id);
    if (data.error) wait.fail(new Error(data.error));
    else wait.done(data);
  };
  worker.onerror = () => {
    for (const { fail } of waits.values()) fail(new Error('load'));
    waits.clear();
    worker.terminate();
    worker = undefined;
  };
}

/**
 * Has imagefast make a file out of `bytes`, which are gone afterwards, in a worker that loads the library on the first call.
 * `working` is called when that is done. The message of an error is a code of loader.js, `heic` or `load`.
 */
export function shrink(bytes, options, working = () => {}) {
  if (!worker) start();
  return new Promise((done, fail) => {
    waits.set(++last, { done, fail, working });
    worker.postMessage({ id: last, bytes, options }, [bytes.buffer]);
  });
}
