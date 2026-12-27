// All geometry uses fractions of the viewport, with its origin at the upper left.
const cx = (b) => b.box[0] + b.box[2] / 2,
  cy = (b) => b.box[1] + b.box[3] / 2;
const right = (b) => b.box[0] + b.box[2],
  bottom = (b) => b.box[1] + b.box[3];
function bounds(parts) {
  const x = Math.min(...parts.map((a) => a.box[0])),
    y = Math.min(...parts.map((a) => a.box[1]));
  return [
    x,
    y,
    Math.max(...parts.map(right)) - x,
    Math.max(...parts.map(bottom)) - y,
  ];
}
const inside = (b, [x, y, w, h]) =>
  cx(b) >= x && cx(b) <= x + w && cy(b) >= y && cy(b) <= y + h;
const bullet =
  /^([•●◦☐☑▪‣‧∙⁃■◆►➤✓✔◉○·\uf0b7]|[-–*](?=\s|$)|\(?(\d{1,4})[.)](?=\s|$))\s*/u;
const quote = /^[“‘«„「『"‹]|^['‘].+['’]$/;
const attribution = /^[—―]\s*[\p{Lu}\p{Lo}]/u;
const sameY = (a, b) =>
  Math.abs(cy(a) - cy(b)) < 0.48 * Math.max(a.box[3], b.box[3]);
function join(parts) {
  let s = "",
    last;
  for (const b of parts) {
    const space = last && (!sameY(last, b) || b.box[0] - right(last) > 0.0017);
    s +=
      (space && !s.endsWith(" ") && !b.text.startsWith(" ") ? " " : "") +
      b.text;
    last = b;
  }
  return s.trim();
}
function byRow(parts) {
  const rows = [];
  for (const part of [...parts].sort((a, b) => cy(a) - cy(b))) {
    const row = rows.at(-1);
    if (row && sameY(row[0], part)) row.push(part);
    else rows.push([part]);
  }
  return rows.map((r) => r.sort((a, b) => a.box[0] - b.box[0]));
}
// A native PDF can draw every border and bullet as a separate vector path.
function pathBox(args, m, v) {
  const r = args.at(-1);
  if (r?.length !== 4 || m[1] || m[2]) return;
  const [a, b, c, d] = r;
  const x = a * m[0] + m[4],
    X = c * m[0] + m[4],
    y = b * m[3] + m[5],
    Y = d * m[3] + m[5];
  return [
    Math.min(x, X) / v.width,
    Math.min(y, Y) / v.height,
    Math.abs(X - x) / v.width,
    Math.abs(Y - y) / v.height,
  ];
}
function distinct(vals) {
  const sorted = vals.sort((a, b) => a - b);
  return sorted.filter((x, i) => !i || x - sorted[i - 1] > 0.006);
}
function tables(paths, parts, warnings) {
  const vertical = paths.filter(
    ([x, y, w, h]) => w < 0.009 && h > 0.012 && x >= 0 && x <= 1,
  );
  const horizontal = paths.filter(
    ([x, y, w, h]) => h < 0.009 && w > 0.04 && y >= 0 && y <= 1,
  );
  const grids = [];
  for (const seg of vertical.sort((a, b) => a[1] - b[1])) {
    let g = grids.at(-1);
    if (!g || seg[1] > g.end + 0.005) {
      g = { start: seg[1], end: 0, v: [] };
      grids.push(g);
    }
    g.v.push(seg);
    g.end = Math.max(g.end, seg[1] + seg[3]);
  }
  const result = [];
  for (const g of grids) {
    const xs = distinct(g.v.map(([x, y, w]) => x + w / 2));
    if (xs.length < 3 || xs.length > 32) continue;
    const hs = horizontal.filter(
      ([x, y, w]) =>
        y >= g.start - 0.006 &&
        y <= g.end + 0.006 &&
        x >= xs[0] - 0.008 &&
        x + w <= xs.at(-1) + 0.008,
    );
    const ys = distinct(hs.map(([x, y, w, h]) => y + h / 2));
    if (ys.length >= 2 && g.end - ys.at(-1) > 0.012) ys.push(g.end);
    if (ys.length < 3) continue;
    // Include a title row above, or stub column beside, a partially ruled grid.
    const first = ys[0],
      left = xs[0];
    const title = parts.filter(
      (b) =>
        cx(b) > left &&
        cx(b) < xs.at(-1) &&
        cy(b) < first &&
        cy(b) > first - 0.036,
    );
    if (
      title.length >= 2 &&
      title.every((b) => b.text.toUpperCase() === b.text)
    )
      ys.unshift(Math.min(...title.map((b) => b.box[1])));
    const stub = parts.filter(
      (b) =>
        cy(b) > first &&
        cy(b) < ys.at(-1) &&
        right(b) < left &&
        right(b) > left - 0.12,
    );
    if (stub.length >= 2 && stub.every((b) => b.text.toUpperCase() === b.text))
      xs.unshift(Math.min(...stub.map((b) => b.box[0])));
    const box = [xs[0], ys[0], xs.at(-1) - xs[0], ys.at(-1) - ys[0]];
    const subset = parts.filter((b) => inside(b, box));
    const cells = ys.slice(1).map(() => xs.slice(1).map(() => []));
    for (const b of subset) {
      const ix = xs.findIndex((x) => x > cx(b)) - 1,
        iy = ys.findIndex((y) => y > cy(b)) - 1;
      cells[iy]?.[ix]?.push(b);
    }
    const rows = cells.map((row) =>
      row.map((c) => byRow(c).map(join).join(" ").replace(/ +• /g, "\n• ")),
    );
    if (rows.flat().filter(Boolean).length < 3) continue;
    const header =
      rows[0].some((s) => /[\p{L}]/u.test(s)) || rows[0].includes("→");
    result.push({ type: "table", box, header, rows });
    warnings.push("Check table cells");
  }
  return result;
}
// Recover borderless tables from repeated, aligned cell positions.
function aligned(rows) {
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (
      r.length < 2 ||
      r.length > 12 ||
      bullet.test(r[0].text) ||
      r.some((b) => b.text.length > 55)
    ) {
      out.push(...r);
      continue;
    }
    let j = i + 1;
    while (
      j < rows.length &&
      cy(rows[j][0]) - cy(rows[j - 1][0]) < 0.073 &&
      rows[j].length === r.length &&
      rows[j].every(
        (b, k) =>
          Math.min(
            Math.abs(b.box[0] - r[k].box[0]),
            Math.abs(cx(b) - cx(r[k])),
            Math.abs(right(b) - right(r[k])),
          ) < 0.02 && b.text.length <= 65,
      )
    )
      j++;
    if (j - i >= 3 || (j - i === 2 && r.length >= 3)) {
      const grid = rows.slice(i, j);
      out.push({
        type: "table",
        rows: grid.map((row) => row.map((b) => b.text)),
        header: r.some((b) => /\p{L}/u.test(b.text)),
        box: bounds(grid.flat()),
      });
      i = j - 1;
    } else out.push(...r);
  }
  return out;
}
function recognize(parts, paths, art, warnings, headingLevel) {
  const dots = paths.filter(
    ([x, y, w, h]) =>
      w >= 0.003 &&
      w < 0.017 &&
      h > 0.0025 &&
      h < 0.014 &&
      w / h > 0.6 &&
      w / h < 2.2,
  );
  for (const part of parts) {
    const dot = dots.find(
      ([x, y, w, d]) =>
        part.box[0] - x - w > 0.002 &&
        part.box[0] - x - w < 0.033 &&
        y + d / 2 >= part.box[1] &&
        y + d / 2 <= bottom(part),
    );
    if (dot && !bullet.test(part.text)) {
      part.text = "• " + part.text;
      part.marker = dot[0];
    }
  }
  const grids = tables(paths, parts, warnings);
  const visible = parts.filter(
    (b) =>
      !grids.some((g) => inside(b, g.box)) &&
      !art.some((g) => inside(b, g.box)),
  );
  const rows = byRow(visible).map((row) => {
    const groups = [];
    for (const b of row) {
      let group = groups.at(-1);
      if (
        !group ||
        (b.box[0] - right(group.at(-1)) > 0.037 && !bullet.test(group[0].text))
      )
        groups.push((group = []));
      group.push(b);
    }
    return groups.map((group) => {
      let text = join(group),
        box = bounds(group),
        h = Math.max(...group.map((b) => b.h));
      if (group[0].marker != null) {
        box[2] += box[0] - group[0].marker;
        box[0] = group[0].marker;
      }
      return { text, box, h, bold: group.every((b) => b.bold) };
    });
  });
  const median =
    visible.map((b) => b.h).sort((a, b) => a - b)[
      Math.floor(visible.length / 2)
    ] || 1;
  const out = aligned(rows);
  if (out.some((b) => b.type === "table")) warnings.push("Check table cells");
  return [
    ...grids,
    ...out.map((b, i) => {
      if (b.type) return b;
      const { bold, ...line } = b;
      const prev = out[i - 1],
        next = out[i + 1];
      const adjacent = (x) =>
        x?.text &&
        Math.abs(x.h - b.h) < 1 &&
        Math.max(x.box[1], b.box[1]) - Math.min(bottom(x), bottom(b)) < 0.017;
      const prose =
        quote.test(b.text) ||
        attribution.test(b.text) ||
        bullet.test(b.text) ||
        attribution.test(next?.text || "") ||
        (adjacent(prev) && quote.test(prev.text)) ||
        (bold &&
          ((adjacent(prev) && prev.bold) || (adjacent(next) && next.bold)));
      const level = !prose && headingLevel(b, median);
      return level
        ? { ...line, type: "heading", level }
        : { ...line, type: "text" };
    }),
  ];
}
function paragraphs(blocks) {
  const out = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.type !== "text") {
      out.push(b);
      continue;
    }
    const match = b.text.match(bullet);
    const close = (a, b) =>
      b && b.type === "text" && b.box[1] - bottom(a) < 0.017 && cy(b) > cy(a);
    if (
      match &&
      b.text.slice(match[0].length).trim() &&
      !/^[•\s]+$/.test(b.text)
    ) {
      const prev = out.at(-1),
        ordered = !!match[2];
      const parts = [b];
      while (
        close(parts.at(-1), blocks[i + 1]) &&
        !bullet.test(blocks[i + 1].text) &&
        blocks[i + 1].box[0] > b.box[0] + 0.009 &&
        blocks[i + 1].box[0] < b.box[0] + 0.095
      )
        parts.push(blocks[++i]);
      const item = join(parts).slice(match[0].length);
      if (
        prev?.type === "list" &&
        prev.ordered === ordered &&
        b.box[1] - bottom(prev) < 0.075 &&
        Math.abs(prev.box[0] - b.box[0]) < 0.05
      ) {
        prev.items.push(item);
        prev.box = bounds([prev, ...parts]);
      } else
        out.push({
          type: "list",
          ordered,
          start: Number(match[2] || 1),
          items: [item],
          box: bounds(parts),
        });
      continue;
    }
    const parts = [b],
      quoted = quote.test(b.text);
    const attributed = attribution.test(b.text);
    while (close(parts.at(-1), blocks[i + 1])) {
      const next = blocks[i + 1],
        dx = next.box[0] - parts.at(-1).box[0];
      if (
        bullet.test(next.text) ||
        attribution.test(next.text) ||
        (quote.test(next.text) &&
          (quoted || /[.!?…]$/.test(parts.at(-1).text))) ||
        attributed
      )
        break;
      if (quoted && /[”»"]$/.test(parts.at(-1).text)) break;
      const centered =
        Math.abs(cx(next) - 0.5) < 0.012 && Math.abs(cx(b) - 0.5) < 0.012;
      if (!centered && (dx >= 0.026 || dx <= -0.075)) break;
      parts.push(next);
      i++;
    }
    const text = join(parts);
    const isQuote =
      (quoted && /[”»"’」』›'](?:[.!?])?$/.test(text)) ||
      (attribution.test(blocks[i + 1]?.text || "") &&
        blocks[i + 1].box[1] - bottom(parts.at(-1)) < 0.025);
    let cite;
    if (
      isQuote &&
      attribution.test(blocks[i + 1]?.text || "") &&
      blocks[i + 1].box[1] - bottom(parts.at(-1)) < 0.025
    ) {
      const credit = [blocks[++i]];
      while (
        close(credit.at(-1), blocks[i + 1]) &&
        Math.abs(right(credit[0]) - right(blocks[i + 1])) < 0.01 &&
        blocks[i + 1].box[0] > credit[0].box[0] &&
        !quote.test(blocks[i + 1].text)
      )
        credit.push(blocks[++i]);
      cite = join(credit);
      parts.push(...credit);
    }
    out.push({
      ...b,
      ...(cite ? { cite } : {}),
      text,
      box: bounds(parts),
      type: isQuote ? "quote" : "text",
    });
  }
  return out;
}
module.exports = { bounds, pathBox, recognize, paragraphs };
