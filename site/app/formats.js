import { $, $$, tabs } from './tools.js';

/** Builds the tabs for a list of `section`s with a heading each. */
export function sheet(root) {
  const panels = $$('section', root);
  const list = document.createElement('div');
  list.className = 'tabs';
  list.setAttribute('aria-label', root.dataset.label);
  const buttons = panels.map((panel) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = $('h3', panel).textContent;
    return button;
  });
  list.append(...buttons);
  root.prepend(list);
  tabs(list, buttons, panels);
}

export function formats(root) {
  const [names, panels] = [$$('.format-names a', root), $$('.format', root)];
  const [endings, call] = [$$('mark', root), $('[data-heic]', root)];
  const usual = call.textContent;
  sheet($('.format-call', root));
  const choose = tabs($('.format-names', root), names, panels, (n) => {
    for (const e of endings) e.textContent = panels[n].dataset.ending;
    call.textContent = panels[n].id === 'heic' ? call.dataset.heic : usual;
  });
  const asked = panels.findIndex((panel) => `#${panel.id}` === location.hash);
  if (asked < 0) return;
  choose(asked);
  // The browser goes to the sheet by itself, which hides the names, and does so until the page is complete.
  addEventListener('load', () => root.scrollIntoView(), { once: true });
}
