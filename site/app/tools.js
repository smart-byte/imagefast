export const $ = (selector, from = document) => from.querySelector(selector);
export const $$ = (selector, from = document) => [...from.querySelectorAll(selector)];
export const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const SERIF = '"IF Display", "Times New Roman", serif';
export const MONO = '"IF Mono", ui-monospace, Menlo, monospace';
/** The scripts use Array.at, workers are modules and the library needs SIMD. */
export const NEEDS = 'This demo needs Chrome 92, Firefox 114, Safari 16.4 or a later one.';

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const span = (t, a, b) => clamp((t - a) / (b - a));
export const mix = (a, b, x) => a + (b - a) * x;
export const bytes = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`);

/** Calls `step` with the seconds since the last frame until it returns false. The result starts it again. */
export function loop(step) {
  let id = 0;
  let last;
  const tick = (now) => {
    const passed = Math.max(0, now - last) / 1000;
    last = now;
    id = step(Math.min(0.05, passed), passed) ? requestAnimationFrame(tick) : 0;
  };
  return () => {
    if (id) return;
    last = performance.now();
    id = requestAnimationFrame(tick);
  };
}

/** Makes `canvas` as sharp as the screen and gives a context that draws in CSS pixels. */
export function sharp(canvas, w, h) {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  [canvas.width, canvas.height] = [Math.round(w * dpr), Math.round(h * dpr)];
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return g;
}

/** Shows one of `panels` at a time, chosen in `list` by click or with the arrow keys. The result chooses by number. */
export function tabs(list, buttons, panels, chosen = () => {}) {
  const choose = (n) => {
    for (const [i, b] of buttons.entries()) {
      b.setAttribute('aria-selected', i === n);
      b.tabIndex = i === n ? 0 : -1;
      panels[i].hidden = i !== n;
    }
    chosen(n);
  };
  list.setAttribute('role', 'tablist');
  for (const [i, b] of buttons.entries()) {
    b.id ||= `tab-${panels[i].id}`;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', panels[i].id);
    panels[i].setAttribute('role', 'tabpanel');
    panels[i].setAttribute('aria-labelledby', b.id);
    b.onclick = (e) => {
      e.preventDefault();
      choose(i);
    };
  }
  list.onkeydown = (e) => {
    const [at, end] = [buttons.indexOf(document.activeElement), buttons.length - 1];
    const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: end, ' ': at }[e.key];
    if (at < 0 || to === undefined) return;
    e.preventDefault();
    const n = to < 0 ? end : to > end ? 0 : to;
    buttons[n].focus();
    choose(n);
  };
  choose(0);
  return choose;
}
