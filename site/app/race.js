import { $, CALM, clamp, MONO, sharp } from './tools.js';

/** How the 120 photos lie in the picture. */
const [ACROSS, DOWN] = [12, 10];
const GAP = 2;
const MIDDLE = 6;

/** Replays in real time how long both sides took for each of `files`: format, our milliseconds, those of the others. */
export function race(root, files) {
  const canvas = $('.race-wall canvas', root);
  const picture = new Image();
  picture.src = canvas.dataset.src;
  const ends = (column) => files.reduce((all, file) => [...all, (all.at(-1) ?? 0) + file[column] / 1000], []);
  const sides = [
    { done: ends(2), clock: $('.race-clock.is-others', root), flash: '#f3eadd' },
    { done: ends(1), clock: $('.race-clock.is-ours', root), flash: '#ff3022' },
  ];
  const last = sides[0].done.at(-1);
  const count = files.length;
  let [W, H, g, start, id] = [0, 0, null, CALM ? -Infinity : Infinity, 0];

  function draw(now) {
    if (!g) return true;
    const t = (now - start) / 1000;
    g.clearRect(0, 0, W, H);
    const wide = (W - MIDDLE) / 2;
    const shapes = [6, 8, 10, 12, 15, 20].map((cols) => ({ cols, off: Math.abs(Math.log(wide / cols / (H / (count / cols)) / 1.5)) }));
    const { cols } = shapes.sort((a, b) => a.off - b.off)[0];
    const [cw, ch] = [wide / cols, H / (count / cols)];
    const [sw, sh] = [picture.naturalWidth / ACROSS, picture.naturalHeight / DOWN];
    const k = Math.min(sw / (cw - GAP), sh / (ch - GAP));
    const [w, h] = [(cw - GAP) * k, (ch - GAP) * k];
    g.textAlign = 'center';
    g.font = `500 ${clamp(cw * 0.21, 7, 13)}px ${MONO}`;
    for (const [n, side] of sides.entries()) {
      for (let i = 0; i < count; i++) {
        const [x, y] = [n * (wide + MIDDLE) + (i % cols) * cw, Math.floor(i / cols) * ch];
        const age = t - side.done[i];
        if (!(age >= 0) || !sw) {
          g.fillStyle = '#17100e';
          g.fillRect(x, y, cw - GAP, ch - GAP);
          g.fillStyle = '#5a4d45';
          g.fillText(files[i][0].toUpperCase(), x + (cw - GAP) / 2, y + ch / 2 + 3);
          continue;
        }
        g.drawImage(picture, (i % ACROSS) * sw + (sw - w) / 2, Math.floor(i / ACROSS) * sh + (sh - h) / 2, w, h, x, y, cw - GAP, ch - GAP);
        const flash = 0.8 * Math.exp(-age / 0.07);
        if (flash < 0.02) continue;
        g.globalAlpha = flash;
        g.fillStyle = side.flash;
        g.fillRect(x, y, cw - GAP, ch - GAP);
        g.globalAlpha = 1;
      }
      side.clock.textContent = `${clamp(t, 0, side.done.at(-1)).toFixed(2)} s`;
    }
    root.classList.toggle('is-running', t < last);
    return t < last + 0.6;
  }
  const tick = (now) => {
    id = draw(now) ? requestAnimationFrame(tick) : 0;
  };

  async function play() {
    await picture.decode().catch(() => {});
    if (CALM) return draw(performance.now());
    start = performance.now() + 900;
    if (!id) id = requestAnimationFrame(tick);
  }
  $('[data-act="again"]', root).onclick = play;
  return {
    fit() {
      [W, H] = [canvas.clientWidth, canvas.clientHeight];
      g = sharp(canvas, W, H);
      draw(performance.now());
    },
    play,
  };
}
