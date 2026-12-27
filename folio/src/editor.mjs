import { Schema } from "prosemirror-model";
import { EditorState } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { keymap } from "prosemirror-keymap";
import { toggleMark, baseKeymap } from "prosemirror-commands";

const tags = [
  "strong",
  "em",
  "u",
  "s",
  "sup",
  "sub",
  "mark",
  "code",
  "small",
  "cite",
  "kbd",
  "del",
  "ins",
];
const aliases = {
  b: "strong",
  bold: "strong",
  i: "em",
  italic: "em",
  underline: "u",
  strike: "s",
  strikethrough: "s",
};
const schema = new Schema({
  nodes: {
    doc: { content: "paragraph" },
    paragraph: { content: "text*", whitespace: "pre", toDOM: () => ["p", 0] },
    text: { inline: true },
  },
  marks: Object.fromEntries(
    tags.map((tag) => [
      tag,
      {
        toDOM: () => [tag, 0],
        parseDOM: [
          { tag },
          ...Object.keys(aliases)
            .filter((k) => aliases[k] === tag)
            .map((k) => ({ tag: k })),
        ],
        excludes: ["sub", "sup"].includes(tag) ? "sub sup" : tag,
      },
    ]),
  ),
});
const tools = document.getElementById("tools");
const views = new Set();
let active;
function highlight() {
  for (const btn of tools.querySelectorAll("[data-format]")) {
    btn.disabled = !active;
    const type = schema.marks[btn.dataset.format];
    if (!type) continue;
    const state = active?.state,
      sel = state?.selection;
    const pressed =
      state &&
      (sel.empty
        ? type.isInSet(state.storedMarks || sel.$from.marks())
        : state.doc.rangeHasMark(sel.from, sel.to, type));
    btn.setAttribute("aria-pressed", String(!!pressed));
  }
}
function clear(state, dispatch) {
  const { from, to } = state.selection;
  dispatch(state.tr.removeMark(from, to).setStoredMarks([]));
  return true;
}
const format = (key) =>
  key === "clear" ? clear : toggleMark(schema.marks[key]);
for (const [key, symbol, name] of [
  ["strong", "B", "Bold (⌘B)"],
  ["em", "I", "Italic (⌘I)"],
  ["u", "U", "Underline (⌘U)"],
  ["s", "S", "Strikethrough"],
  ["sup", "x²", "Superscript"],
  ["sub", "x₂", "Subscript"],
  ["code", "‹›", "Code"],
  ["mark", "Highlight", "Highlight"],
  ["clear", "Clear", "Clear formatting"],
]) {
  const btn = document.createElement("button");
  btn.dataset.format = key;
  btn.textContent = symbol;
  btn.title = name;
  btn.setAttribute("aria-label", name);
  btn.onmousedown = (e) => e.preventDefault();
  btn.onclick = () => {
    if (active) {
      active.focus();
      format(key)(active.state, active.dispatch);
    }
  };
  tools.append(btn);
}
function mount(host, text = "", marks = [], label, update) {
  let doc = schema.node("doc", null, [
    schema.node("paragraph", null, text ? [schema.text(text)] : []),
  ]);
  let state = EditorState.create({
    doc,
    plugins: [
      keymap({
        "Mod-b": format("strong"),
        "Mod-i": format("em"),
        "Mod-u": format("u"),
        Enter: (s, d) => {
          d(s.tr.insertText("\n"));
          return true;
        },
      }),
      keymap(baseKeymap),
    ],
  });
  const tr = state.tr;
  for (const m of marks || []) {
    const mark = schema.marks[aliases[m.type] || m.type];
    if (mark && m.start >= 0 && m.end <= text.length && m.start < m.end)
      tr.addMark(m.start + 1, m.end + 1, mark.create());
  }
  state = state.apply(tr);
  const view = new EditorView(host, {
    state,
    attributes: {
      role: "textbox",
      "aria-label": label,
      "aria-multiline": "true",
      "data-placeholder": "Type here…",
    },
    handleDOMEvents: {
      focus: () => {
        active = view;
        highlight();
        return false;
      },
      drop: (e) => false,
    },
    dispatchTransaction(transaction) {
      const next = this.state.apply(transaction);
      this.updateState(next);
      if (transaction.docChanged) {
        let body = "",
          ranges = [];
        next.doc.firstChild.forEach((child) => {
          const start = body.length;
          body += child.text;
          for (const m of child.marks)
            ranges.push({ type: m.type.name, start, end: body.length });
        });
        update(body, ranges);
      }
      if (active === this) highlight();
    },
  });
  views.add(view);
  return view;
}
function reset() {
  active = null;
  for (const v of views) v.destroy();
  views.clear();
  highlight();
}
document.addEventListener("focusin", (e) => {
  if (!tools.contains(e.target) && !e.target.closest(".ProseMirror")) {
    active = null;
    highlight();
  }
});
highlight();
window.richEditor = { mount, reset };
