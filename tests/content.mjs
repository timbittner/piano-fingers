// Prüft: jeder Takt voll, beide Hände gleich lang, Finger im Griff unterscheidbar, Rechner liefert spielbare Finger, Töne richtig geschrieben, Notenseiten lesbar, Metronom gleichmäßig, Endlosmodus spielbar und in sinnvoller Folge
import { SONGS } from '../src/songs.js'
import { LESSONS } from '../src/path.js'
import { fromShort, prepare, parsePitch, parseLine, spell, noteName, barSpan, barName } from '../src/music.js'
import { pages, pulse } from '../src/player.js'
import { createStream, lay, KEYS, PROGS, TEX } from '../src/stream.js'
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
  sheet(id, s)
  return s
}
function sheet(id, s) {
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
// Endlosmodus: Verschiedene Schüler spielen je many Runden. play(r) sagt, wie gut Runde r läuft, x wählt die Zufallszahlen.
const RANGE = { F: 'F G A B C D E', C: 'C D E F G A H', G: 'G A H C D E Fis' }, CHORDS = { F0: 'B C Am Dm', F1: 'F C Dm B', C0: 'F G Em Am', C1: 'C G Am F', G0: 'C D Hm Em', G1: 'G D Em C' }
const id = r => KEYS[r.key].n + r.prog + r.tex, moved = (a, b) => a.p.reduce((x, p, i) => x + Math.abs(p - b.p[i]), 0)
function pupil(name, play, x = 1, many = 60) {
  const st = createStream({ rnd: () => (x = x * 16807 % 2147483647) / 2147483647 }), { song, rounds } = st, all = v => ({ acc: v, L: v, R: v })
  while (rounds.length < many) { const r = rounds.at(-1), q = play(r); r.fell = !!q.fell; st.next(1e9, () => ({ ...all(q.acc ?? q), ...q })) }
  if (song.notes.some((n, i) => n.i !== i || song.notes[i - 1]?.s > n.s) || song.bars.length !== 4 * many || song.chords.length !== 4 * many) fail(`Endlos, ${name}: Noten oder Takte durcheinander`)
  rounds.forEach((r, k) => {
    const p = rounds[k - 1], key = KEYS[r.key].n, at = `Endlos, ${name}, Runde ${k + 1} (${id(r)} ${r.role})`, names = song.chords.slice(r.bar, r.bar + 4).map((_, i) => st.label(r.bar + i, 'de')).join(' ')
    if (names !== CHORDS[key + r.prog]) fail(`${at}: Akkorde ${names}`)
    lay(r.key, r.prog).forEach((c, i) => {
      const a = song.bars[r.bar + i], ns = song.notes.filter(n => n.s > a - 0.02 && n.s < a + 2.38), hand = h => ns.filter(n => n.h === h)
      if (ns.some(n => !RANGE[key].split(' ').includes(noteName(n.p, 'de', n.acc)))) fail(`${at}: tonartfremd oder falsch geschrieben`)
      for (const h of ['L', 'R']) {
        const got = hand(h), fs = [...new Map(got.map(n => [n.p, n.f])).entries()].sort((a, b) => a[0] - b[0]), ps = fs.map(f => f[0])
        if (ps.map(q => q - (h === 'R' ? 12 : 0)).join() !== c.p.join()) fail(`${at}: ${h} greift nicht den ganzen Akkord`)
        if (ps[2] - ps[0] > 9 || fs.some(([, f], v) => v && (h === 'R' ? f <= fs[v - 1][1] : f >= fs[v - 1][1]))) fail(`${at}: ${h} so nicht greifbar`)
        if (got.some(n => n.app !== (r.role !== 'B' && r.role !== h))) fail(`${at}: ${h} spielt der Falsche`)
        if (got.length !== (TEX[r.tex][h] === 'hold' ? 3 : TEX[r.tex][h].filter(v => v != null).length)) fail(`${at}: ${h} hat ${got.length} Töne im Takt`)
      }
      if (Math.max(...hand('L').map(n => n.p)) >= Math.min(...hand('R').map(n => n.p))) fail(`${at}: Hände überkreuzen sich`)
      const before = i ? lay(r.key, r.prog)[i - 1] : p && lay(p.key, p.prog)[3]
      if (before && moved(before, c) > 8) fail(`${at}: weiter Weg zum ${i + 1}. Akkord`)
    })
    // Eine neue Schleife ändert genau eins. Die Tonart wechselt nur zum Nachbarn und nur nach dem Akkord, den beide haben.
    if (!p) return
    const diff = ['key', 'prog', 'tex'].filter(d => r[d] !== p[d])
    if (diff.length !== (r.loop > p.loop ? 1 : 0) || diff.length && diff[0] !== r.dim) fail(`${at}: ändert ${diff.join(' und ') || 'nichts'}`)
    if (r.key !== p.key && (p.prog !== 0 || Math.abs(r.key - p.key) !== 1)) fail(`${at}: Tonartwechsel ohne gemeinsamen Akkord`)
  })
  for (const h of song.hands) if (song.pos[h].some((q, i) => q.notes.some(n => song.notes[n].pos !== i || song.notes[n].h !== h))) fail(`Endlos, ${name}: Handlagen gehören zu falschen Noten`)
  sheet('Endlos, ' + name, song)
  const loops = []
  for (const r of rounds) (loops[r.loop - 1] ||= { id: id(r), step: r.step, roles: '' }).roles += r.role
  return { st, loops: loops.slice(0, -1) }
}
const roles = (l, re, m) => { if (l.length < 5) fail(`Endlos: ${m}, aber nach 60 Runden ist es erst Schleife ${l.length + 1}`); l.forEach((x, i) => { if (!re[Math.min(i, re.length - 1)].test(x.roles)) fail(`Endlos: ${m}, Schleife ${i + 1} läuft ${x.roles}`) }) }
{ const { loops } = pupil('sitzt immer', () => 1, 1, 90); roles(loops, [/^LRBB$/, /^BB$/], 'Wer alles trifft, fängt gleich beidhändig an')
  if (new Set(loops.map(l => l.id)).size !== 18 || loops.slice(1).some(l => l.step !== 1)) fail(`Endlos: nur ${new Set(loops.map(l => l.id)).size} von 18 Bausteinen in 90 Runden, oder nicht schneller`) }
{ const { loops } = pupil('mittel', () => 0.7, 2); roles(loops, [/^LRBBBB$/], 'Wer die Hälfte trifft, bleibt länger dran'); if (loops.some(l => l.step)) fail('Endlos: Mittelmäßig ändert am Tempo nichts')
  // Was nicht saß, kommt gleich nach der nächsten Schleife noch einmal, danach nicht dauernd wieder
  if (loops[2].id !== loops[0].id || loops[4].id === loops[0].id) fail(`Endlos: Reihenfolge ${loops.map(l => l.id).join(' ')}`) }
{ const { loops } = pupil('schlecht', () => 0.3, 3); roles(loops, [/^LLL$/], 'Dreimal gescheitert heißt etwas anderes'); if (loops.slice(1).some(l => l.step !== -1)) fail('Endlos: Dreimal gescheitert wird nicht langsamer') }
for (const [weak, seq] of [['L', /^LRBLBLB$/], ['R', /^LRBRBRB$/]]) roles(pupil(`${weak} schwach`, r => (r.role === 'B' ? { acc: 0.5, L: 0.5, R: 0.5, [weak]: 0.2 } : 1), 4).loops, [seq], `Beidhändig wacklig, dann übt ${weak} allein`)
{ let n = 0; const { st } = pupil('fällt einmal heraus', r => ({ acc: 1, fell: r.role === 'B' && !n++ }), 5), { rounds } = st, k = rounds.findIndex(r => r.fell)
  if (!/^[LR]B$/.test(rounds[k + 1].role + rounds[k + 2].role)) fail('Endlos: Nach dem Anhalten nimmt die App keine Hand ab')
  // Zurücknehmen lässt nichts übrig, und danach geht es genauso weiter
  const snap = () => JSON.stringify([st.song, rounds.length]), before = snap(), end = rounds.at(-1)
  st.next(1e9, () => ({ acc: 1, L: 1, R: 1 })); if (snap() === before || st.back(end.b - 1) !== end || snap() !== before || st.at(end.a + 1) !== end) fail('Endlos: Runde zurückgenommen, aber es bleibt etwas übrig')
  if (st.next(end.b - 5, () => 0) !== null) fail('Endlos: Die nächste Runde steht zu früh fest') }
console.log(LESSONS.length, 'Lektionen,', bad, 'Fehler'); process.exit(bad ? 1 : 0)
