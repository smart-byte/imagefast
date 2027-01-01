import { shrink } from './library.js';
import { $, bytes as size, CALM, NEEDS } from './tools.js';

const NAMES = { webp: 'WebP', jxl: 'JPEG XL' };
const REASONS = {
  malformed: 'This file is damaged.',
  unsupported: 'Not a picture that the library reads.',
  heic: 'HEIC files are compressed with HEVC, which is patented, so this page leaves them out. You can build them in.',
  'too-large': 'This picture is too large for a browser tab.',
  'out-of-memory': 'This tab has not enough memory for it.',
  load: `The library did not load. ${NEEDS}`,
};
const LARGEST = 1e9;

export function drop(root) {
  const [photo, line, red, label] = ['photo', 'line', 'scale', 'label'].map((n) => $(`.try-${n}`, root));
  const [sample, save, status] = ['[data-act="sample"]', '[data-act="save"]', '[role="status"]'].map((s) => $(s, root));
  const say = (values) => {
    for (const [name, text] of Object.entries(values)) $(`[data-say="${name}"]`, root).textContent = text;
  };
  let share = Number(root.dataset.share);
  let latest = 0;

  function scale() {
    const [side, pad] = [Math.sqrt(Math.min(1, share)), parseFloat(getComputedStyle(root).fontSize)];
    const [w, h] = [side * root.clientWidth, side * root.clientHeight];
    red.style.width = red.style.height = `${side * 100}%`;
    const inside = label.offsetWidth + 2 * pad < w && root.clientHeight - label.offsetTop + pad / 2 < h;
    // A result that is nearly as large as the file would bury the page, so only its outline is drawn.
    const large = side > 0.52;
    label.style.right = `${inside || large ? pad : Math.min(w + pad, root.clientWidth - label.offsetWidth - pad)}px`;
    label.classList.toggle('is-inside', inside && !large);
    red.classList.toggle('is-large', large);
  }

  /** The new picture wipes the old one away, unless another file has been dropped since. */
  async function show(url, mine) {
    const next = new Image();
    next.alt = '';
    next.src = url;
    await next.decode();
    if (mine !== latest) return;
    photo.append(next);
    const timing = { duration: CALM ? 0 : 800, easing: 'cubic-bezier(0.65, 0, 0.35, 1)' };
    line.animate([{ transform: 'none' }, { transform: `translateX(${root.clientWidth}px)` }], timing);
    await next.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0)' }], timing).finished;
    while (next.previousElementSibling) next.previousElementSibling.remove();
  }

  async function run(name, get) {
    const mine = ++latest;
    root.dataset.state = 'busy';
    save.hidden = true; // the link of the previous file must not download under this one's name
    say({ time: 'Loading', how: 'the library, 2 MB, once' });
    let length = 0;
    try {
      const bytes = await get();
      length = bytes.length;
      const { made, time, camera } = await shrink(bytes, { width: 1600, type: 'image/webp', quality: 80, cameraJpeg: false }, () => {
        if (mine === latest) say({ time: 'Working', how: 'on one thread of this tab' });
      });
      if (mine !== latest) return;
      const url = URL.createObjectURL(new Blob([made.file], { type: 'image/webp' }));
      const took = time < 999.5 ? `${Math.round(time)} ms` : `${(time / 1000).toFixed(1)} s`;
      const small = size(made.file.length);
      share = made.file.length / length;
      say({
        what: `One ${NAMES[made.format] ?? made.format.toUpperCase()} ${made.format === 'raw' ? 'photo' : 'file'}`,
        in: size(length),
        about: `${camera || name}, ${made.sourceWidth} × ${made.sourceHeight}`,
        out: small,
        scale:
          share < 1 ? `${made.width} × ${made.height}. In red: ${share < 0.01 ? 'under 1' : Math.round(share * 100)} % of the file.` : 'It was small already.',
        time: took,
      });
      status.textContent = `${name}, ${size(length)}, became a WebP of ${small} in ${took}.`;
      URL.revokeObjectURL(save.href);
      save.href = url;
      save.download = `${name.replace(/\.[^.]*$/, '')}.webp`;
      save.hidden = false;
      if (document.activeElement === sample) save.focus();
      sample.hidden = true;
      root.dataset.state = 'done';
      scale();
      await show(url, mine);
    } catch (error) {
      if (mine !== latest) return;
      const reason = REASONS[error.message] ?? 'Something went wrong. Please try another file.';
      root.dataset.state = 'bad';
      save.hidden = true;
      say({ time: 'Sorry.', how: reason, what: 'This file', in: length ? size(length) : '', about: name });
      status.textContent = reason;
    }
  }
  const open = (file) =>
    run(file.name, async () => {
      if (file.size > LARGEST) throw new Error('too-large');
      return new Uint8Array(await file.arrayBuffer());
    });

  sample.onclick = () =>
    run(sample.dataset.name, async () => {
      const response = await fetch(sample.dataset.file);
      if (!response.ok) throw new Error('load');
      return new Uint8Array(await response.arrayBuffer());
    });
  $('input', root).onchange = (e) => {
    if (e.target.files[0]) open(e.target.files[0]);
    e.target.value = '';
  };

  const veil = $('.veil');
  addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    veil.hidden = false;
  });
  veil.ondragleave = veil.onclick = () => (veil.hidden = true);
  addEventListener('drop', (e) => {
    if (veil.hidden) return;
    e.preventDefault();
    veil.hidden = true;
    if (!e.dataTransfer.files[0]) return;
    root.scrollIntoView();
    open(e.dataTransfer.files[0]);
    window.umami?.track('demo', { action: 'drop' });
  });
  return { fit: scale };
}
