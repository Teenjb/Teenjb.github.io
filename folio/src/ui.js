const $ = (id) => document.getElementById(id),
  call = api.call,
  click = (id, f) => ($(id).onclick = f);
let id,
  p,
  a,
  n = 1,
  historyStack = [],
  future = [],
  preview = false;
function status(s) {
  $("status").textContent = $("status").title = s;
}
window.onunhandledrejection = (e) => {
  status(e.reason.message);
  console.error(e.reason);
};
function el(parent, tag, text, attrs = {}) {
  const x = document.createElement(tag);
  if (text != null) x.textContent = text;
  Object.assign(x, attrs);
  parent.append(x);
  return x;
}
const button = (parent, text, onclick) =>
  el(parent, "button", text, { onclick });
const languages = {
  eng: "English",
  ind: "Indonesian",
  fra: "French",
  deu: "German",
  spa: "Spanish",
  jpn: "Japanese",
  chi_sim: "Chinese (Simplified)",
  ara: "Arabic",
  ita: "Italian",
  kor: "Korean",
  por: "Portuguese",
};
let books = [],
  runningId,
  thumbnailCache = new Map(),
  session = 0,
  currentFeature;
const installed = new Set(),
  downloading = new Set();
function applyLanguages(langs) {
  langs.forEach((code) => installed.add(code));
  const selected = localStorage.getItem("folio.scanLanguage") || "eng";
  $("lang").replaceChildren();

  for (const code of installed)
    el($("lang"), "option", languages[code] || code, { value: code });
  $("lang").value = installed.has(selected) ? selected : "eng";
  $("force").checked = localStorage.getItem("folio.forceOCR") === "true";
  $("packs").replaceChildren();
  for (const [code, name] of Object.entries(languages)) {
    const row = el($("packs"), "div");
    el(row, "span", name);
    if (installed.has(code))
      el(row, "span", "Installed", { className: "installed" });
    else {
      const btn = button(
        row,
        downloading.has(code) ? "Downloading…" : "Download",
        async () => {
          btn.disabled = true;
          btn.textContent = "Downloading…";
          downloading.add(code);
          $("packStatus").textContent = "Downloading " + name + "…";
          try {
            await call("pack", null, { code });
            installed.add(code);
            $("packStatus").textContent = name + " installed";
          } catch (e) {
            $("packStatus").textContent =
              "Could not download " +
              name +
              ". Check your connection and retry.";
          } finally {
            downloading.delete(code);
            applyLanguages([]);
          }
        },
      );
      btn.disabled = downloading.has(code);
      btn.ariaLabel = "Download " + name;
    }
  }
}
$("lang").onchange = () =>
  localStorage.setItem("folio.scanLanguage", $("lang").value);
$("force").onchange = () =>
  localStorage.setItem("folio.forceOCR", $("force").checked);
click("preferences", () => {
  if (!document.querySelector("dialog[open]")) $("prefs").showModal();
});
function lastPage(item) {
  const page = +localStorage.getItem("folio.page." + item.id);
  return page > 0 && page <= item.count ? page : 1;
}
const covers = new IntersectionObserver(
  (entries) => {
    for (const { target, isIntersecting } of entries)
      if (isIntersecting) {
        covers.unobserve(target);
        const key = target.dataset.key;
        if (!thumbnailCache.has(key))
          thumbnailCache.set(
            key,
            call("thumbnail", key).catch(() => ""),
          );
        thumbnailCache.get(key).then((src) => {
          if (!src || !target.isConnected || target.dataset.key !== key) return;
          const img = new Image();
          img.alt = "";
          img.onload = () => {
            if (target.dataset.key === key) target.replaceChildren(img);
          };
          img.src = src;
        });
      }
  },
  { rootMargin: "240px" },
);
function cover(parent, item) {
  const shell = el(parent, "span", null, { className: "binding" });
  el(shell, "span", item?.title || "Folio.", { className: "fallback" });
  if (!item) return;
  shell.dataset.key = item.id;
  if (item.count) covers.observe(shell);
}
function feature() {
  const item = books[0];
  currentFeature = item;
  $("featuredArt").replaceChildren();
  cover($("featuredArt"), item);
  $("eyebrow").textContent = item ? "LAST OPENED" : "FOLIO WORKSPACE";
  const title = $("featureTitle");
  title.textContent = item?.title || "Your library starts here.";
  title.title = title.textContent;
  $("featureInfo").textContent = item
    ? [
        item.author,
        item.count
          ? (item.format === "epub" ? "Section " : "Page ") +
            lastPage(item) +
            " of " +
            (item.total || item.count)
          : "Ready to resume",
      ]
        .filter(Boolean)
        .join("  ·  ")
    : "Drop a PDF to convert it or an EPUB to start editing.";
  $("pick").textContent = item
    ? "Continue editing  →"
    : "Choose PDF or EPUB  →";
  $("feature").classList.toggle("longTitle", !!item && item.title.length > 45);
}
function actionsMenu(parent, label, style) {
  const menu = el(parent, "div", null, {
    popover: "auto",
    className: "projectMenu",
  });
  const more = button(parent, "•••", () => {
    if (menu.matches(":popover-open")) {
      menu.hidePopover();
      return;
    }
    closeMenus();
    menu.showPopover({ source: more });
    menu.dataset.scroll = scrollY;
    const r = more.getBoundingClientRect();
    menu.style.left = Math.max(8, r.right - menu.offsetWidth) + "px";
    menu.style.top =
      (r.bottom + menu.offsetHeight + 10 > innerHeight
        ? r.top - menu.offsetHeight - 4
        : r.bottom + 4) + "px";
  });
  more.className = style;
  more.ariaLabel = label;
  menu.ontoggle = () =>
    (more.ariaExpanded = String(menu.matches(":popover-open")));
  return menu;
}
function closeMenus() {
  for (const menu of document.querySelectorAll(".projectMenu:popover-open"))
    menu.hidePopover();
}
function renderShelf() {
  const panel = $("projects"),
    grid = localStorage.getItem("folio.shelfView") !== "list";
  panel.classList.toggle("rows", !grid);
  $("grid").ariaPressed = String(grid);
  $("list").ariaPressed = String(!grid);
  panel.querySelectorAll(".binding").forEach((node) => covers.unobserve(node));
  panel.replaceChildren();
  const query = $("search").value.trim().toLocaleLowerCase();
  const filtered = books.filter((item) =>
    [item.title, item.author].some((value) =>
      value?.toLocaleLowerCase().includes(query),
    ),
  );
  const sort = $("sort").value;
  if (sort !== "recent")
    filtered.sort((a, b) =>
      (a[sort] || "").localeCompare(b[sort] || "", undefined, {
        numeric: true,
        sensitivity: "base",
      }),
    );
  $("totalBooks").textContent = filtered.length;
  if (query && !filtered.length) {
    const empty = el(panel, "div", null, { className: "empty" });
    el(empty, "strong", "No matching books");
    button(empty, "Clear search", () => {
      $("search").value = "";
      renderShelf();
    });
    return;
  }
  for (const item of filtered) {
    const c = el(panel, "article", null, { className: "shelfItem" });
    const open = button(c, "", () => openProject(item.id));
    open.className = "openBook";
    open.ariaLabel = "Open " + item.title;
    const stage = el(open, "span", null, { className: "coverStage" });
    cover(stage, item);
    const info = el(open, "span", null, { className: "details" });
    el(info, "strong", item.title, { title: item.title });
    if (item.author) el(info, "span", item.author, { className: "author" });
    const ready = item.total && item.count === item.total;
    const count = item.count - (item.deleted?.length || 0);
    const label = ready
      ? count +
        (item.format === "epub" ? " section" : " page") +
        (count === 1 ? "" : "s")
      : (runningId === item.id ? "Processing" : "Paused") +
        " · " +
        item.count +
        " / " +
        (item.total || "…");
    el(info, "span", label, { className: "bookStatus" });
    if (!ready)
      el(info, "progress", null, {
        value: item.count,
        max: item.total || 1,
        ariaLabel: "Conversion progress",
      });
    const menu = actionsMenu(c, "Actions for " + item.title, "more");
    button(menu, "Open project", () => {
      menu.hidePopover();
      openProject(item.id);
    });
    if (item.format !== "epub")
      button(menu, "Analyze copy", async () => {
        menu.hidePopover();
        const key = await call("reanalyze", item.id);
        if (key) await openProject(key);
      });
    button(menu, "Move to Trash", async () => {
      menu.hidePopover();
      if (runningId === item.id)
        return status("Pause the conversion before deleting this project.");
      const confirmed = await confirmRemoval(
        "Move to Trash",
        "Move “" + item.title + "” to Trash?",
        "You can restore this project and its saved edits for 30 days. Your original file and exported EPUBs are unaffected.",
      );
      if (!confirmed) return;
      await call("trash", item.id);
      clearTrashUndo();
      undoId = item.id;
      $("undoTrash").querySelector("span").textContent =
        "Moved “" + item.title + "” to Trash";
      $("undoTrash").hidden = false;
      undoTimer = setTimeout(clearTrashUndo, 15000);
      await home();
    });
  }
  if (!query) {
    const add = button(panel, "", () => create());
    add.className = "importTile";
    el(add, "span", "+");
    el(add, "strong", "Import PDF or EPUB");
    el(add, "span", "or drop a file here");
  }
}
window.addEventListener("scroll", () => {
  for (const menu of document.querySelectorAll(".projectMenu:popover-open"))
    if (Number(menu.dataset.scroll) !== scrollY) menu.hidePopover();
});
window.addEventListener("resize", closeMenus);
$("search").oninput = renderShelf;
$("sort").value = localStorage.getItem("folio.shelfSort") || "recent";
$("sort").onchange = () => {
  localStorage.setItem("folio.shelfSort", $("sort").value);
  renderShelf();
};
for (const mode of ["grid", "list"])
  click(mode, () => {
    localStorage.setItem("folio.shelfView", mode);
    renderShelf();
  });
let trashItems = [],
  undoId,
  undoTimer;
function clearTrashUndo() {
  clearTimeout(undoTimer);
  undoId = null;
  $("undoTrash").hidden = true;
}
async function restoreProject(key) {
  if (key === undoId) clearTrashUndo();
  await call("restore", key);
  $("search").value = "";
  await home();
  status("Project restored");
}
click("undoMove", () => undoId && restoreProject(undoId));
document.addEventListener("keydown", (e) => {
  if (
    !id &&
    undoId &&
    (e.metaKey || e.ctrlKey) &&
    !e.shiftKey &&
    e.key.toLowerCase() === "z" &&
    !e.target.closest("input,textarea,select,[contenteditable]") &&
    !document.querySelector("dialog[open]")
  ) {
    e.preventDefault();
    restoreProject(undoId);
  }
});
click("openTrash", () => {
  renderTrash();
  $("trash").showModal();
});
function renderTrash() {
  const panel = $("trashItems");
  panel.querySelectorAll(".binding").forEach((node) => covers.unobserve(node));
  panel.replaceChildren();
  if (!trashItems.length) el(panel, "p", "Trash is empty.");
  for (const item of trashItems) {
    const row = el(panel, "div", null, { className: "trashRow" });
    const stage = el(row, "div", null, { className: "trashCover" });
    cover(stage, item);
    const text = el(row, "div");
    el(text, "strong", item.title, { title: item.title });
    el(
      text,
      "small",
      "Deletes " +
        new Date(item.expires).toLocaleDateString(undefined, {
          dateStyle: "medium",
        }),
    );
    button(row, "Restore", () => restoreProject(item.id));
    button(row, "Delete forever", async () => {
      const confirmed = await confirmRemoval(
        "Delete forever",
        "Permanently delete “" + item.title + "”?",
        "This removes all saved edits and Folio’s local copy. You can’t undo this. The original file and exported EPUBs are unaffected.",
      );
      if (!confirmed) return;
      await call("purge", item.id, { confirmed, moved: item.moved });
      if (undoId === item.id) clearTrashUndo();
      for (const key of ["page.", "opened."])
        localStorage.removeItem("folio." + key + item.id);
      await home();
    });
  }
}
async function home() {
  if (!(await flush())) return;
  const serial = ++session;
  richEditor.reset();
  id = null;
  p = a = null;
  $("library").hidden = false;
  $("editor").hidden = true;
  $("libraryHeader").hidden = false;
  $("keys").before($("status"));
  status("");
  const { items, langs, running, trash } = await call("list");
  if (serial !== session || id) return;
  applyLanguages(langs);
  books = items.sort(
    (a, b) =>
      Number(localStorage.getItem("folio.opened." + b.id)) -
      Number(localStorage.getItem("folio.opened." + a.id)),
  );
  runningId = running;
  trashItems = trash;
  $("trashCount").textContent = trash.length || "";
  covers.disconnect();
  thumbnailCache.clear();
  feature();
  renderShelf();
  if ($("trash").open) renderTrash();
}
let importing = false;
async function create(file) {
  if (importing) return;
  importing = true;
  status("Importing…");
  try {
    const key = await call("new", null, {
      file,
      lang: $("lang").value,
      force: $("force").checked,
    });
    if (key) await openProject(key);
    else status("");
  } catch (error) {
    status("");
    $("importError").querySelector("p").textContent = error.message
      .split("Error: ")
      .pop();
    $("importError").showModal();
  } finally {
    importing = false;
  }
}

click("back", home);
click("pick", () =>
  currentFeature ? openProject(currentFeature.id) : create(),
);
click("new", () => create());
window.ondragover = (e) => {
  e.preventDefault();
  if (!id && e.dataTransfer.types.includes("Files"))
    $("dropHint").hidden = false;
};
window.ondragleave = (e) => {
  if (!e.relatedTarget) $("dropHint").hidden = true;
};
window.ondrop = (e) => {
  e.preventDefault();
  $("dropHint").hidden = true;
  if (!id && !document.querySelector("dialog[open]") && e.dataTransfer.files[0])
    create(e.dataTransfer.files[0]);
};
async function openProject(key) {
  if (!(await flush())) return;
  clearTrashUndo();
  localStorage.setItem("folio.opened." + key, Date.now());
  id = key;
  a = null;
  n = 1;
  preview = false;
  $("blocks").replaceChildren();
  $("original").hidden = true;
  $("original").removeAttribute("src");
  $("libraryHeader").hidden = true;
  $("count").before($("status"));
  status("");
  pageNavigation.reset();
  $("editor").hidden = false;
  $("deletePage").disabled = true;
  $("warnings").textContent = "";
  $("library").hidden = true;
  await refresh();
}
let epubImages = {};
async function refresh() {
  const key = id,
    q = await call("get", key);
  if (key !== id) return;
  if (pending?.id === key) {
    Object.assign(q, pending.settings);
    if (pending.page) q.deleted = p.deleted;
  }
  p = q;
  const epub = p.format === "epub";
  $("editor").classList.toggle("epub", epub);
  $("mode").hidden =
    $("focusMode").hidden =
    $("current").hidden =
    $("keep").parentElement.hidden =
      epub;
  $("unit").textContent = epub ? "Section" : "Page";
  $("number").ariaLabel = epub ? "Section number" : "Page number";
  $("number").title = epub ? "Go to section (⌘G)" : "Go to page (⌘G)";
  $("add").textContent = epub ? "+ Add current section" : "+ Add current page";
  document.querySelector(".tocLabels span:last-child").textContent =
    $("unit").textContent;
  $("title").textContent = p.title;
  $("count").textContent = p.count + " / " + (p.total || "…");
  $("progress").hidden = p.count === p.total;
  $("progress").max = p.total || 1;
  $("progress").value = p.count;
  $("count").hidden = !!p.total && p.total === p.count;
  $("pageTotal").textContent = "of " + (p.total || "…");
  $("number").disabled = !p.count;
  if (document.activeElement !== $("number")) $("number").value = n;
  $("pause").textContent = p.running ? "Pause" : "Resume";
  $("pause").hidden = !p.running && p.total === p.count;
  $("export").disabled = !p.total || p.count !== p.total;
  $("settings").disabled = !p.count;
  pageNavigation.refresh();
  if (!a && p.count) await go(lastPage(p));
}
let lastRefresh = 0;
api.watch(async ({ id: key, msg }) => {
  if (msg && !pending) status(msg);
  if (id && key === id) {
    await refresh();
    if (/password/i.test(msg) && !$("password").open) $("password").showModal();
  } else if (
    !id &&
    (msg ||
      !books.find((b) => b.id === key)?.count ||
      Date.now() - lastRefresh > 1800)
  ) {
    lastRefresh = Date.now();
    home();
  }
});
click("unlock", async () => {
  $("password").close();
  await call("resume", id, { password: $("secret").value });
  $("secret").value = "";
  refresh();
});
click("pause", async () => {
  await call(p.running ? "pause" : "resume", id);
  refresh();
});
async function go(i, index) {
  if (!p?.count) return;
  const next = Math.max(
    1,
    Math.min(p.count, Number.isInteger(+i) && i !== "" ? +i : n),
  );
  $("number").value = next;
  if (a?.n === next && n === next) return pageNavigation.reveal(index);
  if (!(await flush())) {
    $("number").value = n;
    return;
  }
  n = next;
  pageNavigation.highlight();

  const key = id,
    k = n;
  const result = await call("page", id, { n });
  if (key !== id || n !== k || !result) return;

  const image = new Image();
  if (result.image) {
    image.src = result.image;
    await image.decode();
  }
  if (key !== id || n !== k) return;
  // The user may have kept typing while the destination was loading.
  if (!(await flush())) {
    n = a.n;
    $("number").value = n;
    pageNavigation.highlight();
    return;
  }
  localStorage.setItem("folio.page." + id, n);
  a = result.data;
  $("blocks").scrollTop = 0;
  $("source").scrollTop = 0;
  historyStack = [];
  future = [];
  $("number").value = n;
  epubImages = result.images || {};
  if (result.image) $("original").src = image.src;

  $("original").hidden = !result.image;
  await draw();
  if (key === id && n === k) pageNavigation.reveal(index);
}
click("prev", () => go(n - 1));
click("next", () => go(n + 1));
pageNavigation.bind();
// Only one document is editable. Flush before replacing its page or project.
// Retain the live page reference and merge individual metadata changes.
let pending, idleTimer, checkpoint;
let editRevision = 0;
function scheduleSave(patch) {
  editRevision++;
  if (!pending) {
    pending = { id, settings: {} };
    checkpoint = setTimeout(flush, 30000);
  }
  if (patch) Object.assign(pending.settings, patch);
  else pending.page = a;
  clearTimeout(idleTimer);
  idleTimer = setTimeout(flush, 2000);
  status("Unsaved changes");
}
// Keep the live changes until IndexedDB confirms the complete transaction.
let saving;
async function flush() {
  if (!pending) return true;
  if (saving) return saving;
  saving = drainChanges();
  try {
    return await saving;
  } finally {
    saving = null;
  }
}
async function drainChanges() {
  try {
    while (pending) {
      status("Saving…");
      const snapshot = structuredClone(pending);
      const revision = editRevision;
      await api.commit(snapshot);
      if (revision !== editRevision) continue;
      clearTimeout(idleTimer);
      clearTimeout(checkpoint);
      pending = null;
    }
    $("saveFailure").hidden = true;
    status("Saved");
    return true;
  } catch (error) {
    status("Save failed · " + error.message);
    $("saveFailure").hidden = false;
    return false;
  }
}
click("saveFailure", flush);
function saveBeforeLeaving() {
  if (document.activeElement?.matches("input[type=number]"))
    document.activeElement.blur();
  void flush();
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) saveBeforeLeaving();
});
window.addEventListener("pagehide", saveBeforeLeaving);
window.addEventListener("beforeunload", (event) => {
  saveBeforeLeaving();
  if (pending) {
    event.preventDefault();
    event.returnValue = false;
  }
});
function save() {
  p.deleted = (p.deleted || []).filter((x) => x !== a.n);
  if (a.deleted) p.deleted.push(a.n);
  pageNavigation.edit();
  scheduleSave();
}
function change(f, redraw = true) {
  historyStack.push(structuredClone(a));
  if (historyStack.length > 100) historyStack.shift();
  future = [];
  $("undo").disabled = false;
  $("redo").disabled = true;
  f();
  save();
  if (redraw) draw();
}
click("undo", () => {
  if (historyStack.length) {
    future.push(a);
    a = historyStack.pop();
    save();
    draw();
  }
});
click("redo", () => {
  if (future.length) {
    historyStack.push(a);
    a = future.pop();
    save();
    draw();
  }
});
click("preview", () => {
  preview = !preview;
  draw();
});
$("mode").onchange = (e) => {
  if (a)
    change(() => {
      a.mode = e.target.value;
      a.fixed = a.mode === "auto" ? a.auto : a.mode === "fixed";
    });
};
function crop(parent, b) {
  if (p.format === "epub")
    return el(parent, "img", null, {
      src: epubImages[b.asset],
      alt: b.alt || "",
    });
  const [x, y, w, h] = b.box,
    c = el(parent, "canvas");
  c.width = Math.max(1, Math.round(w * a.width));
  c.height = Math.max(1, Math.round(h * a.height));
  c.getContext("2d").drawImage(
    $("original"),
    x * a.width,
    y * a.height,
    c.width,
    c.height,
    0,
    0,
    c.width,
    c.height,
  );
}
function move(arr, i, d) {
  const j = i + d;
  if (j >= 0 && j < arr.length) [arr[i], arr[j]] = [arr[j], arr[i]];
}
const types = [
  "text",
  "heading",
  "quote",
  "list",
  "table",
  "caption",
  "verse",
  "code",
  "note",
  "separator",
  "image",
];
function setType(b, type) {
  const text =
    b.type === "list"
      ? b.items.join("\n")
      : b.type === "table"
        ? b.rows.map((r) => r.join("\t")).join("\n")
        : b.text || "";
  if (text !== b.text) b.marks = [];
  b.text = text;
  b.type = type;
  if (type === "list") {
    b.items = text
      .split("\n")
      .map((line) => line.replace(/^\s*(?:[•●▪◦]|\d+[.)])\s+/, ""));
    b.ordered = /^\s*\d+[.)]/.test(text);
    b.itemMarks = [];
    b.levels = [];
  }
  if (type === "table") {
    b.rows = text
      ? text.split("\n").map((r) => r.split(/\t| {2,}/))
      : [
          ["", ""],
          ["", ""],
        ];
    b.header = true;
    b.cellMarks = [];
  }
}
function prop(c, b, key, label) {
  const input = el(c, "input", null, {
    value: b[key] || "",
    placeholder: label,
    ariaLabel: label,
  });
  input.oninput = () => change(() => (b[key] = input.value), false);
}
function toggle(c, b, key, label) {
  const l = el(c, "label");
  const cb = el(l, "input", null, { type: "checkbox", checked: !!b[key] });
  l.append(" " + label);
  cb.onchange = () => change(() => (b[key] = cb.checked));
}
function tableEditor(c, b) {
  toggle(c, b, "header", "First row is a header");
  prop(c, b, "caption", "Table caption");
  const panel = el(c, "div", null, { className: "scroll" });
  const table = el(panel, "table"),
    size = Math.max(1, ...b.rows.map((r) => r.length));
  const actions = el(c, "div", null, { className: "cellbar" });
  let rowIndex = 0,
    colIndex = 0;
  const position = el(actions, "span", "Select a cell");
  const addRow = button(actions, "+ Row", () =>
    change(() => {
      const at = rowIndex + 1;
      b.rows.splice(at, 0, Array(size).fill(""));
      if (b.cellMarks) {
        while (b.cellMarks.length < at) b.cellMarks.push([]);
        b.cellMarks.splice(at, 0, []);
      }
    }),
  );
  const addCol = button(actions, "+ Column", () =>
    change(() => {
      b.rows.forEach((r) => {
        while (r.length < size) r.push("");
        r.splice(colIndex + 1, 0, "");
      });
      b.cellMarks?.forEach((r) => r?.splice(colIndex + 1, 0, []));
    }),
  );
  const delRow = button(actions, "Remove row", () =>
    change(() => {
      b.rows.splice(rowIndex, 1);
      b.cellMarks?.splice(rowIndex, 1);
    }),
  );
  const delCol = button(actions, "Remove column", () =>
    change(() => {
      b.rows.forEach((r) => r.splice(colIndex, 1));
      b.cellMarks?.forEach((r) => r?.splice(colIndex, 1));
    }),
  );
  const controls = [addRow, addCol, delRow, delCol];
  controls.forEach((btn) => (btn.disabled = true));
  table.addEventListener(
    "focus",
    (e) => {
      const cell = e.target.closest("td,th");
      if (!cell) return;
      colIndex = cell.cellIndex;
      rowIndex = Array.from(table.children).indexOf(cell.parentNode);
      position.textContent =
        "Row " + (rowIndex + 1) + " · Col " + (colIndex + 1);
      addRow.disabled = addCol.disabled = false;
      delRow.disabled = b.rows.length === 1;
      delCol.disabled = size === 1;
    },
    true,
  );
  c.insertBefore(actions, panel);
  b.rows.forEach((r, i) => {
    const row = el(table, "tr");
    for (let j = 0; j < size; j++) {
      richEditor.mount(
        el(row, i === 0 && b.header ? "th" : "td"),
        r[j],
        b.cellMarks?.[i]?.[j],
        "Row " + (i + 1) + " column " + (j + 1),
        (text, marks) =>
          change(() => {
            r[j] = text;
            b.cellMarks ??= [];
            b.cellMarks[i] ??= [];
            b.cellMarks[i][j] = marks;
          }, false),
      );
    }
  });
}
function listEditor(c, b) {
  toggle(c, b, "ordered", "Numbered list");
  if (b.ordered) {
    const start = el(c, "input", null, {
      type: "number",
      min: 1,
      value: b.start || 1,
      ariaLabel: "First number",
    });
    start.onchange = () =>
      change(() => (b.start = Math.max(1, Math.floor(+start.value) || 1)));
  }
  const list = el(c, b.ordered ? "ol" : "ul");
  if (b.ordered) list.start = b.start || 1;
  b.items.forEach((item, i) => {
    const row = el(list, "li");
    row.style.marginLeft = (b.levels?.[i] || 0) * 16 + "px";
    richEditor.mount(
      row,
      item,
      b.itemMarks?.[i],
      "Item " + (i + 1),
      (text, marks) =>
        change(() => {
          b.items[i] = text;
          b.itemMarks ??= [];
          b.itemMarks[i] = marks;
        }, false),
    );
    for (const d of [-1, 1])
      button(row, d === 1 ? "Indent" : "Outdent", () =>
        change(() => {
          b.levels ??= [];
          b.levels[i] = Math.max(
            0,
            Math.min((b.levels[i - 1] || 0) + 1, (b.levels[i] || 0) + d),
          );
        }),
      ).disabled = !i;
    button(row, "Remove item", () =>
      change(() => {
        b.items.splice(i, 1);
        b.levels?.splice(i, 1);
        b.itemMarks?.splice(i, 1);
      }),
    ).disabled = b.items.length === 1;
  });
  button(c, "Add item", () => change(() => b.items.push("")));
}
function insertion(panel, index) {
  const gap = el(panel, "div", null, { className: "gap" });
  const btn = button(gap, "+ Insert text", () => {
    const top = a.blocks[index]?.box[1] ?? 1;
    change(() =>
      a.blocks.splice(index, 0, {
        type: "text",
        text: "",
        box: [0, top, 1, 0],
      }),
    );
    const target = panel
      .querySelectorAll(".block")
      [index]?.querySelector(".ProseMirror");
    target?.focus();
    target?.scrollIntoView({ block: "nearest" });
  });
  btn.ariaLabel = index
    ? "Insert text after block " + index
    : "Insert text at beginning";
}
click("focusMode", () => {
  const hidden = $("editor").classList.toggle("solo");
  $("focusMode").textContent = hidden ? "Show PDF" : "Hide PDF";
});
function confirmRemoval(action, title, info) {
  const dialog = $("removeDialog");
  $("removeTitle").textContent = title;
  $("removeInfo").textContent = info;
  $("confirmRemove").textContent = action;
  dialog.returnValue = "cancel";
  return new Promise((resolve) => {
    dialog.addEventListener(
      "close",
      () => resolve(dialog.returnValue === "delete"),
      { once: true },
    );
    dialog.showModal();
  });
}
click("deletePage", async () => {
  if (!a) return;
  if (a.deleted) {
    change(() => (a.deleted = false));
    return;
  }
  const page = a;
  const cover = p.format !== "epub" && (p.cover || 1) === a.n;
  const unit = $("unit").textContent.toLowerCase();
  const confirmed = await confirmRemoval(
    "Delete " + unit,
    "Delete " + unit + " " + a.n + " from this book?",
    "The export will omit this content and its navigation links. You can restore it from Deleted. Your original file stays unchanged." +
      (cover ? " The first remaining page will supply the cover." : ""),
  );
  if (confirmed && page === a) change(() => (a.deleted = true));
});
document.addEventListener("keydown", (e) => {
  if (
    (e.metaKey || e.ctrlKey) &&
    e.key.toLowerCase() === "z" &&
    a &&
    !document.querySelector("dialog[open]") &&
    !e.target.matches("input,textarea")
  ) {
    e.preventDefault();
    $(e.shiftKey ? "redo" : "undo").click();
  }
});
let renderId = 0;
async function draw() {
  const serial = ++renderId;
  if (!a) return;
  const panel = $("blocks");
  richEditor.reset();
  panel.replaceChildren();

  $("deletePage").textContent =
    (a.deleted ? "Restore " : "Delete ") + $("unit").textContent.toLowerCase();
  $("deletePage").disabled =
    !a.deleted && p.total - (p.deleted?.length || 0) <= 1;
  $("undo").disabled = !historyStack.length;
  $("redo").disabled = !future.length;
  $("editor").classList.toggle("viewing", preview || a.fixed || !!a.deleted);
  $("mode").disabled = !!a.deleted;
  $("preview").disabled = !!a.deleted;
  if (a.deleted) {
    $("warnings").textContent = "";
    el(panel, "h2", $("unit").textContent + " " + a.n + " deleted");
    el(
      panel,
      "p",
      "Excluded from the EPUB. Original numbers are kept for reference.",
    );
    button(panel, "Restore this " + $("unit").textContent.toLowerCase(), () =>
      change(() => (a.deleted = false)),
    );
    return;
  }
  $("mode").value = a.mode || "auto";
  $("warnings").textContent = a.warnings.join(" · ");
  $("preview").textContent = preview ? "Edit" : "Preview";
  if (p.flags.includes(a.n))
    button($("warnings"), "Mark reviewed", async () => {
      if (!(await flush())) return;
      await call("resolve", id, { n: a.n });
      await refresh();
      draw();
    });
  if (a.fixed) {
    el(
      panel,
      "p",
      "Fixed layout · The full page stays together. Choose Reflow to edit its contents.",
    );
    el(panel, "img", null, { src: $("original").src });
    return;
  }
  const markup = preview ? await call("preview", id, a.blocks) : null;
  if (serial !== renderId || !a) return;
  panel.classList.toggle("reading", preview);
  a.blocks.forEach((b, i) => {
    if (preview) {
      if (b.type === "image") {
        crop(panel, b);
        if (b.caption) el(panel, "div", b.caption, { className: "caption" });
      } else {
        // Only insert markup generated by the escaped EPUB serializer.
        const region = el(panel, "div");
        region.dataset.index = i;
        region.innerHTML = markup[i];
      }
      return;
    }
    insertion(panel, i);
    const c = el(panel, "div", null, { className: "block " + b.type }),
      bar = el(c, "div", null, { className: "bar" }),
      s = el(bar, "select", null, { ariaLabel: "Region type" });
    c.dataset.index = i;
    for (const type of types)
      if (p.format !== "epub" || type !== "image" || b.asset)
        el(s, "option", type, { value: type });
    s.value = b.type;
    s.onchange = () => change(() => setType(b, s.value));
    for (const [label, d] of [
      ["↑", -1],
      ["↓", 1],
    ])
      button(bar, label, () => change(() => move(a.blocks, i, d)));
    button(bar, "Remove", () => change(() => a.blocks.splice(i, 1)));
    if (b.type === "image") {
      crop(c, b);
      prop(c, b, "caption", "Image caption");
      if (p.format === "epub") {
        prop(c, b, "alt", "Image description");
        return;
      }
      const row = el(c, "div", null, { className: "bar" });
      const langs = el(row, "select", null, { ariaLabel: "OCR language" });
      for (const option of $("lang").options)
        if (!option.value.includes("+")) langs.add(option.cloneNode(true));
      button(row, "Read region", async () => {
        const original = a;
        status("Recognizing region…");
        const text = await call("retry", id, {
          n: a.n,
          box: b.box,
          lang: langs.value,
        });
        if (a !== original) return;
        status(text ? "Review recognized text" : "No text detected");
        if (text) {
          const t = el(c, "textarea", null, {
            value: text,
            ariaLabel: "Recognition result",
          });
          button(c, "Use this text", () =>
            change(() => {
              b.type = "text";
              b.text = t.value;
            }),
          );
        }
      });

      for (const [j, label] of ["X", "Y", "W", "H"].entries()) {
        const l = el(c, "label", label + " % ");
        const field = el(l, "input", null, {
          type: "number",
          min: 0,
          max: 100,
          step: 0.1,
          value: (b.box[j] * 100).toFixed(1),
        });
        field.onchange = () =>
          change(() => {
            b.box[j] = Math.min(0.99, Math.max(0, +field.value / 100));
            for (let k = 0; k < 2; k++)
              b.box[k + 2] = Math.min(
                1 - b.box[k],
                Math.max(0.001, b.box[k + 2]),
              );
          });
      }
      const alt = el(c, "input", null, {
        placeholder: "Image description",
        value: b.alt || "",
      });
      alt.oninput = () => change(() => (b.alt = alt.value), false);
    } else {
      if (b.type === "table") return tableEditor(c, b);
      if (b.type === "list") return listEditor(c, b);
      if (b.type === "separator") return el(c, "hr");
      if (b.type === "heading") {
        const level = el(bar, "select", null, { ariaLabel: "Heading level" });
        for (let x = 1; x <= 6; x++) el(level, "option", "H" + x, { value: x });
        s.after(level);
        level.value = b.level || 2;
        level.onchange = () => change(() => (b.level = +level.value));
      }
      if (b.type === "quote") prop(c, b, "cite", "Attribution");
      richEditor.mount(c, b.text, b.marks, "Extracted text", (text, marks) =>
        change(() => {
          b.text = text;
          b.marks = marks;
        }, false),
      );
    }
  });
  if (!preview) insertion(panel, a.blocks.length);
  if (!preview)
    for (const type of ["text", "quote", "list", "table", "image"])
      if (p.format !== "epub" || type !== "image")
        button(panel, "Add " + type, () =>
          change(() => {
            const b = { text: "", box: [0, 0, 1, 1] };
            setType(b, type);
            a.blocks.push(b);
          }),
        );
}
async function settings() {
  if (!(await flush())) return;
  p = await call("get", id);
  $("bookTitle").value = p.title;
  $("author").value = p.author;
  $("language").value = p.language;
  $("keep").checked = !!p.keep;
  $("current").disabled = !!a?.deleted;
  $("reset").disabled = p.format !== "epub" && !!p.deleted?.includes(1);
  $("thumb").src = await call("thumb", id);
  toc();
  if (!$("metadata").open) {
    $("metadata").showModal();
    $("metadata").querySelector(".detailsBody").scrollTop = 0;
  }
}
click("settings", settings);
click("close", async () => {
  if (await flush()) $("metadata").close();
});
$("metadata").oncancel = (e) => {
  e.preventDefault();
  $("close").click();
};
$("metadata").onclose = () => {
  if (id) refresh();
};
for (const [field, key] of Object.entries({
  bookTitle: "title",
  author: "author",
  language: "language",
  keep: "keep",
}))
  $(field).oninput = (e) =>
    scheduleSave({
      [key]: key === "keep" ? e.target.checked : e.target.value,
    });
click("replace", async () => {
  if (!(await flush())) return;
  await call("cover", id);
  settings();
});
for (const key of ["reset", "current"])
  click(key, async () => {
    if (!(await flush())) return;
    await call("settings", id, { cover: key === "reset" ? 1 : n });
    settings();
  });
function updateToc(f) {
  f();
  scheduleSave({ toc: p.toc });
  toc();
}
function toc() {
  $("toc").replaceChildren();
  p.toc.forEach((t, i) => {
    const row = el($("toc"), "div", null, { className: "bar" });
    const entry = el(row, "div", null, { className: "entry" });
    const omitted = el(entry, "small", "Omitted", {
      hidden: !p.deleted?.includes(t.n),
    });
    entry.style.paddingLeft = Math.min(t.depth, 5) * 18 + "px";
    const name = el(entry, "input", null, {
      value: t.title,
      ariaLabel: "Entry title",
    });
    name.title = name.value;
    name.oninput = () => {
      name.title = t.title = name.value;
      scheduleSave({ toc: p.toc });
    };
    const dest = el(row, "input", null, {
      type: "number",
      min: 1,
      max: p.total,
      value: t.n,
      ariaLabel: "Destination page",
    });
    dest.onchange = () => {
      t.n = Math.min(p.total, Math.max(1, Math.round(dest.value) || 1));
      dest.value = t.n;
      omitted.hidden = !p.deleted?.includes(t.n);
      scheduleSave({ toc: p.toc });
    };
    const menu = actionsMenu(row, "Actions for entry " + (i + 1), "tocMore");
    function action(label, fn, disabled = false, focus = i) {
      button(menu, label, () => {
        menu.hidePopover();
        updateToc(fn);
        const rows = $("toc").children;
        (
          rows[Math.min(focus, rows.length - 1)]?.querySelector(".tocMore") ||
          $("add")
        ).focus();
      }).disabled = disabled;
    }
    action("Move up", () => move(p.toc, i, -1), i === 0, i - 1);
    action("Move down", () => move(p.toc, i, 1), i === p.toc.length - 1, i + 1);
    action("Outdent", () => t.depth--, !t.depth);
    action(
      "Indent",
      () => (t.depth = (t.depth || 0) + 1),
      i === 0 || t.depth >= 5,
    );
    action("Remove entry", () => p.toc.splice(i, 1));
  });
  if (!p.toc.length)
    el($("toc"), "p", "Add the current page to create your first entry.");
}
click("add", () => {
  updateToc(() =>
    p.toc.push({ title: $("unit").textContent + " " + n, n, depth: 0 }),
  );
  const input = $("toc").lastElementChild.querySelector("input");
  input.focus();
  input.select();
});
$("metadata").querySelector(".detailsBody").onscroll = closeMenus;
click("export", async () => {
  if (!(await flush())) return;
  status("Preparing EPUB…");
  $("export").disabled = true;
  try {
    const file = await call("export", id);
    status(
      file ? "Download started · " + file.split("/").pop() : "Export canceled",
    );
  } finally {
    $("export").disabled = false;
  }
});
launchFolio(home);
click("getMac", () => $("macDownload").showModal());
