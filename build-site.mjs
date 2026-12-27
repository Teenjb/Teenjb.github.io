import { access, cp, rm } from 'node:fs/promises';
import { basename } from 'node:path';

const source = (path) => new URL(path, import.meta.url);
const site = source('./_site/');
const destinations = [
  ['portfolio/', './'],
  ['identity-share/', 'identity-share/'],
  ['folio/dist/', 'folio/'],
  ['CNAME', 'CNAME'],
];

await access(source('folio/dist/index.html'));
await rm(site, { recursive: true, force: true });
for (const [from, to] of destinations) {
  await cp(source(from), new URL(to, site), {
    recursive: true,
    filter(path) {
      const name = basename(path);
      return !name.startsWith('.') && !['tests', 'scripts', 'node_modules'].includes(name);
    },
  });
}

// Catch missing entry points and broken legacy asset paths before publishing.
for (const path of [
  'index.html', 'CSS/Style.css', 'JS/function.js', 'data/medium-posts.json',
  'asset/PDF/Fateen_Najib_Indramustika_CV_2026_DEC.pdf', 'robots.txt', 'sitemap.xml',
  'identity-share/index.html', 'identity-share/sw.js', 'identity-share/manifest.webmanifest',
  'folio/index.html', 'folio/sw.js', 'folio/manifest.webmanifest',
]) {
  await access(new URL(path, site));
}
