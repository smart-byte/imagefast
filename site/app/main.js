import { drop } from './drop.js';
import { formats, sheet } from './formats.js';
import { hero } from './hero.js';
import { portable } from './portable.js';
import { race } from './race.js';
import { $, $$, clamp } from './tools.js';

/** Fine noise keeps the dark light of the first screen free of bands. */
function grain() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 160;
  const g = canvas.getContext('2d');
  const dots = g.createImageData(160, 160);
  for (let i = 0; i < dots.data.length; i += 4) dots.data.set(Math.random() < 0.5 ? [0, 0, 0, Math.random() * 26] : [255, 200, 180, Math.random() * 7], i);
  g.putImageData(dots, 0, 0);
  document.documentElement.style.setProperty('--grain', `url(${canvas.toDataURL()})`);
}

/** The four words of the first screen stay in sight, and each line fills up while its chapter passes. */
function bar(root, row) {
  const words = $$('a', root);
  const chapters = words.map((word) => $(word.hash));
  let asked = 0;
  const update = () => {
    asked = 0;
    root.classList.toggle('is-shown', row.getBoundingClientRect().top < 0);
    const tops = chapters.map((chapter) => chapter.getBoundingClientRect().top);
    tops.push(chapters.at(-1).getBoundingClientRect().bottom);
    for (const [i, word] of words.entries()) {
      const fill = clamp((innerHeight / 2 - tops[i]) / (tops[i + 1] - tops[i]));
      word.style.setProperty('--fill', fill.toFixed(3));
      word.classList.toggle('is-reached', fill > 0);
    }
  };
  addEventListener('scroll', () => (asked ||= requestAnimationFrame(update)), { passive: true });
  addEventListener('resize', update);
  update();
}

function copying() {
  for (const code of $$('.code')) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Copy';
    button.setAttribute('aria-live', 'polite');
    button.dataset.umamiEvent = 'copy';
    button.dataset.umamiEventItem = code.closest('section[id]').id;
    button.onclick = async () => {
      const done = await navigator.clipboard.writeText($('pre', code).textContent).then(
        () => true,
        () => false,
      );
      button.textContent = done ? 'Copied' : 'Select it';
      setTimeout(() => (button.textContent = 'Copy'), 1600);
    };
    code.append(button);
  }
}

/** Calls `seen` when `element` comes into view and `gone` when it leaves. */
function watch(element, options, seen, gone = () => {}) {
  const observer = new IntersectionObserver((entries) => (entries.at(-1).isIntersecting ? seen() : gone()), options);
  observer.observe(element);
  return observer;
}
const resized = (element, fit) => new ResizeObserver(fit).observe(element);

for (const link of $$('a[data-to]')) Object.assign(link.dataset, { umamiEvent: 'outbound', umamiEventTo: link.dataset.to });
copying();
sheet($('.get-how'));
formats($('.formats'));
portable($('.portable'));
bar($('.bar'), $('.hero-four'));
resized($('.try'), drop($('.try')).fit);

{
  const root = $('.race');
  let part;
  let wanted = false;
  let loading = false;
  const near = watch(root, { rootMargin: '100%' }, async () => {
    if (part || loading) return;
    loading = true;
    try {
      part = race(root, (await (await fetch('/race.json')).json()).files);
    } catch {
      return; // still watching: coming near the section again tries once more
    } finally {
      loading = false;
    }
    near.disconnect();
    resized($('.race-wall', root), part.fit);
    if (wanted) part.play();
  });
  const wall = $('.race-wall', root);
  watch(wall, { threshold: 0.4 }, () => {
    if (wanted) return;
    wanted = true;
    part?.play();
  });
}

// The first screen draws its letters itself, so it waits for the fonts, but not for long.
const fonts = ['600 20px "IF Display"', '700 20px "IF Mono"'].map((font) => document.fonts.load(font));
await Promise.race([Promise.allSettled(fonts), new Promise((done) => setTimeout(done, 2500))]);
grain();
const wall = $$('.format').map((format) => [$('h3', format).textContent, ...$$('dd span', format).map((library) => library.textContent)]);
const first = hero(
  $('.hero'),
  wall.filter((names) => names.length > 1),
);
resized($('.hero'), first.fit);
watch($('.hero'), {}, first.play, first.pause);
