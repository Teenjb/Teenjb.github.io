const { inline } = require("./rich.cjs");
function richBlock(b, refs = "") {
  const render = (s, m) =>
    inline(String(s ?? ""), m || []).replace(/\r?\n/g, "<br/>");
  const value = render(b.text, b.marks);
  if (b.type === "table" && b.rows?.length) {
    const cols = Math.max(1, ...b.rows.map((r) => r.length));
    const row = (r, i) =>
      "<tr>" +
      Array.from({ length: cols }, (_, j) => {
        const raw = r[j] || "",
          marks = b.cellMarks?.[i]?.[j] || [];
        const lines = raw.split("\n");
        let offset = 0;
        const cell = lines.every((line) => /^•\s+/.test(line))
          ? "<ul>" +
            lines
              .map((line) => {
                const item = line.replace(/^•\s+/, "");
                const start = offset + line.length - item.length;
                offset += line.length + 1;
                return (
                  "<li>" +
                  render(
                    item,
                    marks.map((m) => ({
                      ...m,
                      start: m.start - start,
                      end: m.end - start,
                    })),
                  ) +
                  "</li>"
                );
              })
              .join("") +
            "</ul>"
          : render(raw, marks);
        return b.header && i === 0
          ? '<th scope="col">' + cell + "</th>"
          : "<td>" + cell + "</td>";
      }).join("") +
      "</tr>";
    const head = b.header && b.rows.length > 1;
    return (
      "<table>" +
      (b.caption ? "<caption>" + render(b.caption) + "</caption>" : "") +
      (head ? "<thead>" + row(b.rows[0], 0) + "</thead>" : "") +
      "<tbody>" +
      b.rows.map((r, i) => (head && !i ? "" : row(r, i))).join("") +
      "</tbody></table>" +
      refs
    );
  }
  if (b.type === "list" && b.items?.length) {
    const tag = b.ordered ? "ol" : "ul",
      start =
        b.ordered && Number.isInteger(b.start) && b.start > 1
          ? ' start="' + b.start + '"'
          : "";
    let level = 0,
      str = "<" + tag + start + ">";
    b.items.forEach((s, i) => {
      const next = Math.max(
        0,
        Math.min(i ? level + 1 : 0, Math.trunc(b.levels?.[i]) || 0),
      );
      if (i && next <= level) str += "</li>";
      while (next < level) {
        str += "</" + tag + "></li>";
        level--;
      }
      if (next > level) {
        str += "<" + tag + ">";
        level++;
      }
      str += "<li>" + render(s, b.itemMarks?.[i]);
    });
    return (
      str +
      "</li>" +
      ("</" + tag + "></li>").repeat(level) +
      "</" +
      tag +
      ">" +
      refs
    );
  }
  if (b.type === "quote")
    return (
      "<blockquote><p>" +
      value +
      refs +
      "</p>" +
      (b.cite ? "<footer>" + render(b.cite) + "</footer>" : "") +
      "</blockquote>"
    );
  if (b.type === "code")
    return "<pre><code>" + inline(b.text || "", []) + "</code></pre>" + refs;
  if (b.type === "separator") return "<hr/>" + refs;
  if (b.type === "note") return "<aside><p>" + value + refs + "</p></aside>";
  const tag =
    b.type === "heading"
      ? "h" + ([1, 2, 3, 4, 5, 6].includes(b.level) ? b.level : 2)
      : "p";
  const attrs =
    b.type === "caption"
      ? ' class="caption"'
      : b.type === "verse"
        ? ' class="verse"'
        : "";
  return "<" + tag + attrs + ">" + value + refs + "</" + tag + ">";
}
module.exports = richBlock;
