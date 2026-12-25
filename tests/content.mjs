// Prüft: jeder Takt voll, beide Hände gleich lang, Finger im Griff unterscheidbar, Rechner liefert spielbare Finger, Töne richtig geschrieben, Notenseiten lesbar, Metronom gleichmäßig
import { SONGS } from '../src/songs.js'
import { LESSONS } from '../src/path.js'
import { fromShort, prepare, parsePitch, parseLine, spell, noteName, barSpan, barName } from '../src/music.js'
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
  // Kreuz oder Be findet die App selbst. Es muss herauskommen, was in der Kurzschrift steht.
  for (const [k, h] of [['r', 'R'], ['l', 'L']]) if (d[k]) {
    const want = d[k].match(/[a-h][#b]?\d/g)
    parseLine(d[k], h, 60 / d.bpm, d.def).forEach((n, i) => { if (s.notes.find(x => x.h === h && x.p === n.p && Math.abs(x.s - n.s) < 1e-6).acc !== ({ '#': 1, b: -1 }[want[i].slice(1, -1)] || 0)) fail(`${id}: ${want[i]} falsch geschrieben`) })
  }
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
// Tonleitern heißen in jeder Tonart richtig, in Moll samt erhöhtem Leitton
const MAJ = [0, 2, 4, 5, 7, 9, 11], MIN = [0, 2, 3, 5, 7, 8, 11]
for (const [root, steps, want] of [[7, MAJ, 'G A H C D E Fis'], [9, MAJ, 'A H Cis D E Fis Gis'], [4, MAJ, 'E Fis Gis A H Cis Dis'], [11, MAJ, 'H Cis Dis E Fis Gis Ais'], [10, MAJ, 'B C D Es F G A'], [8, MAJ, 'As B C Des Es F G'], [1, MAJ, 'Des Es F Ges As B C'],
  [9, MIN, 'A H C D E F Gis'], [4, MIN, 'E Fis G A H C Dis'], [2, MIN, 'D E F G A B Cis'], [7, MIN, 'G A B C D Es Fis'], [5, MIN, 'F G As B C Des E']]) {
  const ns = [...steps, 12, ...steps.toReversed()].map((x, i) => ({ p: 60 + root + x, s: i })); spell(ns)
  const got = ns.slice(0, 7).map(n => noteName(n.p, 'de', n.acc)).join(' ')
  if (got !== want) fail(`Tonleiter ${got}, erwartet ${want}`)
}
if ([noteName(75, 'en', 1), noteName(70, 'en'), noteName(71, 'en'), noteName(71, 'de', -1)].join() !== 'D♯,B♭,B,Ces') fail('Tonnamen international')
// Ein Auftakt ist nicht Takt 0
{ const s = prepare(fromShort(SONGS.find(x => x.id === 'elise'))); if (barSpan(s, 0, 4) !== '1–4' || barSpan(s, 0, 1) !== '1' || barName(s, 0) !== 'Auftakt' || barName(s, 1) !== 'Takt 1') fail('Taktnamen mit Auftakt') }
// Die Bewegungslektionen müssen im Spieler auch die Bewegung zeigen, von der sie handeln
for (const [id, i, want] of [['v1', 0, 'jump jump jump jump'], ['v1', 1, 'jump jump'], ['v2', 0, 'stretch1'], ['v2', 1, 'stretch1 close1'], ['v3', 0, 'close5 close5'], ['v3', 1, 'close5'], ['s1', 0, 'under over'], ['s1', 1, 'under over'], ['w2', 0, 'shift shift shift shift']]) {
  const l = LESSONS.find(x => x.id === id), s = prepare(fromShort({ ...l.d[i], id }), {}), got = s.pos[s.hands[0]].slice(1).map(p => p.move.type + (p.move.hold || '')).join(' ')
  if (got !== want) { bad++; console.log(`${id} ${l.d[i].t}: Bewegung ${got}, erwartet ${want}`) }
  for (const p of s.pos[s.hands[0]]) if (p.move?.hold && !p.pose && !Object.entries(p.full).some(([f, k]) => +f === p.move.hold && s.pos[s.hands[0]][s.pos[s.hands[0]].indexOf(p) - 1].full[f] === k)) { bad++; console.log(`${id}: Finger ${p.move.hold} soll liegen bleiben, wandert aber`) }
}
console.log(LESSONS.length, 'Lektionen,', bad, 'Fehler'); process.exit(bad ? 1 : 0)
