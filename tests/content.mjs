// Prüft: jeder Takt voll, beide Hände gleich lang, Finger im Griff unterscheidbar, Rechner liefert spielbare Finger, Notenseiten lesbar, Metronom gleichmäßig
import { SONGS } from '../src/songs.js'
import { LESSONS } from '../src/path.js'
import { fromShort, prepare, parsePitch, parseLine } from '../src/music.js'
import { pages, pulse } from '../src/player.js'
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
  // Metronom: gleiche Abstände, und betont ist genau jeder Taktanfang, der Auftakt nicht
  const beats = pulse(s), ones = beats.filter(q => q[1] === 0).map(q => q[0])
  if (beats.some((q, i) => i > 1 && Math.abs(q[0] - 2 * beats[i - 1][0] + beats[i - 2][0]) > 1e-6)) fail(`${id}: Metronom ungleichmäßig`)
  if (ones.length !== s.bars.length - s.pick || ones.some((x, i) => Math.abs(x - s.bars[i + s.pick]) > 1e-6)) fail(`${id}: Metronom betont nicht den Taktanfang`)
  // Notenseiten: lückenlos, keine leer, kein Kopf klebt am nächsten. Umgeblättert wird am Takt, nur am Telefon auch mitten darin.
  for (const W of [1366, 1180, 820, 390]) {
    const ps = pages(s, 0, s.end, W), on = [...new Set(s.notes.map(n => n.s))], same = (a, b) => Math.abs(a - b) < 1e-6
    if (!same(ps.at(-1).b, s.end) || ps.some((p, i) => !same(p.a, ps[i - 1]?.b ?? 0))) fail(`${id}: Lücke zwischen Notenseiten bei ${W} px`)
    ps.forEach((p, i) => {
      const at = on.filter(x => x > p.a - 0.02 && x < p.b - 0.02), gap = Math.min(...at.slice(1).map((x, k) => x - at[k]).filter(g => g > 0.09))
      if (!at.length) fail(`${id}: Notenseite ${i + 1} ist bei ${W} px leer`)
      if (gap * p.k < 24) fail(`${id}: Notenseite ${i + 1} ist bei ${W} px zu eng`)
      if (W > 800 && !s.bars.some(b => same(b, p.a))) fail(`${id}: Notenseite ${i + 1} beginnt bei ${W} px mitten im Takt`)
    })
  }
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
// Sechzehntel bei 140: Hier bestimmt der Notenabstand, wie breit eine Notenseite wird
check('Schnelle Probe', { bpm: 140, def: 0.25, r: Array(8).fill('c4 d4 e4 f4 g4 f4 e4 d4 c4 d4 e4 f4 g4 f4 e4 d4').join(' | ') })
// Auftakt, der kürzer ist als ein Schlag
check('Kurzer Auftakt', { bpm: 100, pickup: 0.5, r: 'g4:0.5 | c5 d5 e5 f5 | g5:4' })
// Die Bewegungslektionen müssen im Spieler auch die Bewegung zeigen, von der sie handeln
for (const [id, i, want] of [['v1', 0, 'jump jump jump jump'], ['v1', 1, 'jump jump'], ['v2', 0, 'stretch1'], ['v2', 1, 'stretch1 close1'], ['v3', 0, 'close5 close5'], ['v3', 1, 'close5']]) {
  const l = LESSONS.find(x => x.id === id), s = prepare(fromShort({ ...l.d[i], id }), {}), got = s.pos[s.hands[0]].slice(1).map(p => p.move.type + (p.move.hold || '')).join(' ')
  if (got !== want) { bad++; console.log(`${id} ${l.d[i].t}: Bewegung ${got}, erwartet ${want}`) }
  for (const p of s.pos[s.hands[0]]) if (p.move?.hold && !p.pose && !Object.entries(p.full).some(([f, k]) => +f === p.move.hold && s.pos[s.hands[0]][s.pos[s.hands[0]].indexOf(p) - 1].full[f] === k)) { bad++; console.log(`${id}: Finger ${p.move.hold} soll liegen bleiben, wandert aber`) }
}
console.log(LESSONS.length, 'Lektionen,', bad, 'Fehler'); process.exit(bad ? 1 : 0)
