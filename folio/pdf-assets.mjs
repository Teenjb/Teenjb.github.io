// Keep the PDF.js worker matched to the bundled API and avoid runtime CDNs.
import { cpSync } from "node:fs";

function copy(source, destination) {
  cpSync(
    new URL(source, import.meta.url),
    new URL("dist/" + destination, import.meta.url),
    { recursive: true },
  );
}

for (const dir of ["cmaps", "iccs", "standard_fonts", "wasm"])
  copy("node_modules/pdfjs-dist/" + dir, "pdf/" + dir);
copy(
  "node_modules/pdfjs-dist/build/pdf.worker.min.mjs",
  "pdf/pdf.worker.min.mjs",
);
copy("node_modules/pdfjs-dist/LICENSE", "pdf/LICENSE");

copy("models", "ocr/models");
for (const name of ["worker.min.js", "worker.min.js.LICENSE.txt"])
  copy("node_modules/tesseract.js/dist/" + name, "ocr/" + name);
copy("node_modules/tesseract.js/LICENSE.md", "ocr/LICENSE");
copy("node_modules/tesseract.js-core/LICENSE", "ocr/core/LICENSE");
// Tesseract chooses a compatible LSTM build using WASM feature detection.
for (const variant of ["", "simd-", "relaxedsimd-"]) {
  const name = `tesseract-core-${variant}lstm.wasm.js`;
  copy("node_modules/tesseract.js-core/" + name, "ocr/core/" + name);
}
