// What can be told from a message without judging what it's for: its language, and whether it holds the user's own work.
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

const OWN_DRAFT = /(here(?:'s| is) my|my draft|i wrote|this is what i have|mi borrador|escrib[ií]|voici mon|j'ai écrit|这是我(写)?的|我写了)/iu;
export const hasOwnDraft = (text) => text.length > 600 || OWN_DRAFT.test(text);
