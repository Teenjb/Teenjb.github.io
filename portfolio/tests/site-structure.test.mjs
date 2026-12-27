import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const script = await readFile(new URL('../JS/function.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../CSS/Style.css', import.meta.url), 'utf8');
const robots = await readFile(new URL('../robots.txt', import.meta.url), 'utf8').catch(() => '');
const sitemap = await readFile(new URL('../sitemap.xml', import.meta.url), 'utf8').catch(() => '');
const favicon = await readFile(new URL('../asset/Image/favicon.svg', import.meta.url), 'utf8').catch(() => '');
const resume = await readFile(new URL('../asset/PDF/Fateen_Najib_Indramustika_CV_2026_DEC.pdf', import.meta.url));

test('provides recruiter-focused search metadata and profile structured data', () => {
  assert.match(html, /<title>Fateen Najib Indramustika \| Software Engineer \| Cloud, Backend &amp; AI<\/title>/i);
  assert.match(html, /<meta name="description" content="[^\"]*software engineer[^\"]*cloud infrastructure[^\"]*backend systems[^\"]*AI engineering[^\"]*"\s*\/?\s*>/i);
  assert.match(html, /<meta name="author" content="Fateen Najib Indramustika"\s*\/?\s*>/i);
  assert.match(html, /<link rel="canonical" href="https:\/\/teenjb\.me\/"\s*\/?\s*>/i);
  assert.match(html, /<meta property="og:type" content="website"\s*\/?\s*>/i);
  assert.match(html, /<meta property="og:url" content="https:\/\/teenjb\.me\/"\s*\/?\s*>/i);
  assert.match(html, /<meta property="og:image" content="https:\/\/teenjb\.me\/asset\/Image\/Profile\.jpeg"\s*\/?\s*>/i);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image"\s*\/?\s*>/i);
  assert.match(html, /<h1[^>]*>Building backend systems for travel\.<\/h1>/i);

  const jsonLdMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
  assert.ok(jsonLdMatch, 'expected a JSON-LD script block');
  const structuredData = JSON.parse(jsonLdMatch[1]);
  const profilePage = structuredData['@graph'].find((item) => item['@type'] === 'ProfilePage');
  const person = structuredData['@graph'].find((item) => item['@type'] === 'Person');
  assert.equal(profilePage.url, 'https://teenjb.me/');
  assert.equal(profilePage.mainEntity['@id'], 'https://teenjb.me/#person');
  assert.equal(person['@id'], 'https://teenjb.me/#person');
  assert.equal(person.name, 'Fateen Najib Indramustika');
  assert.equal(person.jobTitle, 'Software Engineer');
  assert.deepEqual(person.sameAs, [
    'https://github.com/Teenjb',
    'https://www.linkedin.com/in/fateen-indramustika-109355175/',
    'https://medium.com/@fateennjb.i',
  ]);
});

test('allows crawling and publishes the homepage sitemap', () => {
  assert.match(robots, /^User-agent: \*\nAllow: \/\nSitemap: https:\/\/teenjb\.me\/sitemap\.xml\n?$/);
  assert.match(sitemap, /<loc>https:\/\/teenjb\.me\/<\/loc>/);
});

test('uses the FN monogram as the browser icon', () => {
  assert.match(html, /<link rel="icon" href="asset\/Image\/favicon\.svg" type="image\/svg\+xml">/i);
  assert.match(favicon, />FN<\/text>/i);
  assert.doesNotMatch(favicon, /<tspan|FN\./i);
  assert.match(favicon, /<text x="32"[^>]*text-anchor="middle"[^>]*font-family="Arial, Helvetica, sans-serif"/i);
});

test('preserves section anchors and links the updated résumé', () => {
  for (const section of ['about', 'projects', 'experience', 'capabilities', 'writing', 'contact']) {
    assert.match(html, new RegExp(`<section[^>]+id="${section}"`, 'i'));
  }
  assert.match(html, /href="asset\/PDF\/Fateen_Najib_Indramustika_CV_2026_DEC\.pdf" download/);
  assert.equal(resume.subarray(0, 5).toString(), '%PDF-');
  assert.match(html, /asset\/Image\/Profile\.jpeg/);
});

test('features Traveloka projects ahead of earlier work and links the product screenshots', async () => {
  const earlierWork = html.indexOf('id="earlier-work-title"');
  assert.ok(earlierWork > 0);
  for (const project of ['Travel connectivity', 'Airport lounge cross-sell', 'Price competitiveness', 'AI product matching']) {
    const position = html.indexOf(project);
    assert.ok(position > 0 && position < earlierWork, project);
  }
  assert.ok(html.indexOf('<h4>NETPRO</h4>') > earlierWork);

  const screenshots = Array.from(html.matchAll(/href="(asset\/Image\/traveloka\/[^"]+\.avif)">\s*<img src="\1" alt="[^"]+"/g), (match) => match[1]);
  assert.deepEqual(screenshots.map((path) => path.split('/').at(-1)), [
    'connectivity-destinations.avif', 'connectivity-plans.avif', 'lounge-checkout.avif', 'lounge-options.avif', 'lounge-details.avif',
  ]);
  await Promise.all(screenshots.map(async (path) => {
    const image = await readFile(new URL(`../${path}`, import.meta.url));
    assert.equal(image.subarray(4, 12).toString(), 'ftypavif', path);
  }));
});

test('gives each hero metric context and keeps native experience disclosures', () => {
  const hero = html.match(/<section class="hero section" id="top"[^>]*>([\s\S]*?)<\/section>/i)?.[1] ?? '';
  assert.match(hero, /Fateen Najib Indramustika/);
  assert.match(hero, /Software Engineer II at Traveloka/);
  assert.match(hero, /<div><dt>Higher Connectivity take-up with a dedicated product list<\/dt><dd>30%<\/dd><\/div>/);
  assert.match(hero, /<div><dt>Airports covered by lounge offers worldwide<\/dt><dd>300\+<\/dd><\/div>/);
  assert.match(hero, /<div><dt>Matching accuracy for human-assisted AI<\/dt><dd>95%<\/dd><\/div>/);
  assert.match(hero, /href="#projects"/);
  assert.match(html, /<details class="disclosure role" open>/);
  assert.match(html, /misconfiguration incidents by 35%/);
  assert.match(html, /recommendation accuracy by 28%/);
  assert.match(html, /under two minutes of downtime/);
});

test('enhances mobile navigation while preserving baseline links', () => {
  assert.match(html, /<button[^>]*aria-expanded="false" aria-controls="site-navigation"/);
  assert.match(html, /<nav id="site-navigation"[^>]*>[\s\S]*?href="#projects"/);
  assert.ok(html.indexOf('aria-controls="site-navigation"') < html.indexOf('id="site-navigation"'));
  assert.match(css, /\.site-header\.is-enhanced #site-navigation:not\(\.open\)/);
  assert.match(script, /event\.key !== 'Escape'/);
  assert.match(css, /\.site-header\s*\{[^}]*position:\s*sticky/);
});

test('uses direct contact instead of an inactive form', () => {
  assert.doesNotMatch(html, /<form\b/i);
  assert.match(html, /href="mailto:[^"]+"/);
});

test('includes a stable Medium fallback and loads writing data', () => {
  assert.match(html, /https:\/\/medium\.com\/@fateennjb\.i/);
  assert.match(html, /content\/thundering-herd-single-flight\/thundering-herd-single-flight\.html/);
  assert.match(script, /data\/medium-posts\.json/);
});

test('provides restrained, accessible motion without scroll hijacking', () => {
  assert.match(css, /--ease-out:/);
  assert.doesNotMatch(html, /data-reveal/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /prefers-reduced-transparency:\s*reduce/);
  assert.doesNotMatch(script, /scrambleHeroTitle/);
  assert.doesNotMatch(css, /scroll-snap-type|scroll-snap-align/);
  assert.doesNotMatch(css, /Fraunces/);
  assert.match(css, /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)/);
});

test('links to the two independently scoped tools', () => {
  for (const directory of ['folio', 'identity-share']) {
    assert.ok(html.includes(`href="/${directory}/"`));
    assert.ok(sitemap.includes(`<loc>https://teenjb.me/${directory}/</loc>`));
  }
});
