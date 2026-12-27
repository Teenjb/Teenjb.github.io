import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument } from "pdf-lib";
import { readFile } from "node:fs/promises";
import { launch } from "./browser.mjs";

test(
  "offline conversion, page-switch save, Trash restore, EPUB download and re-import",
  { timeout: 60000 },
  async (t) => {
    const { browser, page, disconnect } = await launch();
    t.after(() => browser.close());
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const doc = await PDFDocument.create();
    for (const title of ["First", "Second"]) {
      const sheet = doc.addPage([400, 500]);
      sheet.drawText(title + " page in the test book.", {
        x: 20,
        y: 440,
        size: 18,
      });
      sheet.drawText("This is a sample paragraph for the editor.", {
        x: 20,
        y: 380,
        size: 14,
      });
    }
    async function openFile(name, mimeType, buffer) {
      const [chooser] = await Promise.all([
        page.waitForEvent("filechooser"),
        page.click("#new"),
      ]);
      await chooser.setFiles({ name, mimeType, buffer });
      await page.waitForSelector("#editor:visible, #importError:visible");
      if (await page.isVisible("#importError"))
        throw Error(await page.textContent("#importError p"));
      await page.waitForSelector("#export:enabled");
    }
    const ready = () => page.waitForSelector("#splash", { state: "detached" });
    await ready();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    disconnect();
    await page.reload();
    await ready();
    await openFile(
      "test.pdf",
      "application/pdf",
      Buffer.from(await doc.save()),
    );
    const block = page.locator("#blocks [contenteditable=true]").first();
    await block.fill("Saved offline text");
    await page.click("#next");
    await page.waitForFunction(() => a.n === 2);
    await page.click("#settings");
    await page.fill("#bookTitle", "Edited offline");
    await page.click("#close");
    await page.click("#back");
    await page.click(".more");
    await page
      .getByRole("button", { name: "Move to Trash", exact: true })
      .click();
    await page.click("#confirmRemove");
    await page.waitForSelector("#undoMove:visible");
    await page.reload();
    await ready();
    await page.click("#openTrash");
    await page.getByRole("button", { name: "Restore", exact: true }).click();
    await page.keyboard.press("Escape");
    await page.click("#pick");
    await page.waitForFunction(() => a?.n === 2);
    assert.equal(await page.textContent("#title"), "Edited offline");
    await page.click("#prev");
    await page.waitForFunction(() => a.n === 1);
    assert.equal(await block.textContent(), "Saved offline text");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.click("#export"),
    ]);
    assert.equal(download.suggestedFilename(), "Edited offline.epub");
    await page.click("#back");
    await openFile(
      "edited.epub",
      "application/epub+zip",
      await readFile(await download.path()),
    );
    await page.waitForSelector("#editor.epub");
    assert.equal(await block.textContent(), "Saved offline text");
    assert.deepEqual(errors, []);
  },
);
