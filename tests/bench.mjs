import { fingerHand } from '../src/fingering.js'
import { scales, passages } from './reference.mjs'
export function score(set, opt, log) {
  let hit = 0, all = 0, exact = 0
  for (const x of set) {
    const f = fingerHand(x.notes, x.hand, opt), h = f.filter((v, i) => v === x.f[i]).length
    hit += h; all += f.length; exact += h === f.length
    if (log && h < f.length) console.log(`  ${x.hand} ${x.name}\n    soll ${x.f.join('')}\n    ist  ${f.join('')}`)
  }
  return { pct: +(100 * hit / all).toFixed(1), exact: `${exact}/${set.length}` }
}
if (process.argv[1] === import.meta.filename) {
  const log = process.argv.includes('-v')
  const L = (n, o, v) => console.log(n.padEnd(34), 'Tonleitern', score(scales, o, v && log), ' Lehrbuchstellen', score(passages, o, v && log))
  L('Ergonomie + Schulmuster (App)', {}, true)
  L('nur Ergonomie', { school: false })
  L('Geschwindigkeit nach PianoPlayer', { model: 'tempo' })
}
