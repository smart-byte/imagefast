#!/usr/bin/env node
// Builds imagefast.dev into `site/dist`, or into another folder:
//
//   node site/build.mjs [FOLDER]
//
// Needs `imagefast.wasm` at the top of the repository, built with the command in README.md, or its path in IMAGEFAST_WASM,
// and the page of the JavaScript version: `npm run site:build` in `js`.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from '../imagefast/web/loader.js';

const SITE = dirname(fileURLToPath(import.meta.url));
const REPO = dirname(SITE);
const OUT = resolve(process.argv[2] ?? join(SITE, 'dist'));
const MODULE = process.env.IMAGEFAST_WASM ?? join(REPO, 'imagefast.wasm');
const JS = join(REPO, 'js');

const read = (path) => readFileSync(join(REPO, path), 'utf8');
const insist = (fine, problem) => {
  if (!fine) throw new Error(problem);
};
// The folder is cleared before it is written, so it must not hold the sources or be a parent of them, and it must hold
// nothing but an earlier build (which always writes MARK) or be empty.
const MARK = 'licences.txt';
insist(!(SITE + sep).startsWith(OUT.replace(/\/?$/, sep)), `${OUT} contains the site sources`);
insist(!existsSync(OUT) || !readdirSync(OUT).length || existsSync(join(OUT, MARK)), `${OUT} holds something else`);
insist(existsSync(MODULE), `${MODULE} is missing: README.md has the command that builds it`);
insist(existsSync(join(JS, 'site-dist/index.html')), 'js/site-dist is missing: npm run site:build in js');

const [, version] = read('imagefast/shell/shell.blood').match(/^priv const VERSION: str = "(.*)"$/m);

// What the page says in its own words, and where it is written down.
const flat = (path) => read(path).replace(/\s+/g, ' ');
for (const [path, ...facts] of [
  [
    'README.md',
    'It reads camera RAW, JPEG, PNG, WebP, HEIC, AVIF, JPEG XL, TIFF, PSD, GIF, BMP, ICO, QOI, PNM and TGA, and writes JPEG, WebP, AVIF, JPEG XL, PNG, GIF, BMP, QOI, PNM and TGA.',
    '0.0.26 and Clang',
    `imagefast@v${version} --path imagefast`,
    'releases/latest/download/imagefast-macos-arm64.tar.gz',
    '`macos-arm64` needs macOS 15, `linux-x64` and `linux-arm64` need glibc 2.34, and `web` has the modules.',
    'Tested on Apple silicon, on Linux for ARM with glibc and with musl, on macOS and Linux for Intel under Rosetta, and as WebAssembly.',
    'with three exceptions in WebAssembly: developed RAW files, lossy JPEG XL and a few AVIF files.',
    'Windows is untested',
    'Chrome 91, Firefox 89, Safari 16.4 or later',
    'AVX2 and FMA',
    'mostly 1.1 to 3 times, and 3 to 10 times for developing RAW files and for writing lossy WebP',
    'writes lossless JPEG XL 1.7 times as fast as this library, in files that are 18 % larger',
    'default method 4. With its fastest, method 0, it needs 315 ms, for files that are 9 % larger than ours.',
    "develop the sensor (`decode`, `convert` in the shell), while thumbnails take the camera's JPEG if it is large enough (`thumbnail`, `transcode`)",
    'one file of 5.4 MB for Apple silicon after `strip -x`, or 2.8 MB with gzip',
    'take 7.5 MB against 5.6 MB for this library, both with HEIC',
    'The full WebAssembly module is 5.2 MB, or 2.0 MB with gzip.',
  ],
  ['bench/RESULTS.md', 'takes 698 ms', 'it alone would have taken 30 %', '| jxl-rs 0.8.0 | 1820 ms | 126 ms | 906 ms | 131 ms |'],
  ['js/README.md', 'Zero dependencies, 13 KB gzipped, with opt-in decoders for camera RAW, HEIC, TIFF and PSD.'],
])
  for (const fact of facts) insist(flat(path).includes(fact), `${path} no longer says "${fact}", so check the page`);

const rows = new Map(
  read('bench/RESULTS.md')
    .split('\n')
    .map((line) => line.split('|').map((cell) => cell.trim()))
    .filter((cells) => cells.length > 9 && /^[\d.]+x$/.test(cells[7]))
    .map((cells) => [cells[1], cells]),
);
const won = (column) => [...rows.values()].filter((cells) => parseFloat(cells[column]) > 1).length;
const lost = [...rows.values()].filter((cells) => parseFloat(cells[8]) < 1).map((cells) => cells[1].split(',')[0]);
insist(
  String([...new Set(lost)]) === 'PNG encode,WebP encode,JPEG XL encode,AVIF decode,BMP decode,QOI decode' &&
    rows.get('PNG encode, 12 MP, level 6')[8] === '0.9x',
  'who wins on one core',
);

// Name, ending, the usual libraries, whether it can be written, and the measured jobs with their names in RESULTS.md.
const FORMATS = [
  ['RAW', 'cr3', ['LibRaw'], false, { 'Develop 32 MP': 'RAW to RGB, CR3, 32 MP', 'Preview, 1024 px': "RAW for 1024 px, CR2, the camera's JPEG" }],
  ['JPEG', 'jpg', ['libjpeg-turbo'], true, { 'Read 12 MP': 'JPEG decode, 12 MP', 'Write 12 MP': 'JPEG encode, 12 MP' }],
  ['PNG', 'png', ['libpng', 'zlib-ng'], true, { 'Read 12 MP': 'PNG decode, 12 MP photo', 'Write 12 MP': 'PNG encode, 12 MP, fastest level' }],
  ['WebP', 'webp', ['libwebp'], true, { 'Read 12 MP': 'WebP decode, 12 MP lossy', 'Write 12 MP': 'WebP encode, 12 MP lossy' }],
  ['HEIC', 'heic', ['libheif', 'libde265'], false, { 'Read 12 MP': 'HEIC decode, 12 MP in 48 tiles', 'To JPEG, 1024 px': '12 MP HEIC to 1024 px JPEG' }],
  ['AVIF', 'avif', ['dav1d', 'SVT-AV1'], true, { 'Read 12 MP': 'AVIF decode, 12 MP', 'Write 12 MP': 'AVIF encode, 12 MP' }],
  ['JPEG XL', 'jxl', ['libjxl', 'highway'], true, { 'Read 12 MP': 'JPEG XL decode, 12 MP lossy', 'Write 12 MP': 'JPEG XL encode, 12 MP lossy' }],
  ['TIFF', 'tif', ['libtiff', 'zstd'], false, { 'Read 12 MP': 'TIFF decode, 12 MP LZW' }],
  ['PSD', 'psd', ['stb_image', 'lcms2'], false, { 'Read 1080p': 'PSD decode, 1080p' }],
  ['GIF', 'gif', ['giflib'], true, { 'Read 12 MP': 'GIF decode, 12 MP' }],
  ['BMP', 'bmp', ['stb_image'], true, { 'Read 12 MP': 'BMP decode, 12 MP' }],
  ['ICO', 'ico', [], false, {}],
  ['QOI', 'qoi', ['qoi'], true, { 'Read 12 MP': 'QOI decode, 12 MP' }],
  ['PNM', 'ppm', [], true, {}],
  ['TGA', 'tga', [], true, {}],
];
const NOTES = {
  RAW: 'The shell develops the sensor, the other calls take the JPEG that the camera left in the file. Each can do both.',
  WebP: 'Lossy in both jobs. libwebp writes at its usual setting, for files as large as these. At its fastest it takes 315 ms.',
  HEIC: 'An option when you build the library, because its decoder may need a patent licence.',
  'JPEG XL': 'Lossy in both jobs.',
};
insist(FORMATS.length === 15 && FORMATS.filter((f) => f[3]).length === 10, '15 formats in, 10 out');
insist(new Set(FORMATS.flatMap((f) => f[2])).size === 17, '17 libraries');
const libraries = flat('bench/README.md').match(/only to weigh them: (.*?)\. `build\.sh`/)[1];
insist(libraries.split(/, | and /).length === 17, 'bench/README.md names 17 libraries');

const idOf = (name) => name.toLowerCase().replace(' ', '-');
function job([label, name]) {
  const cells = rows.get(name);
  insist(cells, `bench/RESULTS.md has no job called ${name}`);
  const least = (a, b) => (parseFloat(a) <= parseFloat(b) ? a : b);
  const rival = cells[2].split(/,| with /)[0].replace(/ \d[\d.]*/g, '');
  const [theirs, ours] = [least(cells[3], cells[4]), least(cells[5], cells[6])];
  const bar = (who, time) => {
    const share = (parseFloat(time) / parseFloat(theirs)).toFixed(3);
    const words = `<span><em>${who}</em><em>${time}</em></span>`;
    // The words are there twice, so that they can be dark where the bar covers them.
    return `<div style="--share: ${share}">${words}<i aria-hidden="true">${words}</i></div>`;
  };
  return `<div class="job"><h4>${label}</h4><div class="bars">${bar('imagefast', ours)}${bar(rival, theirs)}</div>
    <p class="times"><b>${cells[7].slice(0, -1)}×</b><small>as fast,<br />${cells[8].slice(0, -1)}× on one core</small></p></div>`;
}
const sheets = FORMATS.map(([name, ending, instead, writes, jobs]) => {
  const measured = Object.entries(jobs).map(job);
  const note = [
    NOTES[name],
    measured.length ? 'Against the fastest other library. Both may use all cores of an Apple M3 Max.' : 'Not measured against others yet.',
  ];
  return `<div class="format" id="${idOf(name)}" data-ending="${ending}">
  <h3 class="big">${name}</h3>
  <dl class="facts">
    <dt>Reads it</dt><dd>${name === 'HEIC' ? 'Yes, as an option' : 'Yes'}</dd>
    <dt>Writes it</dt><dd>${writes ? 'Yes' : 'No'}</dd>
    ${instead.length ? `<dt>Replaces</dt><dd>${instead.map((library) => `<span>${library}</span>`).join(' ')}</dd>` : ''}
  </dl>
  ${measured.join('\n  ')}
  <p class="note">${note.filter(Boolean).join(' ')}</p>
</div>`;
});

const { files } = JSON.parse(readFileSync(join(SITE, 'race.json')));
const [ours, others] = [1, 2].map((column) => files.reduce((sum, file) => sum + file[column], 0) / 1000);
const rivals = new Set(files.flatMap((file) => file[3].split(', '))).size;
insist(files.length === 120 && rivals === 15, '120 photos and 15 libraries in race.json');

const images = await load(readFileSync(MODULE));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const shrink = (name, options) => images.transcode(readFileSync(join(SITE, 'sample', name)), { type: 'image/webp', quality: 80, ...options });
const [leaves, orchid] = [await shrink('leaves.crw', { width: 1600, cameraJpeg: false }), await shrink('orchid.avif', { width: 1024, height: 1024 })];
// This is what the library makes of the orchid on Apple silicon and on Linux for ARM, with glibc and with musl.
const ORCHID = 'fc9ea437738534d34bcc2a4e3a7c0793e713d459614d938213c4d2f6a733393e';
insist(sha(orchid.file) === ORCHID, 'the module makes another file of the orchid than a Mac and Linux');
const camera = readFileSync(join(SITE, 'sample/leaves.crw'));
const cameraName = await images.cameraName(camera);

// The library for C with HEIC on Apple silicon, and the RAW file that img/coast.webp was made of.
const [LIBRARY, PHOTO] = [5644160, 23097688];
const megabytes = (n) => `${(n / 1e6).toFixed(1)} MB`;
insist(megabytes(LIBRARY) === '5.6 MB' && megabytes(PHOTO) === '23.1 MB', 'the sizes in the text');
const side = (share) => (Math.sqrt(share) * 100).toFixed(2);

const umami = read('js/site/vite.config.ts').match(/UMAMI_WEBSITE_ID = '([\w-]+)'/)[1];
const parts = {
  head: `<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    ${['display', 'text', 'mono-bold'].map((font) => `<link rel="preload" as="font" type="font/woff2" href="/fonts/${font}.woff2" crossorigin />`).join('\n    ')}
    <link rel="stylesheet" href="/style.css" />
    <script>document.documentElement.className = 'js';</script>
    <script defer src="https://analytics.smart-byte.com/script.js" data-website-id="${umami}" data-domains="imagefast.dev" data-do-not-track="true" data-exclude-search="true" data-exclude-hash="true"></script>`,
  // Named here, so that the browser does not find them one after the other.
  scripts: `${readdirSync(join(SITE, 'app'))
    .filter((name) => name.endsWith('.js') && !['main.js', 'worker.js'].includes(name))
    .map((name) => `<link rel="modulepreload" href="/app/${name}" />`)
    .join('\n    ')}
    <script type="module" src="/app/main.js"></script>`,
  header: `<header class="top">
      <a class="mark" href="/">IMAGEFAST</a><span class="tag">ALPHA</span>
      <nav aria-label="Site"><a href="/#fast">Benchmarks</a><a href="https://github.com/smart-byte/imagefast#readme" data-to="docs">Docs</a><a href="/js/">JavaScript</a><a href="https://github.com/smart-byte/imagefast" data-to="github">GitHub</a></nav>
    </header>`,
  footer: `<footer class="foot">
      <a class="mark" href="/">IMAGEFAST</a>
      <nav aria-label="Footer">
        <a href="https://github.com/smart-byte/imagefast" data-to="github">GitHub</a><a href="https://github.com/smart-byte/imagefast#readme" data-to="docs">Docs</a><a href="https://github.com/smart-byte/imagefast/blob/main/bench/RESULTS.md" data-to="results">Benchmarks</a><a href="/js/">JavaScript version</a><a href="https://www.npmjs.com/package/imagefast" data-to="npm">npm</a>
      </nav>
      <nav aria-label="Legal"><a href="/legal-notice.html">Legal notice (Impressum)</a><a href="/privacy.html">Privacy</a><a href="/licences.txt">Licences and patents</a></nav>
      <p>© Smart-Byte GmbH, MIT licence. This product includes DNG technology under license by Adobe. Photos from raw.pixls.us, CC0. Measured on an Apple M3 Max on 26 December 2026.</p>
    </footer>`,
  version,
  tests: rows.size,
  won: won(7),
  wonOnOne: won(8),
  formatNames: FORMATS.map(([name]) => `<a href="#${idOf(name)}">${name}</a>`).join(' '),
  formats: sheets.join('\n'),
  raceOurs: ours.toFixed(2),
  raceOthers: others.toFixed(2),
  raceFactor: (others / ours).toFixed(1),
  raceLibraries: `${rivals} libraries`,
  sampleIn: megabytes(camera.length),
  sampleOut: `${Math.round(leaves.file.length / 1e3)} KB`,
  sampleAbout: `${cameraName}, ${leaves.sourceWidth} × ${leaves.sourceHeight}`,
  sampleShare: (leaves.file.length / camera.length).toFixed(4),
  samplePercent: Math.round((leaves.file.length / camera.length) * 100),
  sampleSide: side(leaves.file.length / camera.length),
  librarySide: side(LIBRARY / PHOTO),
  libraries,
  orchidSum: ORCHID,
  orchidStart: ORCHID.slice(0, 10),
};
// The colours of the code: calls become <b>, comments <i>, the rest gets a class. What has a tag in index.html keeps it.
const TAGGED = /<\w[^>]*>[^<]*<\/\w+>/;
const SHELL = [
  TAGGED,
  /(?<=^(?:npm|blood|(?:\.\/)?imagefast) )(?<b>(?:pkg )?\w+)/,
  /^(?<key>(?:\.\/)?[\w-]+)/,
  /(?<=\s)(?<field>--?[\w-]+)/,
  /(?<=\s)(?<value>\d[\d.]*)\b/,
  /(?<i>(?<!\S)#.*|\\$)/,
];
const CODE = [
  TAGGED,
  /(?<i>\/\/.*|\/\*.*?\*\/)/,
  /(?<value>'.*?'|".*?"|\b\d[\d.]*\b)/,
  /(?<key>\b(?:let|provide|const|await|import|from)\b|\?)/,
  /(?<b>(?:imagefast\.)?\w+)(?=\()/,
  /(?<type>\.?\b[A-Z]\w*|\b\w+_t\b)/,
  /(?<field>\w+)(?=:)/,
];
const [shell, code] = [SHELL, CODE].map((rules) => new RegExp(rules.map((rule) => rule.source).join('|'), 'gm'));
const paint = (html) =>
  html.replace(/(<pre class="language-(\w+)">)([^]*?)<\/pre>/g, (_, start, language, text) => {
    const painted = text.replace(language === 'shell' ? shell : code, (all, ...found) => {
      const [kind] = Object.entries(found.at(-1)).find(([, word]) => word) ?? [];
      if (!kind) return all;
      return kind.length === 1 ? `<${kind}>${all}</${kind}>` : `<span class="${kind}">${all}</span>`;
    });
    return `${start}${painted}</pre>`;
  });
const fill = (text) =>
  text.replace(/\{\{(\w+)\}\}/g, (_, name) => {
    insist(name in parts, `nothing called ${name}`);
    return parts[name];
  });
const page = (title, description, body) =>
  fill(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
    <meta name="description" content="${description}" />
    <meta name="theme-color" content="#080504" />
    {{head}}
  </head>
  <body class="paper">
    <a class="skip" href="#main">Skip to content</a>
    {{header}}
    <main id="main">${body}</main>
    {{footer}}
  </body>
</html>
`);
/** The text of one of the legal pages, which the JavaScript version has too, with the script that belongs to it. */
function legal(name) {
  const source = read(`js/site/${name}`);
  const [title, description] = [/<title>(.*?) — imagefast<\/title>/, /name="description" content="(.*?)"/].map((r) => source.match(r)[1]);
  const [article] = source.match(/<article class="legal">[\s\S]*?<\/article>/);
  const [script = ''] = source.slice(source.indexOf('</footer>')).match(/<script>[\s\S]*?<\/script>/) ?? [];
  return page(`${title}, imagefast`, description, article + script);
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
for (const name of ['app', 'fonts', 'img', 'sample', 'style.css', 'race.json', 'favicon.svg', 'og.jpg'])
  cpSync(join(SITE, name), join(OUT, name), { recursive: true, filter: (path) => !basename(path).startsWith('.') });
cpSync(join(JS, 'site-dist'), join(OUT, 'js'), { recursive: true });
cpSync(join(REPO, 'imagefast/web/loader.js'), join(OUT, 'loader.js'));
cpSync(MODULE, join(OUT, 'imagefast.wasm'));
const write = (name, content) => writeFileSync(join(OUT, name), content);
write('sample/leaves.webp', leaves.file);
write('sample/orchid.webp', orchid.file);
write('licences.txt', [read('LICENSE'), read('THIRD_PARTY_NOTICES.md'), read('PATENTS.md'), read('site/fonts/OFL.txt')].join(`\n${'-'.repeat(80)}\n\n`));
// Published versions of the npm package and of its documentation point to these.
write('_redirects', ['llms-full.txt', 'third-party-licenses.txt'].map((name) => `/${name} /js/${name} 301\n`).join(''));
write('llms.txt', fill(read('site/llms.txt')));
write('index.html', paint(fill(read('site/index.html'))));
write('legal-notice.html', legal('legal-notice.html'));
write('privacy.html', legal('privacy.html'));
write('404.html', page('Not found, imagefast', 'This page does not exist.', '<h1 class="big">Nothing here.</h1><p><a href="/">To the start</a></p>'));

const slug = (heading) =>
  heading
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s/g, '-');
for (const name of readdirSync(OUT).filter((n) => /\.(html|css)$|^llms/.test(n))) {
  const text = readFileSync(join(OUT, name), 'utf8');
  insist(!text.includes('{{'), `${name} has an open place`);
  for (const [, found] of text.matchAll(/(?:(?:href|src|data-src|data-file)="|content="(?=https:)|\]\(|url\(')([^")']*)/g)) {
    const link = found.replace(/^https:\/\/imagefast\.dev/, '');
    const [, , address, anchor] = link.match(/^(https:\/\/github\.com\/smart-byte\/imagefast(?:\/blob\/main\/)?)?([^#]*)(?:#(.*))?$/);
    const inRepo = link.startsWith('https://github.com/smart-byte/imagefast');
    if (/^(https?|mailto|tel):/.test(address) || (inRepo && address === '/releases')) continue;
    const target = inRepo ? join(REPO, address || 'README.md') : join(OUT, address ? address.replace(/\/$/, '/index.html') : name);
    insist(existsSync(target), `${name} links to ${link}`);
    const part = anchor && anchor !== 'readme' ? readFileSync(target, 'utf8') : '';
    const there = inRepo ? [...part.matchAll(/^#+ (.*)$/gm)].some((m) => slug(m[1]) === anchor) : part.includes(`id="${anchor}"`);
    insist(!part || there, `${name} links to ${link}, which has no such part`);
  }
}
console.log(`${OUT}: ahead in ${parts.won} of ${parts.tests} tests, ${parts.wonOnOne} on one core, race ${parts.raceOthers} s against ${parts.raceOurs} s`);
