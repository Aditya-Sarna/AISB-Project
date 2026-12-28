// What happened in the message box while one message was written, for the detailed metrics. No imports, so tests can run it.
// The text of an edit is held in memory until the message is sent, and only numbers come out of finish().
const PAUSE = 2000 // ms; a longer gap isn't typing
const PASTE = 20 // Claude doesn't say "this was a paste". Text this long arriving at once, with no key, is taken for one.

export const newDraft = () => ({ first: 0, last: 0, typed: 0, typing: 0, caret: null, moved: false, pastes: [], empty: 0, emptyAt: 0 })

// Characters as a person counts them. The same as in extension/lib/measures.js.
export const chars = (s) => [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].length

// e: { text, cursor, start, end, inputText, key? }, the box before the edit and what changed
export function edit(d, e, now) {
  const added = (e.inputText ?? '').replace(/\r\n?/g, '\n')
  if (!added && e.start === e.end) return // the cursor moved; it counts once something is changed there
  if (e.text.trim() && d.first && d.caret !== null && e.cursor !== d.caret) d.moved = true
  d.first ||= now
  if (d.emptyAt) { d.empty += now - d.emptyAt; d.emptyAt = 0 }
  d.caret = e.start + added.length
  const rest = e.text.slice(0, e.start) + e.text.slice(e.end)
  if (!rest.trim()) { d.pastes = []; d.moved = false } // the box was emptied, or all of it replaced: earlier pastes aren't in this message
  if (!(rest + added).trim()) d.emptyAt = now
  if (!e.key && added.trim().length >= PASTE) { d.pastes.push({ text: added.slice(0, 200000), at: now }); return }
  // The first key after a pause starts the clock: neither it nor the pause counts, or short texts would seem fast.
  if (d.last && now - d.last < PAUSE) { d.typing += now - d.last; d.typed += chars(added) }
  d.last = now
}

// How much of a pasted fragment is still in the sent message: 1 - (word edit distance to the closest part) / words.
// The same measure as in extension/segments.js.
export function retention(fragment, sent) {
  const words = (s, n) => (s.match(/\p{Script=Han}|[^\s\p{Script=Han}]+/gu) ?? []).slice(0, n), a = words(fragment, 1500), b = words(sent, 3000)
  if (!a.length) return 0
  let row = new Array(b.length + 1).fill(0)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return 1 - Math.min(...row) / a.length
}

export function finish(d, sent, now) { // null: nothing was written in the box
  if (!d.first) return null
  const pastes = d.pastes.map((p) => ({ size: chars(p.text), at: p.at, kept: retention(p.text, sent) })).filter((p) => p.kept > 0.0999) // less: it was taken out again
  const total = pastes.reduce((n, p) => n + p.size, 0)
  return {
    ts: now, first: d.first, typed: d.typed, typing_ms: d.typing, moved: d.moved, ...(d.empty ? { empty: d.empty } : {}), ...(d.pastes.length ? { paste_at: d.pastes.map((p) => p.at) } : {}),
    ...(total ? { paste_last: pastes.at(-1).size, paste_total: total, kept: pastes.reduce((n, p) => n + p.kept * p.size, 0) / total } : {}),
  }
}
