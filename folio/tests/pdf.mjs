import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument } from "pdf-lib";
import { launch } from "./browser.mjs";

test(
  "PDF extraction, resume, local OCR and optional pack cache",
  { timeout: 45000 },
  async (t) => {
    const doc = await PDFDocument.create();
    doc.setTitle("Folio Test");
    doc.addPage([400, 400]);
    const text = doc.addPage([400, 400]);
    text.drawText("Testing Folio", { x: 20, y: 350, size: 24 });
    text.drawText("Local text recognition with Folio.", {
      x: 20,
      y: 300,
      size: 16,
    });
    text.drawText("We are testing OCR extraction.", {
      x: 20,
      y: 270,
      size: 16,
    });

    const { browser, page } = await launch();
    t.after(() => browser.close());
    const result = await page.evaluate(
      async (bytes) => {
        const { convert, retry, installPack, installedPacks } =
          await import("./pdf.js");
        const file = new Blob([new Uint8Array(bytes)], {
          type: "application/pdf",
        });
        const run = async (force) => {
          const pages = [];
          await convert(file, { force, done: [1] }, async (p) => {
            await new Promise((resolve) => setTimeout(resolve, 5));
            pages.push(p);
          });
          return pages;
        };
        const [metadata, source] = await run(false);
        const [, scan] = await run(true);

        // A local fixture exercises the optional model cache without a network download.
        const pack = await (
          await fetch("./ocr/models/eng.traineddata")
        ).arrayBuffer();
        await installPack("tst", pack);
        const retryText = await retry(source.image, {
          box: [0, 0, 1, 1],
          lang: "tst",
        });
        return {
          metadata,
          page: source.n,
          image: source.image.type,
          text: source.blocks.map((b) => b.text).join(" "),
          warnings: source.warnings,
          scan: scan.blocks.map((b) => b.text).join(" "),
          flags: scan.warnings,
          retryText,
          installed: await installedPacks(),
        };
      },
      [...(await doc.save())],
    );
    assert.equal(result.metadata.total, 2);
    assert.equal(result.metadata.title, "Folio Test");
    assert.equal(result.page, 2);
    assert.equal(result.image, "image/jpeg");
    assert.deepEqual(result.warnings, []);
    assert.ok(result.flags.includes("Check scanned layout"));
    assert.ok(result.installed.includes("tst"));
    for (const output of [result.text, result.scan, result.retryText])
      assert.match(output, /Local text recognition/);
  },
);
