import { openDB } from "idb";
let connection;
export function db() {
  return (connection ??= openDB("folio-library", 1, {
    upgrade(database) {
      for (const name of ["projects", "pages", "assets"])
        database.createObjectStore(name);
    },
  }));
}
export const range = (id, after = 0) =>
  IDBKeyRange.bound([id, after], [id, []], true);
export async function write(id, edit) {
  const tx = (await db()).transaction(
    ["projects", "pages", "assets"],
    "readwrite",
  );
  const projects = tx.objectStore("projects"),
    pages = tx.objectStore("pages"),
    assets = tx.objectStore("assets");
  try {
    const p = await projects.get(id);
    await edit(p, pages, assets);
    if (p) await projects.put(p, id);
    await tx.done;
  } catch (error) {
    try {
      tx.abort();
    } catch {}
    await tx.done.catch(() => {});
    throw error;
  }
}
export async function purge(id, moved) {
  const tx = (await db()).transaction(
    ["projects", "pages", "assets"],
    "readwrite",
  );
  const p = await tx.objectStore("projects").get(id);
  if (moved && p?.moved === moved) {
    await Promise.all([
      tx.objectStore("projects").delete(id),
      ...["pages", "assets"].map((name) =>
        tx.objectStore(name).delete(range(id)),
      ),
    ]);
  }
  await tx.done;
}

// WebKit can reject Blob writes in ephemeral sessions. Keep bytes and MIME
// type together, and convert before opening a transaction so it stays active.
export async function encode(blob) {
  return { bytes: await blob.arrayBuffer(), type: blob.type };
}
export async function asset(id, key) {
  const value = await (await db()).get("assets", [id, String(key)]);
  if (!value || value instanceof Blob) return value;
  return new Blob([value.bytes], { type: value.type });
}
