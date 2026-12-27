import { db, write, purge, range, asset, encode } from "./store.js";
import markup from "./markup.cjs";
const pdf = () => import("./pdf.js");
let running,
  notify = () => {};

function book(message) {
  return new Promise((resolve, reject) => {
    const worker = new Worker("worker.js", { type: "module" });
    const timer = setTimeout(() => {
      worker.terminate();
      reject(Error("EPUB processing timed out."));
    }, 180000);
    worker.onerror = (e) => {
      clearTimeout(timer);
      worker.terminate();
      reject(Error(e.message || "EPUB processing failed"));
    };
    worker.onmessage = ({ data }) => {
      clearTimeout(timer);
      worker.terminate();
      data.error ? reject(Error(data.error)) : resolve(data.result);
    };
    worker.postMessage(message);
  });
}
function choose(accept) {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = () => resolve(input.files[0]);
    input.oncancel = () => resolve();
    input.click();
  });
}
async function jpeg(blob, width) {
  const image = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, width / image.width);
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(Error("Cannot read cover"))),
      "image/jpeg",
      0.93,
    ),
  );
}
function url(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
function start(project, password) {
  if (running) throw Error("Pause the running conversion first.");
  const { id, count, lang, force } = project;
  const job = (running = { id });
  async function run() {
    const { convert } = await pdf();
    const done = Array.from({ length: count }, (_, i) => i + 1);
    await convert(
      await asset(id, "source"),
      { password, lang, force, done },
      async ({ image, ...page }) => {
        if (job !== running) throw Error("Paused");
        const encoded = image && (await encode(image));
        await write(id, (p, pages, assets) => {
          if (!p || p.moved || job !== running)
            throw Error("Project unavailable");
          if (!page.n) {
            if (!p.total) {
              p.total = page.total;
              p.title =
                (page.title || p.title) + (p.newCopy ? " · New analysis" : "");
              p.author = page.author || "";
              p.toc = page.toc;
              p.auto = !p.toc.length;
            }
            return;
          }
          if (p.count + 1 !== page.n)
            throw Error("Page order changed. Resume the conversion.");
          page.auto = page.fixed;
          if (page.n === 1) p.keep = !page.fixed || p.total === 1;
          const heading =
            p.auto &&
            !page.fixed &&
            page.blocks.find((b) => b.type === "heading");
          if (heading)
            p.toc.push({
              n: page.n,
              title: heading.text,
              depth: heading.level - 1,
            });
          p.count = page.n;
          if (page.warnings.length) p.flags.push(page.n);
          return Promise.all([
            pages.put(page, [id, page.n]),
            assets.put(encoded, [id, String(page.n)]),
          ]);
        });
        notify({ id, msg: "" });
      },
    );
  }
  run().then(
    () => finish("Conversion complete"),
    (error) => finish(error.message),
  );
  function finish(msg) {
    if (job !== running) return;
    running = null;
    notify({ id, msg });
  }
}
async function create({ file, lang, force, copyTitle }) {
  if (running) throw Error("Pause the running conversion first.");
  file ??= await choose(".pdf,.epub");
  if (!file) return;
  if (!/\.(pdf|epub)$/i.test(file.name)) throw Error("Choose a PDF or EPUB.");
  navigator.storage?.persist?.().catch(() => {});
  const id = crypto.randomUUID();
  const epub = /\.epub$/i.test(file.name);
  const source = file.slice(0, file.size, file.type);
  const { metadata, pages, assets } = epub
    ? await book({ op: "import", file: source })
    : {
        metadata: {
          title: copyTitle || file.name.slice(0, -4),
          language: "en",
          author: "",
          lang: lang || "eng",
          force,
          newCopy: !!copyTitle,
          flags: [],
          count: 0,
          toc: [],
        },
        pages: [],
        assets: { source },
      };
  const project = { id, ...metadata };
  for (const key of Object.keys(assets))
    assets[key] = await encode(assets[key]);
  const tx = (await db()).transaction(
    ["projects", "assets", "pages"],
    "readwrite",
  );
  await Promise.all([
    tx.objectStore("projects").add(project, id),
    ...pages.map((page) => tx.objectStore("pages").put(page, [id, page.n])),
    ...Object.entries(assets).map(([key, value]) =>
      tx.objectStore("assets").put(value, [id, key]),
    ),
    tx.done,
  ]);
  if (!epub) start(project);
  return id;
}
function commit({ id, page, settings }) {
  return write(id, (p, pages) => {
    if (!p || p.moved) throw Error("Project unavailable");
    Object.assign(p, settings);
    if (settings.toc) p.auto = false;
    if (page) {
      const deleted = new Set(p.deleted);
      if (page.deleted) deleted.add(page.n);
      else deleted.delete(page.n);
      if (deleted.size >= p.total) throw Error("Keep at least one page.");
      p.deleted = [...deleted];
      return pages.put(page, [id, page.n]);
    }
  });
}
async function call(op, id, a = {}) {
  if (op === "new") return create(a);
  if (op === "cover") {
    const file = await choose("image/png,image/jpeg");
    if (!file) return;
    const cover = await encode(await jpeg(file, 2000));
    return write(id, (p, pages, assets) => {
      p.cover = "custom";
      return assets.put(cover, [id, "custom"]);
    });
  }
  const database = await db();
  if (op === "list") {
    const items = [],
      trash = [];
    for (const p of await database.getAll("projects")) {
      if (!p.moved) items.push(p);
      else if (p.expires <= Date.now()) await purge(p.id, p.moved);
      else trash.push(p);
    }
    return {
      items,
      trash: trash.sort((a, b) => b.moved - a.moved),
      running: running?.id,
      langs: ["eng", "ind", ...(await (await pdf()).installedPacks())],
    };
  }
  if (op === "pack") {
    if (!/^[a-z]{3}(_sim)?$/.test(a.code)) throw Error("Invalid language");
    const response = await fetch(
      "https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/" +
        a.code +
        ".traineddata",
      { referrerPolicy: "no-referrer" },
    );
    if (!response.ok) throw Error("Language pack unavailable");
    return (await pdf()).installPack(a.code, await response.arrayBuffer());
  }
  if (op === "preview")
    return a.map((b) => (b.type === "image" ? null : markup(b)));
  const p = await database.get("projects", id);
  if (!p) throw Error("Project unavailable");
  if (op === "thumbnail" || op === "thumb") {
    let key = p.cover || 1;
    if (p.format !== "epub" && p.deleted?.includes(key)) {
      key = 1;
      while (p.deleted.includes(key)) key++;
    }
    const blob = await asset(id, key);
    return blob ? url(op === "thumbnail" ? await jpeg(blob, 320) : blob) : "";
  }
  if (op === "restore")
    return write(id, (q) => {
      delete q.moved;
      delete q.expires;
    });
  if (op === "purge" && a.confirmed) return purge(id, a.moved);
  if (p.moved) throw Error("Restore this project first.");
  const active = running?.id === id;
  switch (op) {
    case "get":
      return { ...p, running: active };
    case "trash":
      if (active) throw Error("Pause conversion first.");
      return write(id, (q) => {
        q.moved = Date.now();
        q.expires = q.moved + 30 * 86400000;
      });
    case "reanalyze":
      return create({
        file: new File([await asset(id, "source")], "copy.pdf"),
        copyTitle: p.title,
        lang: p.lang,
        force: p.force,
      });
    case "pause":
      if (active) running = null;
      return;
    case "resume":
      return start(p, a.password);
    case "settings":
      return commit({ id, settings: a });
    case "resolve":
      return write(id, (q) => {
        q.flags = q.flags.filter((i) => i !== a.n);
      });
    case "retry":
      return (await pdf()).retry(await asset(id, a.n), a);
    case "outline": {
      const rows = [];
      for (const page of await database.getAll("pages", range(id, a.after))) {
        if (page.deleted || page.fixed) continue;
        page.blocks.forEach((b, index) => {
          if (b.type === "heading" && b.text?.trim())
            rows.push({
              n: page.n,
              index,
              level: b.level || 2,
              text: b.text.trim(),
            });
        });
      }
      return rows;
    }
    case "page": {
      const data = await database.get("pages", [id, a.n]);
      if (!data) return null;
      if (p.format !== "epub")
        return { data, image: await url(await asset(id, a.n)) };
      const images = {};
      for (const b of data.blocks)
        if (b.asset && !images[b.asset])
          images[b.asset] = await url(await asset(id, b.asset));
      return { data, images };
    }
    case "export": {
      const pages = await database.getAll("pages", range(id));
      const blob = await book({ op, project: p, pages });
      const link = document.createElement("a");
      link.download =
        (p.title || "Book").replace(/[\\/:*?"<>|]/g, "-").slice(0, 140) +
        ".epub";
      link.href = URL.createObjectURL(blob);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      return link.download;
    }
    default:
      throw Error("Unknown operation");
  }
}
window.api = {
  call,
  commit,
  watch(fn) {
    notify = fn;
  },
};

async function prepareOffline() {
  const output = document.getElementById("offlineState");
  if (!("serviceWorker" in navigator)) {
    output.textContent = "Offline mode unavailable in this browser.";
    return;
  }
  try {
    const registration = await navigator.serviceWorker.register("./sw.js");
    const worker = registration.installing;
    if (worker && !registration.active) {
      worker.addEventListener("statechange", () => {
        if (worker.state === "redundant")
          output.textContent =
            "Offline setup failed. Check your connection and reload.";
      });
    }
    await navigator.serviceWorker.ready;
    output.textContent = "Ready offline · English and Indonesian included.";
  } catch {
    output.textContent =
      "Offline setup unavailable. Check your browser settings and reload.";
  }
}
prepareOffline();
