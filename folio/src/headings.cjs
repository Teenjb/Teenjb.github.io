// Use PDF points, independent of raster resolution. Keep only counts during
// the preflight so resumed imports learn exactly the same scale as new ones.
const size = (h) => Math.round(h * 10) / 10;
const key = (s) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
const short = (s) =>
  s.length < 120 &&
  s.split(/\s+/).length <= 14 &&
  /\p{L}/u.test(s) &&
  !/^[“‘«„「『"'‹—―•]|[”»"。.!?…;]$|[.!?]\s+\p{Lu}/u.test(s);
async function profile(doc, toc, force) {
  const counts = new Map(),
    anchors = new Map();
  if (!force)
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const { items } = await page.getTextContent();
      const entries = toc.filter((t) => t.n === n);
      for (const item of items) {
        const s = item.str?.trim(),
          h = size(item.height);
        if (!s || !h) continue;
        for (const t of entries) {
          if (
            key(t.title.replace(/^\d+[.)]?\s+/, "")) === key(s) ||
            key(t.title.split(/[:：]/)[0]) === key(s)
          )
            anchors.set(t, h);
        }
        const stat = counts.get(h) || { chars: 0, titles: 0, last: 0 };
        stat.chars += s.length;
        if (short(s) && stat.last !== n) {
          stat.titles++;
          stat.last = n;
        }
        counts.set(h, stat);
      }
      page.cleanup();
    }
  const body = [...counts].sort((a, b) => b[1].chars - a[1].chars)[0]?.[0];
  const sizes = [...counts.keys()]
    .filter((h) => h > body * 1.06 && counts.get(h).titles)
    .sort((a, b) => b - a);
  // A one-off title page must not shift every subsequent chapter down a level.
  const tiers = sizes.filter((h) => counts.get(h).titles >= 2);
  if (!tiers.length) tiers.push(...sizes);
  const outline = toc.slice().sort((a, b) => a.n - b.n);
  return (n, scale, scanned) => {
    const entries = outline.filter((t) => t.n === n);
    const parent = outline.findLast((t) => t.n <= n);
    return (b, median) => {
      const s = b.text.trim();
      if (!short(s) || /^(?:https?:\/\/|www\.)|^\S+\.[a-z]{2,}$/i.test(s))
        return;
      const h = size(b.h / scale);
      const base = scanned ? median / scale : body;
      const match = entries.find(
        (t) =>
          key(t.title) === key(s) ||
          (key(s).length >= 3 &&
            t.title.split(/[:：]/).some((part) => key(part) === key(s))) ||
          key(t.title.replace(/^\d+[.)]?\s+/, "")) === key(s),
      );
      if (match) return Math.min(6, match.depth + 1);
      const numbered = s.match(/^(\d+(?:\.\d+){1,5})\.?\s+\p{L}/u);
      if (numbered && h >= base) return numbered[1].split(".").length;
      if (!base || h <= base * 1.06 || (b.bold && s.split(/\s+/).length > 10))
        return;
      if (scanned && entries.some((t) => /^title page$/i.test(t.title))) return;
      if (scanned)
        return h > base * 1.23 && s.length > 3
          ? Math.min(6, (parent?.depth ?? 0) + 2)
          : undefined;
      if (!tiers.includes(h) && h <= base * 1.23) return;
      const anchor = anchors.get(parent);
      if (anchor && h < anchor)
        return Math.min(
          6,
          parent.depth + 2 + tiers.filter((t) => t < anchor && t > h).length,
        );
      if (parent && (h < base * 1.3 || /^[A-Z]$/.test(s)))
        return Math.min(6, parent.depth + 2);
      return Math.min(6, 1 + tiers.filter((t) => t > h).length);
    };
  };
}
// Only combine lines when the PDF outline confirms the entire title.
function combineTitles(blocks, entries, bounds) {
  for (let i = 1; i < blocks.length; i++) {
    const a = blocks[i - 1],
      b = blocks[i];
    if (a.type !== "heading" || b.type !== "heading" || a.level !== b.level)
      continue;
    const title = entries.find((t) => key(t.title) === key(a.text + b.text));
    if (!title) continue;
    a.text = a.text + (/[:：]/.test(title.title) ? ": " : " ") + b.text;
    a.box = bounds([a, b]);
    blocks.splice(i--, 1);
  }
}
module.exports = { profile, combineTitles };
