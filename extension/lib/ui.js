// Small helpers for the extension's pages. Text is always added as text, never as HTML.
import { LANGS } from "./common.js";
import { STRINGS } from "./strings.js";

export function pickLang(setting, browserLang = globalThis.navigator?.language) {
  if (LANGS.includes(setting)) return setting;
  const l = (browserLang || "en").toLowerCase().slice(0, 2);
  return LANGS.includes(l) ? l : "en";
}
export function text(lang, key, ...args) {
  return args.reduce((s, a, i) => s.replaceAll(`$${i + 1}`, () => a), STRINGS[lang]?.[key] ?? STRINGS.en[key] ?? key);
}
function fill(node, attrs, children) {
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === "function") node.addEventListener(k.replace(/^on/, ""), v);
    else if (typeof v === "boolean") { if (v) node.setAttribute(k, ""); }
    else node.setAttribute(k, v);
  }
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}
export const el = (tag, attrs = {}, ...children) => fill(document.createElement(tag), attrs, children);
export const svg = (tag, attrs = {}, ...children) => fill(document.createElementNS("http://www.w3.org/2000/svg", tag), attrs, children);
export const percent = (x) => `${Math.round(x * 100)}%`;

// Redraws the page without losing the keyboard position: controls with a data-key get focus back.
export function render(root, ...nodes) {
  const key = document.activeElement?.dataset?.key;
  root.replaceChildren(...nodes.flat().filter((n) => n != null && n !== false));
  if (key) root.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus();
}
export const download = (name, data, type = "application/json") => save(name, new Blob([typeof data === "string" ? data : JSON.stringify(data, null, 2)], { type }));
export function save(name, blob) {
  const a = el("a", { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
