// The outline follows editable blocks independently of the EPUB contents.
const pageNavigation = (() => {
  let rows = [],
    loaded = 0,
    view = "outline",
    generation = 0,
    selected;
  const narrow = matchMedia("(max-width: 1040px)");
  const tabs = ["outline", "flags", "deleted"];
  function show(open) {
    $("sidebar").hidden = !open;
    $("toggleSidebar").ariaExpanded = String(open);
  }
  function reset() {
    generation++;
    loaded = 0;
    rows = [];
    selected = null;
    view = "outline";
    $("navList").replaceChildren();
    $("navList").scrollTop = 0;
    show(!narrow.matches && localStorage.getItem("folio.sidebar") !== "hidden");
  }
  async function refresh() {
    if (loaded >= p.count) {
      render();
      return;
    }
    const token = ++generation,
      end = p.count;
    const extra = await call("outline", id, { after: loaded });
    if (token !== generation || !id) return;
    rows = rows
      .filter((r) => r.n <= loaded)
      .concat(extra.filter((r) => r.n <= end));
    const changed =
      !loaded ||
      extra.length ||
      !p.running ||
      Number($("flagCount").textContent) !== p.flags.length;
    loaded = end;
    if (a && a.n <= loaded) syncPage();
    if (changed) render();
  }
  function syncPage() {
    const items = [];
    if (!a.deleted && !a.fixed)
      a.blocks.forEach((b, index) => {
        if (b.type === "heading" && b.text?.trim())
          items.push({
            n: a.n,
            index,
            text: b.text.trim(),
            level: b.level || 2,
          });
      });
    if (
      JSON.stringify(rows.filter((r) => r.n === a.n)) === JSON.stringify(items)
    )
      return false;
    rows = rows
      .filter((r) => r.n !== a.n)
      .concat(items)
      .sort((a, b) => a.n - b.n);
    return true;
  }
  function edit() {
    if (
      syncPage() ||
      view !== "outline" ||
      $("deletedCount").textContent !== String(p.deleted.length)
    )
      render();
  }
  function render() {
    const deleted = [...(p.deleted || [])].sort((a, b) => a - b);
    const flags = p.flags.filter((x) => !deleted.includes(x));
    $("flagCount").textContent = flags.length;
    $("deletedCount").textContent = deleted.length;
    for (const tab of tabs) $(tab + "Tab").ariaPressed = String(view === tab);
    const list = $("navList");
    list.ariaLabel = $(view + "Tab").textContent;
    const pages = view === "flags" ? flags : deleted;
    const items =
      view === "outline"
        ? rows
        : pages.map((n) => ({ n, text: $("unit").textContent + " " + n }));
    const fragment = document.createDocumentFragment();
    if (!items.length)
      el(
        fragment,
        "p",
        view === "outline"
          ? p.running
            ? "Finding headings…"
            : "No headings found."
          : view === "flags"
            ? "No flagged pages."
            : "No deleted pages.",
      );
    for (const item of items) {
      const link = button(fragment, null, () => {
        if (narrow.matches) show(false);
        go(item.n, item.index);
      });
      link.dataset.page = item.n;
      if (item.level) {
        link.dataset.index = item.index;
        link.style.setProperty("--depth", item.level - 1);
        link.dataset.level = item.level;
        link.title = item.text + " · " + $("unit").textContent + " " + item.n;
        link.ariaLabel =
          "Heading " + item.level + ", " + item.text + ", page " + item.n;
        el(link, "span", item.text);
        el(link, "small", item.n);
      } else el(link, "span", item.text);
    }
    const focused = list.contains(document.activeElement);
    const y = list.scrollTop;
    list.replaceChildren(fragment);
    list.scrollTop = y;
    highlight();
    if (focused)
      (
        list.querySelector("[aria-current]") ||
        list.querySelector("button") ||
        $(view + "Tab")
      ).focus();
  }
  function highlight() {
    $("prev").disabled = n <= 1;
    $("next").disabled = n >= p.count;
    const list = $("navList");
    list.querySelector("[aria-current]")?.removeAttribute("aria-current");
    const exact = list.querySelector(
      'button[data-page="' + n + '"][data-index="' + selected + '"]',
    );
    const current =
      exact ||
      list.querySelector('button[data-page="' + n + '"]') ||
      (view === "outline" &&
        Array.from(list.children).findLast((b) => +b.dataset.page < n));
    if (current) {
      current.ariaCurrent = "location";
      if (!$("sidebar").hidden && !p.running)
        current.scrollIntoView({ block: "nearest" });
    }
  }
  function reveal(index) {
    selected = index;
    highlight();
    if (index === undefined) return;
    $("blocks")
      .querySelector('[data-index="' + index + '"]')
      ?.scrollIntoView({ block: "start" });
    const box = a.blocks[index]?.box;
    if (box) $("source").scrollTop = box[1] * $("original").clientHeight;
  }
  function bind() {
    click("toggleSidebar", () => {
      show($("sidebar").hidden);
      if (!narrow.matches)
        localStorage.setItem(
          "folio.sidebar",
          $("sidebar").hidden ? "hidden" : "shown",
        );
      highlight();
    });
    narrow.onchange = () =>
      show(
        !narrow.matches && localStorage.getItem("folio.sidebar") !== "hidden",
      );
    for (const tab of tabs)
      click(tab + "Tab", () => {
        view = tab;
        $("navList").scrollTop = 0;
        render();
      });
    const field = $("number");
    field.onfocus = () => field.select();
    field.onclick = () => field.select();
    field.onchange = () =>
      go(/^\d+$/.test(field.value.trim()) ? field.value.trim() : n);
    field.onkeydown = (e) => {
      if (e.key === "Escape") field.value = n;
      if (["Enter", "Escape"].includes(e.key)) {
        e.preventDefault();
        field.blur();
      }
    };
    const commands = [
      ["General", ",", "Settings", "preferences"],
      ["General", "/", "Keyboard shortcuts", "keys"],
      ["Library", "o", "Import PDF or EPUB", "new"],
      ["Library", "f", "Search projects", "search"],
      ["Editor", "g", "Go to page", "number"],
      ["Editor", "1", "Outline", "outlineTab"],
      ["Editor", "2", "Flagged pages", "flagsTab"],
      ["Editor", "3", "Deleted pages", "deletedTab"],
      ["Editor", "\\", "Toggle sidebar", "toggleSidebar"],
      ["Editor", "p", "Toggle preview", "preview"],
      ["Editor", "d", "Book details", "settings"],
      ["Editor", "e", "Export EPUB", "export"],
      ["Editor", "[", "Back to library", "back"],
    ];
    $("sidebar").addEventListener("click", (e) => {
      if (e.target === $("sidebar") || e.target === $("navList"))
        $(view + "Tab").focus();
    });
    click("keys", () => $("shortcuts").showModal());
    const help = $("keyList");
    function hint(label, keys) {
      const row = el(help, "div", label);
      el(row, "kbd", keys);
    }
    for (const group of ["General", "Library", "Editor"]) {
      el(help, "h3", group);
      if (group === "Library") {
        hint("Move between books", "← ↑ ↓ →");
        hint("Undo move to Trash", "⌘Z");
      }
      if (group === "Editor") {
        hint("Previous / next page", "← →");
        hint("Previous / next sidebar entry", "↑ ↓");
      }
      for (const [scope, key, label, target] of commands) {
        if (scope !== group) continue;
        const chord = "⌘" + key.toUpperCase();
        hint(label, chord);
        $(target).title = label + " (" + chord + ")";
      }
    }
    document.addEventListener("keydown", (e) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.altKey ||
        e.shiftKey ||
        document.querySelector("dialog[open],:popover-open,:is(select:open)")
      )
        return;
      const key = e.key;
      if (e.metaKey || e.ctrlKey) {
        const command = commands.find(
          ([scope, k]) =>
            k === key.toLowerCase() &&
            (scope === "General" || scope === (id ? "Editor" : "Library")),
        );
        if (!command) return;
        const target = $(command[3]);
        if (target.disabled || (id && !p)) return;
        e.preventDefault();
        if (e.repeat) return;
        if (target.matches("input")) {
          target.focus();
          target.select();
        } else if (target.closest("#sidebar")) {
          show(true);
          target.click();
          (
            $("navList").querySelector("[aria-current],button:only-child") ||
            $("navList").querySelector("button") ||
            target
          ).focus();
        } else target.click();
        return;
      }
      if (!id && e.target === $("search") && key === "ArrowDown") {
        e.preventDefault();
        document.querySelector(".openBook")?.focus();
        return;
      }
      if (
        e.target.isContentEditable ||
        e.target.closest("input,textarea,select")
      )
        return;
      if (!id) {
        const book = e.target.closest(".openBook");
        if (!book || !key.startsWith("Arrow")) return;
        const books = Array.from(document.querySelectorAll(".openBook"));
        const cols = books.filter(
          (b) =>
            b.getBoundingClientRect().top ===
            books[0].getBoundingClientRect().top,
        ).length;
        const step = {
          ArrowLeft: -1,
          ArrowRight: 1,
          ArrowUp: -cols,
          ArrowDown: cols,
        }[key];
        e.preventDefault();
        books[books.indexOf(book) + step]?.focus();
        return;
      }
      if (!p?.count) return;
      if (key === "Escape" && narrow.matches && !$("sidebar").hidden) {
        show(false);
        $("toggleSidebar").focus();
        return;
      }
      if (
        ["ArrowUp", "ArrowDown"].includes(key) &&
        e.target.closest("#sidebar")
      ) {
        e.preventDefault();
        const links = Array.from($("navList").querySelectorAll("button"));
        const current = links.findIndex(
          (b) =>
            b === e.target || (!e.target.closest("#navList") && b.ariaCurrent),
        );
        const next =
          current < 0
            ? links[0]
            : links[current + (key === "ArrowDown" ? 1 : -1)];
        if (next) {
          next.focus();
          go(
            +next.dataset.page,
            next.dataset.index === undefined ? undefined : +next.dataset.index,
          );
        }
        return;
      }
      if (["ArrowLeft", "ArrowRight", "PageUp", "PageDown"].includes(key)) {
        e.preventDefault();
        go(n + (key === "PageUp" || key === "ArrowLeft" ? -1 : 1));
        if (e.target.closest("#navList"))
          $("navList").querySelector("[aria-current]")?.focus();
      }
    });
  }
  return { reset, refresh, edit, highlight, reveal, bind };
})();
