import { build } from "esbuild";
import { cp, rm, readdir, readFile, writeFile } from "node:fs/promises";
import { relative, sep } from "node:path";
import { createHash } from "node:crypto";
await rm("dist", { recursive: true, force: true });
for (const file of await readdir("src")) {
  if (
    /\.(css|svg|png|html|webmanifest)$/.test(file) ||
    ["assets", "ui.js", "splash.js", "navigation.js"].includes(file)
  )
    await cp("src/" + file, "dist/" + file, { recursive: true });
}
await import("./pdf-assets.mjs");
for (const [entry, format] of [
  ["editor.mjs", "iife"],
  ["api.js", "iife"],
  ["worker.js", "esm"],
  ["pdf.js", "esm"],
]) {
  await build({
    entryPoints: ["src/" + entry],
    bundle: true,
    format,
    outdir: "dist",
    external: ["./pdf.js"],
    minify: true,
    legalComments: "eof",
  });
}
const hash = createHash("sha256");
const paths = [];
for (const file of (
  await readdir("dist", { recursive: true, withFileTypes: true })
).filter((f) => f.isFile())) {
  paths.push(
    [...relative("dist", file.parentPath).split(sep), file.name]
      .filter(Boolean)
      .join("/"),
  );
}
for (const path of paths.sort())
  hash.update(path).update(await readFile("dist/" + path));
await writeFile(
  "dist/sw.js",
  'const version="folio-' +
    hash.digest("hex").slice(0, 16) +
    '", files=' +
    JSON.stringify(paths) +
    ";\n" +
    (await readFile("src/sw.js", "utf8")),
);
