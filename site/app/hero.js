import { liquid } from './liquid.js';
import { $, CALM, clamp, loop, mix, MONO, SERIF, sharp, span } from './tools.js';

const HOLD = 0.6;
/** Where the light comes from while no pointer moves it. */
const REST = [-0.42, -0.72];
const STANDS = 2;
/** How round the edges of the standing name are: enough to look wet, too little to eat the serifs. */
const WET = 9;
/** Frames longer than this many seconds are too slow: then the picture gets coarser. */
const SLOW = 0.045;

const out = (x, p = 4) => 1 - (1 - clamp(x)) ** p;
const into = (x, p = 3) => clamp(x) ** p;
const both = (x) => (clamp(x) < 0.5 ? 4 * clamp(x) ** 3 : 1 - (2 - 2 * clamp(x)) ** 3 / 2);
/** The blur of three box filters of radius `r`, as the width of a bell curve. */
const bell = (r) => Math.sqrt((((2 * r) / 1.75 + 1) ** 2 - 1) / 4);

/** Lets the names in `wall`, one list per format, melt into the title. */
export function hero(root, wall) {
  const [glow, formats, wet, labels] = ['glow', 'wall', 'liquid', 'names'].map((n) => $(`.hero-${n}`, root));
  const [title, link] = [$('.hero-name', root), $('.hero-lead a', root)];
  const able = CanvasRenderingContext2D.prototype.roundRect && !matchMedia('(forced-colors: active)').matches;
  const goo = able && liquid(wet);
  if (!goo) {
    root.classList.remove('is-waiting');
    return { fit() {}, play() {}, pause() {} };
  }
  // Who comes back or wants another part of the page has no use for the opening.
  const again = performance.getEntriesByType('navigation')[0]?.type === 'back_forward';
  let t = CALM || again || location.hash ? 99 : -HOLD;
  const finger = { x: 0, y: 0, at: null, r: 0, speed: 0, rest: 0 };
  let light = REST;
  let [W, H, unit, brick, name, bricks, front, ink] = [0, 0, 1, 12, null, [], null, []];
  /** The clicks on the name, and when the light last flared up. */
  let [hits, flared] = [[], STANDS];
  /** The link that the name bleeds on while the pointer is there. */
  const word = { on: false, at: 0, much: 0 };
  let [labelled, dropped, lost, seen, coarse, slow] = [true, true, false, true, 1, 0];

  root.classList.add('is-wet');
  root.classList.toggle('is-waiting', t < STANDS);
  wet.addEventListener('webglcontextlost', () => {
    lost = true;
    root.classList.remove('is-wet', 'is-waiting');
  });

  function fit() {
    if (lost) return;
    [W, H] = [root.clientWidth, root.clientHeight];
    const box = root.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(title.firstChild);
    const rect = range.getBoundingClientRect();
    const size = parseFloat(getComputedStyle(title).fontSize);
    name = { x: rect.left - box.left, y: $('i', title).getBoundingClientRect().bottom - box.top, w: rect.width, size };
    name.thin = (WET * Math.max(name.w, 620)) / 1700;

    const top = 60;
    const cols = W > H * 1.1 ? 4 : W > H * 0.75 ? 3 : 2;
    const [cw, ch] = [W / cols, (H - top) / (wall.length / cols)];
    unit = Math.min(cw / 470, ch / 300);
    brick = Math.max(11, 33 * unit);
    const g = sharp(formats, W, H);
    front = sharp(labels, W, H);
    front.font = `700 ${brick}px ${MONO}`;
    front.textAlign = g.textAlign = 'center';
    g.font = `600 ${148 * unit}px ${SERIF}`;
    g.fillStyle = '#f3eadd';
    bricks = wall.flatMap(([format, ...libraries], i) => {
      const [x, y] = [((i % cols) + 0.5) * cw, top + (Math.floor(i / cols) + 0.5) * ch];
      g.fillText(format.toUpperCase(), x, y - 6 * unit);
      return libraries.map((text, k) => ({
        text,
        x,
        y: y + 20 * unit + brick * (0.75 + k * 1.75),
        w: front.measureText(text).width + brick * 0.8,
        h: brick * 1.5,
      }));
    });
    const order = [...bricks].sort((a, b) => a.x - b.x || a.y - b.y);
    for (const [n, b] of order.entries()) {
      b.goal = { x: name.x + ((n + 0.5) / order.length) * name.w, y: name.y - size * (0.16 + 0.19 * ((n * 7) % 3)) };
      b.goes = mix(0.62, 0.98, ((n * 5) % order.length) / (order.length - 1));
      b.fell = false;
    }
    const dpr = Math.min(devicePixelRatio || 1, 2) * coarse;
    goo.size(W, H, dpr, Math.min(dpr, Math.max(1, 1.3 / bell(name.thin))));
    labelled = dropped = true;
    ink = inside();
    if (t > STANDS) stand();
    draw();
  }

  const letters = (g) => {
    g.font = `600 ${name.size}px ${SERIF}`;
    g.letterSpacing = `${-0.008 * name.size}px`;
    g.fillText('IMAGEFAST', name.x, name.y);
  };
  const stand = () => goo.pour('name', bell(name.thin), letters);
  /** Places in the thick parts of the letters: the full pixels of a tiny picture of the name. */
  function inside() {
    const g = document.createElement('canvas').getContext('2d');
    const step = name.size / 20;
    const [w, h] = ([g.canvas.width, g.canvas.height] = [Math.ceil(name.w / step), 20]);
    g.setTransform(1 / step, 0, 0, 1 / step, -name.x / step, h - name.y / step);
    letters(g);
    const { data } = g.getImageData(0, 0, w, h);
    const places = [];
    for (let i = 0; i < w * h; i++) if (data[i * 4 + 3] > 250) places.push([name.x + ((i % w) + 0.5) * step, name.y - (h - 0.5 - Math.floor(i / w)) * step]);
    return places;
  }

  /** A drop that flies towards `angle` and pulls a tail behind it. */
  function drop(g, x, y, r, angle, tail) {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.beginPath();
    g.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
    g.bezierCurveTo(-r * 0.7, r, -r - tail * 0.45, r * 0.3, -r - tail, 0);
    g.bezierCurveTo(-r - tail * 0.45, -r * 0.3, -r * 0.7, -r, 0, -r);
    g.fill();
    g.restore();
  }
  function molten(g) {
    for (const b of bricks) {
      const m = both(span(t, b.goes - 0.2, b.goes + 0.14));
      const p = into(span(t, b.goes, b.goes + 0.7), 2.2);
      if (p >= 1) continue;
      const [x, y] = [mix(b.x, b.goal.x, p), mix(b.y, b.goal.y, p) + Math.sin(p * Math.PI) * 46 * unit];
      const r = Math.sqrt((b.w * b.h) / Math.PI) * mix(1, 0.5, p);
      if (m < 1) {
        const [w, h] = [mix(b.w, r * 1.6, m), mix(b.h, r * 1.6, m)];
        g.beginPath();
        g.roundRect(x - w / 2, y - h / 2, w, h, mix(brick * 0.12, h / 2, m));
        g.fill();
      }
      if (m > 0.4) drop(g, x, y, r * span(m, 0.4, 1), Math.atan2(b.goal.y - b.y, b.goal.x - b.x), r * 5 * Math.sin(p * Math.PI));
    }
  }

  /** The drops of a hit fly up and fall back into the letters. */
  function thrown(g) {
    for (const { x, y, at, drops } of hits)
      for (const { r, lasts, to } of drops) {
        const u = (t - at) / lasts;
        if (u >= 1) continue;
        const up = 4.5 * name.size * lasts ** 2;
        const [dx, dy] = [to[0] - x, to[1] - y - up * (1 - 2 * u)];
        const tail = Math.min((Math.hypot(dx, dy) / lasts) * 0.06, r * 5);
        drop(g, mix(x, to[0], u), mix(y, to[1], u) - up * u * (1 - u), r * span(u, 0, 0.05) * span(u, 1, 0.94), Math.atan2(dy, dx), tail);
      }
  }

  /** The name bleeds on the word: a thread falls from it on the line under the word, which swells up and drips. */
  function bleed(g) {
    const [since, r] = [t - word.at, 9 * unit * word.much];
    const [box, { left, bottom, width }] = [root, link].map((e) => e.getBoundingClientRect());
    const [x, y] = [left - box.left, bottom - box.top];
    const far = ([at]) => Math.abs(at - x - width / 2);
    const [from = [x, name.y]] = ink.filter((spot) => spot[1] > name.y - 0.1 * name.size).sort((a, b) => far(a) - far(b));
    const hit = clamp(from[0], x, x + width);
    const [dx, dy] = [hit - from[0], y - from[1]];
    const fall = (since % 1.6) / 0.28;
    const [head, end] = [span(fall, 0, 1) ** 2, span(fall, 0.6, 1.6) ** 2];
    drop(g, from[0] + dx * head, from[1] + dy * head, r * span(fall, 0, 0.3) * span(end, 1, 0.6), Math.atan2(dy, dx), Math.hypot(dx, dy) * (head - end));
    const [wide, thick] = [out(span(since, 0.24, 0.6), 3), r * (0.6 + 0.7 * Math.exp(-Math.abs((since % 1.6) - 0.3) / 0.07))];
    g.beginPath();
    g.roundRect(mix(hit, x, wide), y - thick, width * wide, thick * 2, thick);
    g.fill();
    for (let k = 0; k < 4; k++) {
      const turn = (since - 0.4 - k * 0.32) / 1.28;
      if (turn < 0) continue;
      const some = ((Math.floor(turn) * 4 + k) * 0.618) % 1;
      const [grown, fell] = [out(span(turn % 1, 0, 0.4), 2), span(turn % 1, 0.4, 1)];
      const size = r * mix(0.75, 1.1, (some * 7) % 1) * grown;
      drop(
        g,
        mix(x + r, x + width - r, some),
        y + r * 0.7 * grown + 170 * unit * fell * fell,
        size * (1 - fell ** 4),
        Math.PI / 2,
        size * 6 * Math.min(1, fell * 2.5),
      );
    }
  }

  function draw() {
    const red = out(span(t, 0.04, 0.3), 2);
    const color = [162, 152, 140].map((c, i) => mix(c, [255, 48, 34][i], red));
    glow.style.opacity = 0.2 + 0.54 * span(t, 0.4, STANDS) + 0.26 * Math.exp(-Math.max(0, t - flared) / 0.35) * (t > STANDS);
    formats.style.opacity = 1 - span(t, 0.55, 1.15);
    const melting = t > 0.42;
    // After the last label is gone, its canvas is left alone.
    if (t < 1 || labelled) front.clearRect(0, 0, W, H);
    labelled = t < 1;
    for (const b of labelled ? bricks : []) {
      const visible = 1 - span(t, b.goes - 0.2, b.goes - 0.04);
      if (visible <= 0) continue;
      if (!melting) {
        front.fillStyle = `rgb(${color})`;
        front.beginPath();
        front.roundRect(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, brick * 0.12);
        front.fill();
      }
      front.globalAlpha = visible;
      front.fillStyle = '#0c0807';
      front.fillText(b.text, b.x, b.y + brick * 0.345);
      front.globalAlpha = 1;
    }

    const heat = both(span(t, 0.45, 0.85));
    const p = both(span(t, 1.1, STANDS));
    const [flow, thick] = [13 * heat * unit, mix((40 * name.w) / 1700, name.thin, p)];
    if (t < STANDS) {
      goo.pour('drops', bell(flow), melting ? molten : () => {});
      goo.pour('name', bell(thick), t > 1.1 ? letters : () => {});
    } else if (finger.r > 0.5 || hits.length || word.much || dropped) {
      dropped = finger.r > 0.5 || hits.length > 0 || word.much > 0;
      goo.pour('drops', bell(10 * unit), (g) => {
        if (finger.r > 0.5) drop(g, finger.x, finger.y, finger.r, finger.angle, Math.min(finger.speed * 0.04, 0.22 * name.size));
        thrown(g);
        if (word.much) bleed(g);
      });
    }
    const lies = span(t, 1.35, STANDS);
    goo.shine({
      thick: mix(flow, thick, lies),
      gain: [mix(1, 1.3, span(t, 0.45, 0.85)), mix(0, 1.3, out(span(t, 1.1, 1.55), 1.6)) * mix(1, 0.86, span(t, 1.7, STANDS))],
      color: color.map((c) => c / 255),
      light,
      wet: mix(heat, 0.8, lies),
      swell: 5,
      hits: hits.map(({ x, y, at }) => [x, y, t - at, 0.3 * name.size]).reverse(),
    });
  }

  const wake = loop((dt, passed) => {
    if (lost || !seen) return false;
    slow = passed > SLOW ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 10 && coarse === 1) {
      coarse = 0.5;
      fit();
    }
    const before = t;
    t += dt;
    if (before < STANDS && t >= STANDS) stand();
    root.classList.toggle('is-waiting', t < STANDS - 0.1);
    for (const b of bricks)
      if (!b.fell && t > b.goes + 0.66 && t < STANDS + 1) {
        b.fell = true;
        goo.push(b.goal.x, b.goal.y, 0.13 * name.size, 0.55);
      }
    hits = hits.filter(({ at }) => t - at < 2);
    for (const { at, drops } of hits)
      for (const d of drops)
        if (!d.fell && t - at > d.lasts) {
          d.fell = true;
          goo.push(...d.to, 0.1 * name.size, name.size / 700);
        }

    // The drop runs after the pointer and is only there while it is near the name.
    const goal = finger.at ?? finger;
    const [dx, dy] = [goal.x - finger.x, goal.y - finger.y];
    const follow = 1 - Math.exp(-dt * 11);
    finger.x += dx * follow;
    finger.y += dy * follow;
    finger.speed = Math.hypot(dx, dy) * 11;
    if (finger.speed > 4) finger.angle = Math.atan2(dy, dx);
    const away = Math.hypot(Math.max(name.x - finger.x, 0, finger.x - name.x - name.w), Math.max(name.y - 0.72 * name.size - finger.y, 0, finger.y - name.y));
    // A hit uses it up, and it grows again while the hole closes.
    const near = finger.at ? (hits.length ? span(t, flared + 0.35, flared + 0.6) : 1) * (1 - span(away, 0, 0.22 * name.size)) : 0;
    finger.r += (near * 0.085 * name.size - finger.r) * (1 - Math.exp(-dt * 9));
    if (near && finger.speed > 30) goo.push(finger.x, finger.y, 0.09 * name.size, Math.min(0.22, finger.speed / 6000) * near);

    word.much = mix(word.on, word.much, Math.exp(-dt * (word.on ? 14 : 3)));
    // Less than this is too thin to be seen.
    if (!word.on && word.much < 0.4) word.much = 0;

    const aim = finger.at ? [-0.3 + 2.2 * (finger.x / W - 0.5), -0.72 + 0.5 * (finger.y / H - 0.5)] : REST;
    const turned = light.map((l, i) => mix(l, aim[i], 1 - Math.exp(-dt * 6)));
    const long = Math.hypot(...turned) / Math.hypot(...REST);
    light = turned.map((l) => l / long);
    draw();
    finger.rest = finger.speed > 2 || (finger.r > 0.5 && !finger.at) || word.much ? 0 : finger.rest + dt;
    return t < STANDS + 3 || finger.rest < 2.5;
  });
  root.addEventListener('pointermove', (e) => {
    if (t < STANDS || e.pointerType === 'touch' || CALM) return;
    const box = root.getBoundingClientRect();
    const at = { x: e.clientX - box.left, y: e.clientY - box.top };
    if (!finger.at) Object.assign(finger, at, { r: 0 });
    finger.at = at;
    finger.rest = 0;
    wake();
  });
  root.addEventListener('pointerleave', () => {
    finger.at = null;
    if (t > STANDS) wake();
  });
  title.addEventListener('click', (e) => {
    // More than three hits a second could flash too fast for people with epilepsy.
    if (t - flared < 1 / 3 || lost || CALM) return;
    const box = root.getBoundingClientRect();
    const [x, y] = [e.clientX - box.left, e.clientY - box.top];
    const near = ink.filter(([a]) => Math.abs(a - x) < 1.3 * name.size);
    const some = (a, b) => mix(a, b, Math.random());
    // One drop for each library.
    const drops = bricks.map(() => ({
      r: some(0.03, 0.08) * name.size,
      lasts: some(0.6, 1.1),
      to: near[Math.floor(some(0, near.length))] ?? [x, y],
    }));
    hits.push({ x, y, at: t, drops });
    flared = t;
    goo.push(x, y, 0.2 * name.size, name.size / 310);
    Object.assign(finger, { r: 0, rest: 0 });
    wake();
  });
  const bleeds = (on) => {
    word.on = on;
    link.classList.toggle('is-bleeding', on);
  };
  link.addEventListener('pointerenter', (e) => {
    if (t < STANDS || lost || CALM || e.pointerType === 'touch') return;
    // Who comes back before it has dried up finds it as it was.
    if (!word.much) word.at = t;
    bleeds(true);
    finger.rest = 0;
    wake();
  });
  link.addEventListener('pointerleave', () => bleeds(false));
  // The link does not hear that the pointer has left when its new window opens.
  addEventListener('blur', () => bleeds(false));
  return {
    fit,
    play() {
      seen = true;
      if (t < STANDS || hits.length || word.much) wake();
    },
    pause: () => (seen = false),
  };
}
