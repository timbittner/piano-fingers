// Prüft: jeder Takt voll, beide Hände gleich lang, Finger im Griff unterscheidbar, Rechner liefert spielbare Finger
import { SONGS } from '../src/songs.js'
import { LESSONS } from '../src/path.js'
import { fromShort, prepare, parsePitch, parseLine } from '../src/music.js'
let bad = 0
const fail = m => { bad++; console.log('FEHLER', m) }
const check = (id, d) => {
  for (const k of ['r', 'l']) if (d[k]) {
    const bars = d[k].split('|').map(b => parseLine(b.trim(), 'R', 1, d.def).len), m = d.meter || 4
    bars.forEach((x, i) => { const pick = d.pickup && i === 0, last = i === bars.length - 1; if (pick ? x !== d.pickup : Math.abs(x - m) > 1e-6 && !last) fail(`${id} ${k} Takt ${i + 1}: ${x} statt ${m}`) })
  }
  if (d.r && d.l) { const a = parseLine(d.r, 'R', 1, d.def).len, b = parseLine(d.l, 'L', 1, d.def).len; if (Math.abs(a - b) > 1e-6) fail(`${id}: rechts ${a}, links ${b}`) }
  const s = prepare(fromShort(d))
  for (const n of s.notes) { if (!(n.f >= 1 && n.f <= 5)) fail(`${id} ohne Finger`); if (n.lock && n.lock !== n.f) fail(`${id} Vorgabe ${n.lock} ignoriert bei ${n.p}`) }
  return s
}
for (const l of LESSONS) {
  for (const [i, d] of (l.d || []).entries()) check(l.id + '.' + i, d)
  for (const q of l.z || []) for (const t of q.seq.split(' ')) parsePitch(t.split('/')[0])
  if (l.song && !SONGS.find(s => s.id === l.song)) fail('Stück fehlt ' + l.song)
}
for (const d of SONGS) {
  const s = check(d.id, d)
  console.log('\n' + d.title, '| Abschnitte', s.sections.map(x => `${x.from + 1}-${x.to + 1}`).join(' '))
  for (const h of s.hands) console.log(' ', h, s.pos[h].map(p => (p.move ? ` <${p.move.type}> ` : '') + p.notes.map(i => s.notes[i].f).join('')).join('').slice(0, 300))
}
console.log(LESSONS.length, 'Lektionen,', bad, 'Fehler'); process.exit(bad ? 1 : 0)
