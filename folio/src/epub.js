// Browser port of Folio Desktop's epub.cjs and export.cjs. Only the worker
// reads the ZIP. Never mount source XHTML or fetch external resources.
import Zip from "jszip";
import { DOMParser } from "@xmldom/xmldom";
import richBlock from "./markup.cjs";

const jpeg = (canvas, quality) =>
  canvas.convertToBlob({ type: "image/jpeg", quality });

const all = (node, tag) => Array.from(node.getElementsByTagNameNS("*", tag));
const first = (node, tag) => all(node, tag)[0];
const attr = (node, k) => node?.getAttribute(k) || "";
const children = (node) => Array.from(node.childNodes);
const value = (node) => node?.textContent?.trim() || "";
const ignored = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "audio",
  "video",
  "noscript",
]);
const marks = new Set([
  "strong",
  "em",
  "b",
  "i",
  "s",
  "u",
  "sub",
  "sup",
  "small",
  "code",
  "mark",
  "cite",
  "del",
  "ins",
  "kbd",
]);
function resolve(file, href) {
  if (!href || /^(?:[a-z]+:|\/\/)/i.test(href)) return "";
  const ref = decodeURIComponent(href.split(/[?#]/)[0]);
  if (!ref) return file;
  const parts = ref.startsWith("/") ? [] : file.split("/").slice(0, -1);
  for (const part of ref.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}
// Convert supported elements to plain text and mark offsets. Never render book HTML.
function inline(node) {
  const result = { text: "", marks: [] };
  function walk(x) {
    if (x.nodeType === 3 || x.nodeType === 4) {
      result.text += x.data.replace(/\s+/g, " ");
      return;
    }
    const tag = x.localName;
    if (ignored.has(tag) || ["ul", "ol", "footer"].includes(tag)) return;
    if (tag === "br" || (tag === "p" && result.text.trim()))
      result.text += "\n";
    const start = result.text.length;
    for (const c of children(x)) walk(c);
    if (marks.has(tag) && result.text.length > start)
      result.marks.push({ type: tag, start, end: result.text.length });
  }
  walk(node);
  const offset = result.text.length - result.text.trimStart().length;
  result.text = result.text.trim();
  for (const m of result.marks) {
    m.start = Math.max(0, m.start - offset);
    m.end = Math.min(result.text.length, m.end - offset);
  }
  return result;
}
function blocksFor(body, file, assets, warnings) {
  const blocks = [];
  function add(b) {
    blocks.push({ ...b, box: [0, 0, 1, 1] });
  }
  function picture(x) {
    const src = resolve(
      file,
      attr(x, "src") || attr(x, "href") || attr(x, "xlink:href"),
    );
    const asset = assets.get(src);
    if (!asset) {
      warnings.add("Unsupported or missing image");
      return;
    }
    add({
      type: "image",
      asset,
      alt: attr(x, "alt"),
      caption:
        x.parentNode.localName === "figure"
          ? value(first(x.parentNode, "figcaption"))
          : "",
    });
  }
  function walk(x) {
    const tag = x.localName;
    if (ignored.has(tag)) return;
    if (tag === "img" || tag === "image") return picture(x);
    if (tag === "hr") return add({ type: "separator" });
    if (
      tag === "figcaption" &&
      x.parentNode.localName === "figure" &&
      first(x.parentNode, "img")
    )
      return;
    if (tag === "table") {
      const rows = all(x, "tr")
        .map((r) =>
          children(r)
            .filter((c) => ["td", "th"].includes(c.localName))
            .map(inline),
        )
        .filter((r) => r.length);
      if (rows.length)
        add({
          type: "table",
          caption: value(first(x, "caption")),
          header: !!first(first(x, "tr"), "th"),
          rows: rows.map((r) => r.map((c) => c.text)),
          cellMarks: rows.map((r) => r.map((c) => c.marks)),
        });
    } else if (tag === "ul" || tag === "ol") {
      const list = {
        type: "list",
        ordered: tag === "ol",
        start: Number(attr(x, "start")) || 1,
        items: [],
        levels: [],
        itemMarks: [],
      };
      function collect(parent, d) {
        for (const li of children(parent).filter((c) => c.localName === "li")) {
          const item = inline(li);
          list.items.push(item.text);
          list.itemMarks.push(item.marks);
          list.levels.push(d);
          for (const sub of children(li))
            if (["ul", "ol"].includes(sub.localName)) collect(sub, d + 1);
        }
      }
      collect(x, 0);
      if (list.items.length) add(list);
    } else if (/^(h[1-6]|p|blockquote|pre|aside|figcaption|dt|dd)$/.test(tag)) {
      const b = inline(x);
      if (tag === "pre") {
        b.text = x.textContent;
        b.marks = [];
      }
      if (b.text) {
        const type =
          {
            blockquote: "quote",
            pre: "code",
            aside: "note",
            figcaption: "caption",
          }[tag] ||
          (["caption", "verse"].includes(attr(x, "class"))
            ? attr(x, "class")
            : "text");
        if (/^h/.test(tag))
          add({ ...b, type: "heading", level: Number(tag[1]) });
        else
          add({
            ...b,
            type,
            ...(type === "quote" ? { cite: value(first(x, "footer")) } : {}),
          });
      }
    } else {
      for (const child of children(x)) {
        if (child.nodeType === 1) walk(child);
        else if (child.nodeType === 3 && child.data.trim())
          add({ type: "text", text: child.data.trim() });
      }
      return;
    }
    for (const img of [...all(x, "img"), ...all(x, "image")]) picture(img);
  }
  walk(body);
  return blocks;
}
export async function importBook(fileBlob) {
  if (fileBlob.size > 256 * 1024 * 1024)
    throw Error("EPUB exceeds the 256 MB import limit.");
  const zip = await Zip.loadAsync(await fileBlob.arrayBuffer());
  const images = {};
  if (zip.file("META-INF/encryption.xml"))
    throw Error("Encrypted EPUB resources are not supported.");
  let size = 0;
  async function read(name, limit) {
    const entry = zip.file(name);
    if (!entry) throw Error("Missing EPUB file: " + name);
    const chunks = [];
    let bytes = 0;
    return new Promise((ok, fail) => {
      const stream = entry.internalStream("uint8array");
      stream
        .on("data", (chunk) => {
          bytes += chunk.length;
          size += chunk.length;
          if (bytes > limit || size > 384 * 1024 * 1024) {
            stream.pause();
            fail(Error("EPUB expands beyond the import limit."));
          } else chunks.push(chunk);
        })
        .on("end", () => ok(new Blob(chunks)))
        .on("error", fail)
        .resume();
    });
  }
  async function xml(name) {
    const text = await (await read(name, 12 * 1024 * 1024)).text();
    if (/<!ENTITY/i.test(text))
      throw Error("Unsupported XML entity declaration.");
    return new DOMParser({
      onError: (level, message) => {
        if (level === "fatalError") throw Error(message);
      },
    }).parseFromString(text, "application/xml");
  }
  const container = await xml("META-INF/container.xml");
  const opf = attr(first(container, "rootfile"), "full-path"),
    doc = await xml(opf);
  const metadata = first(doc, "metadata"),
    manifest = new Map(),
    assets = new Map();
  if (!metadata || !first(doc, "spine"))
    throw Error("Incomplete EPUB package.");
  const title = value(first(metadata, "title")) || "Untitled";
  let coverId = attr(
      all(metadata, "meta").find((x) => attr(x, "name") === "cover"),
      "content",
    ),
    nav,
    ncx;
  for (const x of all(doc, "item")) {
    const id = attr(x, "id"),
      file = resolve(opf, attr(x, "href")),
      type = attr(x, "media-type"),
      props = attr(x, "properties").split(/\s+/);
    manifest.set(id, { file, type });
    if (props.includes("cover-image")) coverId = id;
    if (props.includes("nav")) nav = file;
    if (type === "application/x-dtbncx+xml") ncx = file;
    if (
      /^image\/(jpeg|png|webp|gif)$/.test(type) &&
      file &&
      zip.file(file) &&
      !assets.has(file)
    ) {
      const blob = await read(file, 32 * 1024 * 1024);
      const signature = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
      const header = Array.from(signature, (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      if (!/^(ffd8ff|89504e47|47494638|52494646)/.test(header)) continue;
      const image = await createImageBitmap(blob);
      const key = "asset" + assets.size;
      try {
        if (!image.width || image.width * image.height > 40000000)
          throw Error("Image exceeds the supported dimensions.");
        const c = new OffscreenCanvas(image.width, image.height),
          ctx = c.getContext("2d");
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(image, 0, 0);
        images[key] = await jpeg(c, 0.94);
      } finally {
        image.close();
      }
      assets.set(file, key);
    }
  }
  let cover = assets.get(manifest.get(coverId)?.file);
  const pages = [],
    numbers = new Map(),
    toc = [];
  for (const item of all(doc, "itemref")) {
    const entry = manifest.get(attr(item, "idref"));
    if (!entry) throw Error("Missing EPUB reading order entry.");
    const { file } = entry;
    if (file === nav) continue;
    const chapter = await xml(file),
      body = first(chapter, "body");
    if (!body) throw Error("Only XHTML reading sections are supported.");
    const warnings = new Set();
    const blocks = blocksFor(body, file, assets, warnings);
    if (!blocks.length) {
      if (warnings.size)
        throw Error("An image-only section could not be read.");
      continue;
    }
    if (
      !pages.length &&
      blocks.length === 1 &&
      blocks[0].type === "image" &&
      (blocks[0].asset === cover || /cover/i.test(file))
    ) {
      cover = blocks[0].asset;
      continue;
    }
    const n = pages.length + 1;
    numbers.set(file, n);
    pages.push({
      n,
      blocks,
      links: [],
      warnings: [...warnings],
      fixed: false,
      auto: false,
      width: 1,
      height: 1,
    });
  }
  if (!pages.length) throw Error("No editable sections found.");
  const contents = nav || ncx;
  if (contents) {
    const tree = await xml(contents);
    const root = nav
      ? all(tree, "nav").find((x) =>
          attr(x, "epub:type").split(" ").includes("toc"),
        ) || first(tree, "nav")
      : first(tree, "navMap");
    if (root)
      for (const x of all(root, nav ? "a" : "navPoint")) {
        const target = nav ? attr(x, "href") : attr(first(x, "content"), "src");
        const n = numbers.get(resolve(contents, target)),
          title = value(nav ? x : first(x, "navLabel"));
        let depth = nav ? -1 : 0;
        for (
          let parent = x.parentNode;
          parent && parent !== root;
          parent = parent.parentNode
        )
          if (parent.localName === (nav ? "ol" : "navPoint")) depth++;
        if (n && title)
          toc.push({ title, n, depth: Math.max(0, Math.min(5, depth)) });
      }
  }
  if (!toc.length)
    for (const page of pages) {
      const heading = page.blocks.find((b) => b.type === "heading");
      toc.push({
        title: heading?.text || "Section " + page.n,
        n: page.n,
        depth: (heading?.level || 1) - 1,
      });
    }
  if (cover) images[1] = images[cover];
  else {
    const c = new OffscreenCanvas(600, 900),
      ctx = c.getContext("2d");
    ctx.fillStyle = "#10241e";
    ctx.fillRect(0, 0, 600, 900);
    ctx.fillStyle = "#9ee4be";
    ctx.font = "bold 34px sans-serif";
    ctx.fillText("EPUB", 45, 95);
    ctx.fillStyle = "white";
    ctx.font = "bold 44px sans-serif";
    (title.match(/.{1,19}(?:\s|$)|.{1,19}/gu) || [])
      .slice(0, 10)
      .forEach((line, i) => ctx.fillText(line, 45, 215 + i * 58, 510));
    images[1] = await jpeg(c, 0.9);
  }
  return {
    pages,
    assets: images,
    metadata: {
      format: "epub",
      title,
      author: all(metadata, "creator").map(value).join(", "),
      language: value(first(metadata, "language")) || "en",
      cover: 1,
      keep: true,
      toc,
      total: pages.length,
      count: pages.length,
      flags: pages.filter((p) => p.warnings.length).map((p) => p.n),
    },
  };
}

const esc = (s) =>
  String(s ?? "")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export async function exportBook(p, pages, getAsset) {
  if (pages.length !== p.total) throw Error("Finish processing before export");
  const retained = pages.filter((page) => !page.deleted);
  if (!retained.length)
    throw Error("Restore at least one page before exporting.");
  const available = new Set(retained.map((page) => page.n));
  const cover =
    p.cover === "custom"
      ? "custom"
      : p.format === "epub"
        ? 1
        : available.has(p.cover)
          ? p.cover
          : retained[0].n;
  const z = new Zip(),
    title = esc(p.title || "Untitled"),
    lang = esc(p.language || "en");
  z.file("mimetype", "application/epub+zip", { compression: "STORE" });
  z.file(
    "META-INF/container.xml",
    '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  );
  let manifest = "",
    spine = "",
    idx = 0;
  function add(name, data, mime, props = "") {
    const id = "r" + ++idx;
    manifest +=
      '<item id="' +
      id +
      '" href="' +
      name +
      '" media-type="' +
      mime +
      '" ' +
      props +
      "/>";
    z.file(name, data);
    return id;
  }
  const img = (name, alt = "") =>
    '<img src="' + name + '" alt="' + esc(alt) + '"/>';
  const html = (s, v = "") =>
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="' +
    lang +
    '"><head><title>' +
    title +
    "</title>" +
    v +
    "<style>body{line-height:1.45}img{max-width:100%;height:auto;max-height:96vh}figure{text-align:center;margin:1em 0}p{margin:.45em 0}a{color:inherit}small{font-size:.8em}table{border-collapse:collapse;width:100%;margin:1em 0}th,td{border:1px solid currentColor;padding:.35em;text-align:start;vertical-align:top;overflow-wrap:anywhere}th,caption{font-weight:bold}tr,blockquote,li{break-inside:avoid}blockquote{margin:1em 5%;padding-left:1em;border-left:.15em solid currentColor}blockquote footer{text-align:end;font-style:italic}ul,ol{padding-left:1.6em;margin:.6em 0}ul{list-style-type:disc}ol{list-style-type:decimal}li{margin:.25em 0}pre,.verse{white-space:pre-wrap;overflow-wrap:anywhere}.caption,figcaption{font-style:italic;font-size:.9em}aside{font-size:.9em}h1,h2,h3,h4,h5,h6{break-after:avoid}</style></head><body>" +
    s +
    "</body></html>";
  const xhtml = "application/xhtml+xml";
  function chapter(name, s, fixed) {
    const v = fixed
      ? '<meta name="viewport" content="width=' +
        fixed.width +
        ", height=" +
        fixed.height +
        '"/>'
      : "";
    const id = add(name, html(s, v), xhtml);
    spine +=
      '<itemref idref="' +
      id +
      '" ' +
      (fixed ? 'properties="rendition:layout-pre-paginated"' : "") +
      "/>";
  }
  async function source(n) {
    const blob = await getAsset(String(n));
    if (!blob) throw Error("Missing project image: " + n);
    return blob;
  }
  add(
    "cover.jpg",
    await (await source(cover)).arrayBuffer(),
    "image/jpeg",
    'properties="cover-image"',
  );
  chapter("cover.xhtml", "<figure>" + img("cover.jpg", p.title) + "</figure>");
  const toc = p.toc.filter((t) => available.has(Number(t.n))),
    starts = new Set(toc.map((t) => +t.n)),
    targets = available.has(1) ? ["", "cover.xhtml"] : [];
  let group = 0,
    wasFixed = true;
  for (const a of retained) {
    if (a.n === 1 && !p.keep) continue;
    if (a.fixed || wasFixed || starts.has(a.n)) group = a.n;
    targets[a.n] = "s" + group + ".xhtml#p" + a.n;
    wasFixed = a.fixed;
  }
  let body = "",
    name = "";
  function flush() {
    if (body) chapter(name, body);
    body = "";
  }
  for (const a of retained) {
    const n = a.n;
    if (n === 1 && !p.keep) continue;
    const next = targets[n].split("#")[0];
    if (next !== name) {
      flush();
      name = next;
    }
    const links = a.links.filter((l) => targets[l.n]);
    const ref = (l) => '<a href="' + targets[l.n] + '">' + l.n + "</a>";
    if (a.fixed) {
      add(n + ".jpg", await (await source(n)).arrayBuffer(), "image/jpeg");
      chapter(
        name,
        '<div id="p' +
          n +
          '" style="position:absolute;inset:0">' +
          img(n + ".jpg", "Page " + n) +
          links
            .map(
              (l) =>
                '<a style="position:absolute;left:' +
                Math.round(l.x * 100) +
                "%;top:" +
                Math.round(l.y * 100) +
                '%" href="' +
                targets[l.n] +
                '">&#8203;</a>',
            )
            .join("") +
          "</div>",
        a,
      );
      continue;
    }
    body += '<div id="p' + n + '">';
    let pageImage;
    const blocks = a.blocks.map((b) => ({ ...b, refs: [] }));
    for (const l of links) {
      const near = blocks.reduce(
        (best, b) =>
          !best || Math.abs(b.box[1] - l.y) < Math.abs(best.box[1] - l.y)
            ? b
            : best,
        null,
      );
      near?.refs.push(l);
    }
    for (const [i, b] of blocks.entries()) {
      const refs = b.refs.length
        ? " <small>[" + b.refs.map(ref).join(", ") + "]</small>"
        : "";
      if (b.type === "image") {
        const asset = n + "-" + i + ".jpg";
        if (p.format === "epub") {
          if (!/^asset[0-9]+$/.test(b.asset))
            throw Error("Missing EPUB image.");
          add(asset, await (await source(b.asset)).arrayBuffer(), "image/jpeg");
        } else {
          pageImage ??= await createImageBitmap(await source(n));
          const [x, y, w, h] = b.box.map((v, i) =>
            Math.round(v * (i % 2 ? a.height : a.width)),
          );
          const c = new OffscreenCanvas(Math.max(1, w), Math.max(1, h));
          c.getContext("2d").drawImage(pageImage, x, y, w, h, 0, 0, w, h);

          add(asset, await (await jpeg(c, 0.93)).arrayBuffer(), "image/jpeg");
        }
        body +=
          "<figure>" +
          img(asset, b.alt || "Illustration on page " + n) +
          refs +
          (b.caption ? "<figcaption>" + esc(b.caption) + "</figcaption>" : "") +
          "</figure>";
      } else {
        body += richBlock(b, refs);
      }
    }
    pageImage?.close();
    body += "</div>";
  }
  flush();
  const tree = [],
    parents = [tree];
  for (const t of toc) {
    const d = Math.max(0, Math.min(t.depth || 0, parents.length - 1));
    const item = { ...t, children: [] };
    parents[d].push(item);
    parents.length = d + 1;
    parents.push(item.children);
  }
  function list(items) {
    return (
      "<ol>" +
      items
        .map(
          (t) =>
            '<li><a href="' +
            targets[t.n] +
            '">' +
            esc(t.title || "Section") +
            "</a>" +
            (t.children.length ? list(t.children) : "") +
            "</li>",
        )
        .join("") +
      "</ol>"
    );
  }
  add(
    "nav.xhtml",
    html(
      '<nav epub:type="toc"><h1>Contents</h1>' +
        list(
          tree.length
            ? tree
            : [{ n: retained[0].n, title: p.title || "Start", children: [] }],
        ) +
        "</nav>",
    ),
    xhtml,
    'properties="nav"',
  );
  z.file(
    "book.opf",
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:' +
      p.id +
      "</dc:identifier><dc:title>" +
      title +
      "</dc:title><dc:language>" +
      lang +
      "</dc:language>" +
      (p.author?.trim()
        ? "<dc:creator>" + esc(p.author) + "</dc:creator>"
        : "") +
      '<meta property="dcterms:modified">' +
      new Date().toISOString().slice(0, 19) +
      "Z</meta></metadata><manifest>" +
      manifest +
      "</manifest><spine>" +
      spine +
      "</spine></package>",
  );
  return z.generateAsync({
    type: "blob",
    mimeType: "application/epub+zip",
    compression: "DEFLATE",
  });
}
