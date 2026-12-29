import { shrink } from './library.js';
import { $, CALM, NEEDS } from './tools.js';

const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** Lets this browser make the file that a Mac and Linux made, and holds the checksums against each other. */
export function portable(root) {
  const mine = $('.window.is-mine', root);
  const [button, sum, says] = ['button', '.sum', '[role="status"]'].map((s) => $(s, mine));
  const { file, sum: expected } = root.dataset;

  async function type(text) {
    for (let i = 1; i <= text.length; i++) {
      sum.textContent = text.slice(0, i);
      if (!CALM) await wait(30);
    }
  }
  button.onclick = async function make() {
    // Not `disabled`, which would take the focus away.
    button.onclick = null;
    button.setAttribute('aria-disabled', 'true');
    button.textContent = 'Loading 2 MB';
    try {
      const response = await fetch(file);
      if (!response.ok) throw new Error('load');
      const options = { width: 1024, height: 1024, type: 'image/webp', quality: 80 };
      const { made } = await shrink(new Uint8Array(await response.arrayBuffer()), options, () => (button.textContent = 'Working'));
      const result = hex(await crypto.subtle.digest('SHA-256', made.file));
      const same = result === expected;
      const picture = new Image(made.width, made.height);
      picture.alt = 'The same purple orchid';
      picture.src = URL.createObjectURL(new Blob([made.file], { type: 'image/webp' }));
      const focused = document.activeElement === button;
      button.replaceWith(picture);
      picture.tabIndex = -1;
      if (focused) picture.focus();
      sum.hidden = false;
      mine.dataset.state = same ? 'same' : 'other';
      await type(result.slice(0, 10));
      says.textContent = same
        ? 'Made in this tab just now. The same bytes.'
        : 'Made in this tab just now, and it differs. Please tell us which browser you use.';
    } catch {
      button.onclick = make;
      button.removeAttribute('aria-disabled');
      button.textContent = 'Try again';
      says.textContent = `That did not work. ${NEEDS}`;
    }
  };
}
