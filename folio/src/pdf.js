// Browser adaptation of Folio's desktop engine. PDF.js parses in its own
// worker. Render one page at a time and await its IndexedDB write before advancing.
import * as pdf from "pdfjs-dist/build/pdf.mjs";
import { createWorker } from "tesseract.js";
import { keys, set } from "idb-keyval";
import { pathBox, recognize, paragraphs, bounds } from "./structure.cjs";
import { profile, combineTitles } from "./headings.cjs";
import { fontTypes, decorate } from "./rich.cjs";

const asset = (path) => new URL(path, import.meta.url).href;
pdf.GlobalWorkerOptions.workerSrc = asset("pdf/pdf.worker.min.mjs");

function createCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function jpeg(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new Error("Could not render this PDF page.")),
      "image/jpeg",
      0.91,
    );
  });
}

// Tesseract.js reads its browser cache from idb-keyval's default store.
// Namespace only optional packs there. Bundled models use the PWA cache.
const packCode = /^[a-z]{3}(_sim)?$/;
const bundled = ["eng", "ind"];

export async function installPack(lang, buffer) {
  const bytes = new Uint8Array(buffer);
  if (
    !packCode.test(lang) ||
    bundled.includes(lang) ||
    bytes.length < 10000 ||
    bytes.length > 50000000 ||
    new DataView(bytes.buffer).getInt32(0, true) !== 24
  )
    throw new Error("Invalid language pack.");
  await set(`folio/${lang}.traineddata`, bytes);
}

export async function installedPacks() {
  return (await keys())
    .map(
      (key) =>
        typeof key === "string" && key.match(/^folio\/(.+)\.traineddata$/)?.[1],
    )
    .filter((code) => code && packCode.test(code) && !bundled.includes(code));
}

async function openOCR({ lang = "eng" }) {
  if (!bundled.includes(lang) && !(await installedPacks()).includes(lang))
    throw new Error("Install this recognition language in Settings first.");
  return new Promise((resolve, reject) => {
    createWorker(lang, 1, {
      workerPath: asset("ocr/worker.min.js"),
      workerBlobURL: false,
      corePath: asset("ocr/core"),
      langPath: asset("ocr/models"),
      gzip: false,
      cachePath: "folio",
      cacheMethod: bundled.includes(lang) ? "none" : "readOnly",
      errorHandler: reject,
    }).then(resolve, reject);
  });
}

export async function retry(image, { box, ...options }) {
  const bitmap = await createImageBitmap(image);
  const [x, y, width, height] = box.map((value, index) =>
    Math.round(
      Math.min(1, Math.max(0, value)) *
        (index % 2 ? bitmap.height : bitmap.width),
    ),
  );
  const crop = createCanvas(width, height);
  try {
    if (!width || !height)
      throw new Error("Select a larger area to recognize.");
    crop
      .getContext("2d")
      .drawImage(bitmap, x, y, width, height, 0, 0, width, height);
  } finally {
    bitmap.close();
  }
  const ocr = await openOCR(options);
  try {
    const { data } = await ocr.recognize(crop);
    return data.text.trim();
  } finally {
    await ocr.terminate();
  }
}

export async function convert(file, options, emit) {
  const root = asset("pdf");
  const task = pdf.getDocument({
    data: await file.arrayBuffer(),
    iccUrl: root + "/iccs/",
    password: options.password,
    standardFontDataUrl: root + "/standard_fonts/",
    cMapUrl: root + "/cmaps/",
    cMapPacked: true,
    wasmUrl: root + "/wasm/",
    fontExtraProperties: true,
    useSystemFonts: true,
  });
  let doc;
  let ocr;
  async function target(dest) {
    try {
      if (typeof dest === "string") dest = await doc.getDestination(dest);
      return Number.isInteger(dest[0])
        ? dest[0] + 1
        : 1 + (await doc.getPageIndex(dest[0]));
    } catch {
      return null;
    }
  }
  const toc = [];
  async function walk(items, depth = 0) {
    for (const i of items || []) {
      let n = await target(i.dest);
      if (n) toc.push({ title: i.title, n, depth });
      await walk(i.items, depth + 1);
    }
  }
  try {
    doc = await task.promise;
    await walk(await doc.getOutline());
    const { info } = await doc.getMetadata();
    await emit({
      total: doc.numPages,
      title: info.Title,
      author: info.Author,
      toc,
    });
    const headings = await profile(doc, toc, options.force);
    for (let n = 1; n <= doc.numPages; n++) {
      if (options.done?.includes(n)) continue;
      const page = await doc.getPage(n),
        v = page.getViewport({ scale: 1 }),
        scale = Math.min(3, Math.sqrt(6500000 / (v.width * v.height)));
      const canvas = createCanvas(
          Math.ceil(v.width * scale),
          Math.ceil(v.height * scale),
        ),
        ctx = canvas.getContext("2d");
      await page.render({
        canvasContext: ctx,
        viewport: page.getViewport({ scale }),
      }).promise;
      const image = await jpeg(canvas);
      const W = canvas.width,
        H = canvas.height;
      let blocks = [],
        warnings = [],
        lines = [],
        links = [];
      const text = (await page.getTextContent()).items.filter((i) =>
        i.str?.trim(),
      );
      const rect = (x, y, w, h) => [x / W, y / H, w / W, h / H];
      const addImage = (box) => blocks.push({ type: "image", box });
      const ops = await page.getOperatorList(),
        stack = [],
        paths = [];
      let m = v.transform,
        full = false;
      for (let i = 0; i < ops.fnArray.length; i++) {
        const fn = ops.fnArray[i],
          a = ops.argsArray[i];
        if (fn === pdf.OPS.constructPath) {
          const box = pathBox(a, m, v);
          if (box) paths.push(box);
        }
        if (fn === pdf.OPS.save) stack.push(m);
        if (fn === pdf.OPS.restore) m = stack.pop() || v.transform;
        if (fn === pdf.OPS.transform) m = pdf.Util.transform(m, a);
        if (
          [
            pdf.OPS.paintImageXObject,
            pdf.OPS.paintInlineImageXObject,
            pdf.OPS.paintImageMaskXObject,
          ].includes(fn)
        ) {
          const x = m[4] + Math.min(0, m[0]) + Math.min(0, m[2]),
            y = m[5] + Math.min(0, m[1]) + Math.min(0, m[3]),
            X = x + Math.abs(m[0]) + Math.abs(m[2]),
            Y = y + Math.abs(m[1]) + Math.abs(m[3]);
          const b = rect(
            x * scale,
            y * scale,
            (X - x) * scale,
            (Y - y) * scale,
          );
          if (b[2] * b[3] > 0.76) full = true;
          else if (b[2] > 0.025 && b[3] > 0.009) addImage(b);
        }
      }
      const scanned = !text.length || options.force;
      if (scanned) {
        blocks = [];
        try {
          if (!ocr) {
            ocr = await openOCR(options);
            await ocr.setParameters({ tessedit_pageseg_mode: "3" });
          }
          const data = (await ocr.recognize(image, {}, { blocks: true })).data;
          for (const b of data.blocks || [])
            for (const p of b.paragraphs || [])
              for (const l of p.lines || []) {
                const { x0, y0, x1, y1 } = l.bbox,
                  box = rect(x0, y0, x1 - x0, y1 - y0);
                if (l.confidence < 65 || !l.text.trim()) {
                  addImage(box);
                  warnings.push("Uncertain line kept as image");
                } else if (l.words?.length > 1) {
                  for (const word of l.words) {
                    const { x0, y0, x1, y1 } = word.bbox;
                    lines.push({
                      text: word.text,
                      box: rect(x0, y0, x1 - x0, y1 - y0),
                      h: y1 - y0,
                    });
                  }
                } else lines.push({ text: l.text.trim(), box, h: y1 - y0 });
              }
          // Find remaining bands of artwork after masking recognized lines.
          const pixels = ctx.getImageData(0, 0, W, H).data;
          let start = -1,
            last = -1;
          for (let y = 0; y <= H; y += 2) {
            let ink = 0;
            for (let x = 0; x < W; x += 4)
              if (pixels[(y * W + x) * 4] < 170) ink++;
            if (ink > W / 400) {
              if (start < 0) start = y;
              last = y;
            }
            if (start >= 0 && (y - last > 14 || y >= H - 1)) {
              if (last - start > 6) {
                let lo = Math.max(0, start - 4),
                  hi = Math.min(H, last + 6);
                const within = lines.filter(
                  (l) => l.box[1] * H < hi && (l.box[1] + l.box[3]) * H > lo,
                );
                if (
                  !within.length ||
                  (hi - lo > Math.max(...within.map((l) => l.h)) * 2.5 &&
                    within.length < 3)
                ) {
                  lines = lines.filter((l) => !within.includes(l));
                  blocks = blocks.filter(
                    (b) => b.box[1] * H < lo || b.box[1] * H > hi,
                  );
                  addImage(rect(0, lo, W, hi - lo));
                  warnings.push("Artwork or unreadable area");
                }
              }
              start = -1;
            }
          }
        } catch (error) {
          warnings.push("OCR unavailable. Original preserved.");
          lines = [];
          blocks = [];
        }
      } else {
        for (const t of text) {
          const [x, y] = v.convertToViewportPoint(
              t.transform[4],
              t.transform[5],
            ),
            h = t.height * scale;
          const box = rect(x * scale, y * scale - h, t.width * scale, h);
          lines.push({
            text: t.str,
            box,
            h,
            bold: fontTypes(page, t).includes("strong"),
          });
        }
      }
      blocks.push(
        ...recognize(
          lines,
          paths,
          blocks,
          warnings,
          headings(n, scale, scanned),
        ),
      );
      blocks.sort((a, b) => a.box[1] - b.box[1]);
      const columns = blocks.filter(
        (b) => b.text && b.box[0] > 0.47 && b.box[2] < 0.48,
      );
      if (
        columns.length > 3 &&
        // Right-aligned attributions often look like a second column.
        columns.filter((r) =>
          blocks.some(
            (l) =>
              l.text &&
              l.box[0] + l.box[2] < r.box[0] &&
              Math.abs(l.box[1] - r.box[1]) < 0.009,
          ),
        ).length >= 3 &&
        blocks.filter((b) => b.text && b.box[2] > 0.55).length < 3 &&
        blocks.filter((b) => b.text && b.box[0] + b.box[2] < 0.53).length > 3
      ) {
        warnings.push("Check column order");
        const top = Math.min(...columns.map((b) => b.box[1]));
        const col = (b) =>
          b.box[1] < top - 0.018 ? 0 : b.box[0] < 0.47 ? 1 : 2;
        blocks.sort((a, b) => col(a) - col(b) || a.box[1] - b.box[1]);
      }
      combineTitles(
        blocks,
        toc.filter((t) => t.n === n),
        bounds,
      );
      const out = paragraphs(blocks);
      if (!scanned) decorate(out, text, page, v, ops, pdf.OPS);
      for (const a of await page.getAnnotations())
        if (a.dest) {
          const dest = await target(a.dest);
          if (dest) {
            const [x, y] = v.convertToViewportPoint(a.rect[0], a.rect[3]);
            links.push({ n: dest, x: x / v.width, y: y / v.height });
          }
        }
      let fixed =
        (scanned && n === 1 && full && blocks.length > 1) ||
        !out.length ||
        !out.some((b) => b.text || b.rows || b.items) ||
        (full && !scanned) ||
        (scanned && lines.length < 5 && blocks.length > 1) ||
        out.filter((b) => b.type === "image").length > 5;
      if (out.some((b) => b.items || b.rows) && (!full || (scanned && n !== 1)))
        fixed = false;
      if (!scanned && text.some((t) => t.str.includes("\0"))) {
        fixed = true;
        warnings.push("Unknown font encoding");
      }
      if (fixed) warnings.push("Original page preserved");
      if (scanned) warnings.push("Check scanned layout");
      await emit({
        n,
        image,
        blocks: out,
        links,
        fixed,
        warnings: [...new Set(warnings)],
        width: W,
        height: H,
      });
      canvas.width = canvas.height = 0;
      page.cleanup();
    }
  } finally {
    await ocr?.terminate();
    await task.destroy();
  }
}
