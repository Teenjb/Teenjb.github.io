import { importBook, exportBook } from "./epub.js";
import { asset } from "./store.js";
self.onmessage = async ({ data: { op, file, project, pages, assets } }) => {
  try {
    const result =
      op === "import"
        ? await importBook(file)
        : await exportBook(project, pages, async (key) =>
            assets ? assets[key] : asset(project.id, key),
          );
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
