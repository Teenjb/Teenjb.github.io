// Mark offsets use UTF-16 code units, matching selectionStart in the editor.
const tags = new Map(
  Object.entries({
    bold: "strong",
    strong: "strong",
    b: "strong",
    italic: "em",
    em: "em",
    i: "em",
    u: "u",
    underline: "u",
    strike: "s",
    s: "s",
    strikethrough: "s",
    sup: "sup",
    sub: "sub",
    code: "code",
    mark: "mark",
    small: "small",
    cite: "cite",
    kbd: "kbd",
    del: "del",
    ins: "ins",
  }),
);
function escape(s) {
  return s
    .toWellFormed()
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
function inline(text, marks) {
  text = String(text ?? "");
  const ranges = [],
    cuts = new Set([0, text.length]);
  for (const m of Array.isArray(marks) ? marks : []) {
    const tag = tags.get(m?.type);
    if (!tag || !Number.isInteger(m.start) || !Number.isInteger(m.end))
      continue;
    let start = Math.max(0, m.start),
      end = Math.min(text.length, m.end);
    if (end <= start) continue;
    if (text.codePointAt(start - 1) > 65535) start--;
    if (text.codePointAt(end - 1) > 65535) end++;
    ranges.push({ start, end, tag });
    cuts.add(start);
    cuts.add(end);
  }
  // Reopen crossing ranges to guarantee balanced XHTML.
  const parts = [...cuts].sort((a, b) => a - b);
  let result = "",
    stack = [];
  for (let i = 0; i < parts.length; i++) {
    const start = parts[i],
      end = parts[i + 1];
    const current = [
      ...new Set(
        ranges
          .filter((m) => m.start <= start && start < m.end)
          .map((m) => m.tag),
      ),
    ];
    let shared = 0;
    while (shared < stack.length && stack[shared] === current[shared]) shared++;
    for (const tag of stack.slice(shared).reverse()) result += "</" + tag + ">";
    for (const tag of current.slice(shared)) result += "<" + tag + ">";
    if (end !== undefined)
      result += escape(text.slice(start, end)).replace(/\r\n?|\n/g, "<br/>");
    stack = current;
  }
  return result;
}
function fontTypes(page, t) {
  const styles = [];
  let f;
  try {
    f = page.commonObjs.get(t.fontName);
  } catch {
    return styles;
  }
  const name = (f?.name || "").replace(/^[A-Z]{6}\+/, "");
  if (
    f?.bold ||
    f?.black ||
    /bold|black|heavy|demi|extrabold|[-,]bd\b/i.test(name)
  )
    styles.push("strong");
  if (f?.italic || /italic|oblique|slanted|boldit\b|[-,]it\b/i.test(name))
    styles.push("em");
  if (
    (f?.isMonospace || /Courier|Consolas|Mono\b/i.test(name)) &&
    !f?.isSymbolicFont
  )
    styles.push("code");
  return styles;
}
// Retain thin horizontal paths only; page borders should not mark whole paragraphs.
function horizontalRules(ops, OPS, v) {
  if (!ops || !OPS) return [];
  const stack = [],
    rules = [];
  let m = v.transform;
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i],
      args = ops.argsArray[i];
    if (fn === OPS.save) stack.push(m);
    if (fn === OPS.restore) m = stack.pop() || v.transform;
    if (fn === OPS.transform) {
      const [a, b, c, d, e, f] = m,
        [g, h, j, k, l, n] = args;
      m = [
        a * g + c * h,
        b * g + d * h,
        a * j + c * k,
        b * j + d * k,
        a * l + c * n + e,
        b * l + d * n + f,
      ];
    }
    if (
      fn !== OPS.constructPath ||
      !args?.[2] ||
      Math.abs(m[1]) > 0.001 ||
      Math.abs(m[2]) > 0.001
    )
      continue;
    const [x, y, r, b] = args[2],
      width = (r - x) * m[0];
    if (width > 3 && Math.abs((b - y) * m[3]) < 2)
      rules.push({ x: x * m[0] + m[4], y: ((y + b) * m[3]) / 2 + m[5], width });
  }
  return rules;
}
function decorate(out, text, page, v, ops, OPS) {
  const rules = horizontalRules(ops, OPS, v);
  const runs = text.map((t) => {
    const [x, y] = v.convertToViewportPoint(t.transform[4], t.transform[5]);
    const styles = fontTypes(page, t),
      h = t.height,
      w = t.width;
    return { x, y, h, w, str: t.str, styles };
  });
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    for (const near of [runs[i - 1], runs[i + 1]]) {
      if (
        !near ||
        r.h < near.h * 0.32 ||
        r.h > near.h * 0.85 ||
        r.str.length > 12
      )
        continue;
      const gap = Math.min(
        Math.abs(r.x + r.w - near.x),
        Math.abs(near.x + near.w - r.x),
      );
      const rise = (near.y - r.y) / near.h;
      if (
        gap < near.h * 0.45 &&
        Math.abs(rise) > 0.1 &&
        Math.abs(rise) < 0.68
      ) {
        r.styles.push(rise > 0 ? "sup" : "sub");
        break;
      }
    }
    r.partial = [];
    for (const line of rules) {
      const dy = (line.y - r.y) / r.h;
      if (line.width < 0.25 * r.h || line.width > v.width * 0.85) continue;
      const from = Math.max(0, line.x - r.x),
        to = Math.min(r.w, line.x + line.width - r.x);
      if (to - from < 1) continue;
      const type =
        dy > 0.02 && dy < 0.2 ? "u" : dy < -0.17 && dy > -0.42 ? "s" : null;
      if (type)
        r.partial.push({
          type,
          start: Math.round((from / r.w) * r.str.length),
          end: Math.round((to / r.w) * r.str.length),
        });
    }
  }
  for (const block of out) {
    if (block.type === "image" || !block.box) continue;
    const [x, y, w, h] = block.box;
    const local = runs.filter((r) => {
      const cx = (r.x + r.w * 0.5) / v.width,
        cy = (r.y - r.h * 0.35) / v.height;
      return (
        cx >= x - 0.01 &&
        cx <= x + w + 0.01 &&
        cy >= y - 0.01 &&
        cy <= y + h + 0.01
      );
    });
    function mapMarks(str) {
      if (!str || typeof str !== "string") return [];
      const offsets = [],
        marks = [];
      let normalized = "";
      for (let i = 0; i < str.length; i++)
        if (!/\s/.test(str[i])) {
          normalized += str[i];
          offsets.push(i);
        }
      let cursor = 0;
      for (const r of local) {
        const raw = r.str.replace(/\s/g, "");
        if (!raw) continue;
        const term =
          raw.endsWith("-") && raw.length > 1 && !normalized.includes(raw)
            ? raw.slice(0, -1)
            : raw;
        const index = normalized.indexOf(term, cursor);
        if (index < 0) continue;
        cursor = index + term.length;
        for (const type of r.styles)
          marks.push({
            type,
            start: offsets[index],
            end: offsets[cursor - 1] + 1,
          });
        for (const m of r.partial) {
          const start =
            index + r.str.slice(0, m.start).replace(/\s/g, "").length;
          const end = Math.min(
            cursor,
            index + r.str.slice(0, m.end).replace(/\s/g, "").length,
          );
          if (end > start)
            marks.push({
              type: m.type,
              start: offsets[start],
              end: offsets[end - 1] + 1,
            });
        }
      }
      return marks;
    }
    if (block.type === "list" && block.items) {
      const groups = block.items.map(mapMarks);
      if (groups.some((m) => m.length)) block.itemMarks = groups;
    } else if (block.type === "table" && block.rows) {
      const cells = block.rows.map((row) => row.map(mapMarks));
      if (cells.some((row) => row.some((m) => m.length)))
        block.cellMarks = cells;
    } else {
      const marks = mapMarks(block.text);
      if (marks.length) block.marks = marks;
    }
  }
}
module.exports = { inline, fontTypes, decorate };
