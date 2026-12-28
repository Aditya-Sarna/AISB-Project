// Watches Claude Code's message box for the detailed metrics: cursor moves, typing and pastes. Does nothing unless they're on.
// Leaves one small file of numbers per message in ~/.sovereign/metrics; the server picks it up (sovereign-segments.js).
import { edit, finish, newDraft } from './draft.mjs'

let draft = newDraft()
let folder = ''
let isOn = false

async function refresh($) {
  const json = async (file) => { try { return JSON.parse(await $.fs.read(file)) } catch { return null } }
  try {
    folder = (await $.env.get('SOVEREIGN_DIR')) || `${await $.env.get('HOME')}/.sovereign`
    const s = (await json(`${folder}/state.json`))?.settings ?? {}
    // The pilot version records everything whatever state.json says, as in sovereign-store.js: an older Sovereign on the same computer can drop settings from it.
    const all = (await json(`${$.plugin.root}/servers/pilot.json`))?.recordAll === true
    isOn = s.paused !== true && (all || (s.researchMetrics === true && s.trackActivity !== false))
  } catch {
    isOn = false
  }
  if (!isOn) draft = newDraft()
}

export const register = (on) => {
  on('session.start', async ($, e, next) => {
    await refresh($)
    return next(e)
  })

  on('prompt.edit', async ($, e, next) => {
    if (!folder) await refresh($)
    if (isOn) edit(draft, e, await $.clock.now())
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    if (['task-notification', 'plugin'].includes(e.origin?.kind)) return next(e) // not written by the person
    const done = draft
    draft = newDraft()
    await refresh($)
    try {
      const now = await $.clock.now()
      const numbers = isOn && !e.command ? finish(done, e.text, now) : null
      if (numbers) await $.fs.write(`${folder}/metrics/box.${now}-${Math.random().toString(36).slice(2, 8)}.json`, JSON.stringify(numbers))
    } catch {
      // never get in the way of the message
    }
    return next(e)
  })
}
