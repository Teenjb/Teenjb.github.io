import assert from "node:assert/strict";
import test from "node:test";
import Zip from "jszip";
import { launch } from "./browser.mjs";

// Manifest order intentionally differs from spine order.
async function fixture(encrypted = false) {
  const z = new Zip();
  z.file("mimetype", "application/epub+zip");
  z.file(
    "META-INF/container.xml",
    '<container><rootfiles><rootfile full-path="Books/content.opf"/></rootfiles></container>',
  );
  z.file(
    "Books/content.opf",
    `<package xmlns:dc="http://purl.org/dc/elements/1.1/">
    <metadata><dc:title>City gardens</dc:title><dc:creator>River Lane</dc:creator><dc:language>en</dc:language></metadata>
    <manifest>
      <item id="c" href="Text/second.xhtml" media-type="application/xhtml+xml"/>
      <item id="b" href="Text/first.xhtml" media-type="application/xhtml+xml"/>
      <item id="a" href="garden%20art.png" media-type="image/png" properties="cover-image"/>
      <item id="n" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    </manifest>
    <spine><itemref idref="b"/><itemref idref="c"/></spine>
  </package>`,
  );
  z.file(
    "Books/garden art.png",
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAABHNCSVQICAgIfAhkiAAAAAFzUkdCAK7OHOkAAAALSURBVAiZY2BABwAAEgABb/pjtwAAAABJRU5ErkJggg==",
    { base64: true },
  );
  z.file(
    "Books/nav.xhtml",
    '<html xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="Text/first.xhtml">First</a><ol><li><a href="Text/second.xhtml#beds">Second</a></li></ol></li></ol></nav></body></html>',
  );
  z.file(
    "Books/Text/first.xhtml",
    '<html><body><h1>Morning walks</h1><p>We planted <strong>basil</strong> and <em>mint</em>.</p><blockquote>Start small.</blockquote><ul><li>Sunshine</li><li>Water</li></ul><script>throw Error("unsafe")</script></body></html>',
  );
  z.file(
    "Books/Text/second.xhtml",
    '<html><body><h2 id="beds">Raised beds</h2><table><tr><th>Plant</th></tr><tr><td>Mint</td></tr></table><img src="../garden%20art.png" alt="garden"/></body></html>',
  );
  if (encrypted) z.file("META-INF/encryption.xml", "<encryption/>");
  return z.generateAsync({ type: "base64", compression: "DEFLATE" });
}

test(
  "EPUB worker imports, edits, exports and reopens local books",
  { timeout: 30000 },
  async (t) => {
    const { browser, page } = await launch();
    t.after(() => browser.close());
    const result = await page.evaluate(
      async ([plain, encrypted]) => {
        const file = (data) =>
          new File(
            [Uint8Array.from(atob(data), (c) => c.charCodeAt(0))],
            "garden.epub",
            { type: "application/epub+zip" },
          );
        function run(message) {
          const worker = new Worker("./worker.js", { type: "module" });
          return new Promise((resolve, reject) => {
            worker.onerror = (e) => reject(new Error(e.message));
            worker.onmessage = ({ data }) => {
              if (data.error) reject(new Error(data.error));
              else if ("result" in data) resolve(data.result);
            };
            worker.postMessage(message);
          }).finally(() => worker.terminate());
        }
        const { metadata, pages, assets } = await run({
          op: "import",
          file: file(plain),
        });
        pages[0].blocks[0].text = "Updated & edited";
        const project = { ...metadata, id: crypto.randomUUID() };
        const book = await run({ op: "export", project, pages, assets });
        const next = await run({
          op: "import",
          file: new File([book], "edited.epub", { type: book.type }),
        });
        const error = await run({ op: "import", file: file(encrypted) }).then(
          () => "",
          (e) => e.message,
        );
        return {
          metadata,
          next: next.metadata,
          pages: next.pages,
          error,
          type: book.type,
          bytes: [...new Uint8Array(await book.arrayBuffer())],
        };
      },
      [await fixture(), await fixture(true)],
    );
    assert.match(result.error, /Encrypted/);
    assert.equal(result.type, "application/epub+zip");
    assert.equal(result.metadata.title, "City gardens");
    assert.equal(result.metadata.author, "River Lane");
    assert.deepEqual(
      result.metadata.toc.map((t) => [t.n, t.depth]),
      [
        [1, 0],
        [2, 1],
      ],
    );
    assert.deepEqual(result.next, result.metadata);
    assert.deepEqual(
      result.pages[0].blocks.map((b) => b.type),
      ["heading", "text", "quote", "list"],
    );
    assert.deepEqual(
      result.pages[1].blocks.map((b) => b.type),
      ["heading", "table", "image"],
    );
    assert.equal(result.pages[0].blocks[0].text, "Updated & edited");
    const zip = await Zip.loadAsync(Uint8Array.from(result.bytes));
    const first = await zip.file("s1.xhtml").async("string");
    assert.match(first, /<strong>basil<\/strong> and <em>mint<\/em>/);
    assert.doesNotMatch(first, /unsafe/);
    assert.match(await zip.file("s2.xhtml").async("string"), /alt="garden"/);
  },
);
