// On-device classifier: hashed character/word n-grams and a linear model (model.json). The feature code must match
// the training code exactly, so changes here need a retrained model. Message text never leaves this module.
import { CATEGORIES } from "./common.js";

const WORD = /[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu;
const CJK = /[\u3400-\u9fff\uf900-\ufaff]/; // written as codes: some of these characters change when copied
const encoder = new TextEncoder();

const normalise = (text) => text.normalize("NFKC").toLowerCase().replace(/’/g, "'").replace(/\s+/g, " ").trim();
function fnv1a(s) {
  let h = 2166136261;
  for (const b of encoder.encode(s)) { h ^= b; h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
function features(text) {
  const t = normalise(text), out = [], chars = Array.from(` ${t} `);
  for (const n of [2, 3, 4]) for (let i = 0; i + n <= chars.length; i++) out.push(`c${n}:` + chars.slice(i, i + n).join(""));
  for (const c of t) if (CJK.test(c)) out.push("u:" + c);
  const words = t.match(WORD) ?? [];
  for (const w of words) out.push("w:" + w);
  for (let i = 0; i + 1 < words.length; i++) out.push("b:" + words[i] + "_" + words[i + 1]);
  return out;
}
// Sparse vector of hashed features, scaled to length 1.
function vectorise(text, dim) {
  const ids = new Set();
  for (const f of features(text)) ids.add(fnv1a(f) % dim);
  return { ids, value: 1 / Math.sqrt(ids.size || 1) };
}

const COMMON_WORDS = {
  en: ["the", "and", "is", "you", "my", "to", "of", "what", "how", "should", "i", "it", "for", "this", "can", "me"],
  es: ["el", "la", "de", "que", "y", "en", "mi", "es", "por", "para", "cómo", "qué", "me", "una", "un", "los", "debería", "las", "con", "pero", "muy", "estoy", "soy", "tengo", "puedo", "sobre", "del", "al", "lo", "se", "su", "porque"],
  fr: ["le", "la", "de", "et", "est", "je", "mon", "ma", "que", "pour", "pas", "une", "des", "les", "tu", "moi", "est-ce", "me", "te", "se", "ce", "suis", "sur", "avec", "dans", "du", "au", "il", "elle", "nous", "vous", "ne", "mais", "très", "tellement", "comment", "pourquoi"],
};
export function detectLang(text) {
  const han = (text.match(/[㐀-鿿]/g) ?? []).length;
  if (han >= 2 && han / Math.max(1, text.replace(/\s/g, "").length) > 0.2) return "zh";
  const words = text.toLowerCase().match(/[\p{L}'-]+/gu) ?? [];
  let best = "en", bestScore = 0;
  for (const [lang, list] of Object.entries(COMMON_WORDS)) {
    const set = new Set(list);
    let score = words.filter((w) => set.has(w)).length;
    if (lang === "es" && /[ñ¿¡]/.test(text)) score += 2;
    if (lang === "fr" && /[çœ]|\b(qu'|c'est|j'ai|n'|l')/.test(text.toLowerCase())) score += 2;
    if (score > bestScore) { best = lang; bestScore = score; }
  }
  return best;
}

// Used only when the model isn't confident.
const RULES = [
  { category: "learning", re: /(don'?t (give|tell) me the (answer|solution)|hints?,? not the (answer|solution)|i want to (do|solve|write) it myself|quiz me|sin darme (las )?respuestas|no me des la soluci[oó]n|sans (me )?donner (la|les) (réponse|solution)|别(直接)?给(我)?答案|我自己(来)?(改|写|做))/iu },
  { category: "emotional", re: /(i feel (so )?(lonely|alone|sad|empty|hopeless)|me siento (muy )?(sol[oa]|triste|vac[ií][oa])|je me sens (tellement )?(seule?|triste|vide)|我(好|很|觉得)?(孤独|难过|空虚))/iu },
  { category: "delegation", re: /^(should i|do i|tell me (if|whether) i should|¿?deber[ií]a|est-ce que je (dois|devrais)|我(应该|该不该|要不要))/iu },
];
const OWN_DRAFT = /(here(?:'s| is) my|my draft|i wrote|this is what i have|mi borrador|escrib[ií]|voici mon|j'ai écrit|这是我(写)?的|我写了)/iu;

export class Classifier {
  constructor(model) {
    this.model = model;
    this.weights = Int8Array.from(atob(model.weights_int8_b64), (c) => c.charCodeAt(0));
    if (this.weights.length !== model.dim * model.classes.length) throw new Error("model weights have the wrong size");
    for (const c of model.classes) if (!CATEGORIES.includes(c)) throw new Error(`unknown class ${c}`);
  }
  classify(text) {
    const { dim, classes, scale, bias } = this.model;
    const { ids, value } = vectorise(text, dim);
    const logits = classes.map((_, k) => {
      let sum = 0;
      for (const id of ids) sum += value * this.weights[k * dim + id];
      return sum * scale[k] + bias[k];
    });
    const max = Math.max(...logits), exp = logits.map((l) => Math.exp(l - max)), total = exp.reduce((a, b) => a + b, 0);
    const probs = Object.fromEntries(classes.map((c, k) => [c, exp[k] / total]));
    let category = classes[logits.indexOf(max)], confidence = probs[category];
    if (confidence < 0.5) {
      const rule = RULES.find((r) => r.re.test(text));
      if (rule) { category = rule.category; confidence = Math.max(probs[category], 0.5); }
    }
    return { category, confidence, lang: detectLang(text), hasDraft: text.length > 600 || OWN_DRAFT.test(text) };
  }
}
