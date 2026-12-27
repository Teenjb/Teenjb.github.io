import { chromium, webkit } from "playwright-core";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
export async function launch() {
  const types = {
    ".mjs": "text/javascript",
    ".js": "text/javascript",
    ".wasm": "application/wasm",
    ".css": "text/css",
    ".html": "text/html",
    ".webmanifest": "application/manifest+json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
  };
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;
    try {
      if (!path.startsWith("/folio/")) throw Error();
      const file = path.slice(7) || "index.html";
      const data = await readFile(new URL("../dist/" + file, import.meta.url));
      res.setHeader(
        "Content-Type",
        types[extname(file)] || "application/octet-stream",
      );
      res.end(data);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  server.unref();
  const browser =
    process.env.BROWSER === "webkit"
      ? await webkit.launch()
      : await chromium.launch({ executablePath: process.env.CHROME_PATH });
  browser.on("disconnected", () => server.close());
  const page = await browser.newPage();
  page.on("pageerror", console.error);
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text().slice(0, 300));
  });
  await page.goto("http://127.0.0.1:" + server.address().port + "/folio/");
  return {
    browser,
    page,
    disconnect() {
      server.close();
      server.closeAllConnections();
    },
  };
}
