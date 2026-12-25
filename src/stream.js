// Endlosmodus: Akkordfolgen in festen Handmustern, Runde für Runde angehängt.
// Eine Runde sind vier Takte. Runden mit gleicher Tonart, Akkordfolge und gleichem Muster sind eine Schleife.
import { positions, isBlack } from './fingering.js'
import { noteName } from './music.js'

const BPM = 100, Q = 60 / BPM, BAR = 4 * Q // Bei 100 ist die Prozentzahl des Spielers zugleich das Tempo
const LEAD = 3.5 // so viele Sekunden vor dem Ende steht die nächste Runde fest, etwas mehr als die Vorschau im Spieler
const GOOD = 0.85, POOR = 0.6 // ab hier sitzt eine Runde, darunter wackelt sie

// Nachbarn im Quintenzirkel stehen nebeneinander, sie unterscheiden sich nur in einem Ton
export const KEYS = [{ n: 'F', root: 5, acc: -1 }, { n: 'C', root: 0, acc: 0 }, { n: 'G', root: 7, acc: 1 }]
// Je Akkord: Halbtöne über dem Grundton der Tonart, 1 = Moll.
// IV V iii vi endet auf der sechsten Stufe. Die gehört auch zu beiden Nachbartonarten, darum wechselt nur dort die Tonart.
export const PROGS = [[[5], [7], [4, 1], [9, 1]], [[0], [7], [9, 1], [5]]]
// Je Hand: 'hold' hält den Akkord, sonst Achtel mit 0 = unterster bis 2 = oberster Ton, leer = Pause
export const TEX = [
  { n: 'Akkorde links', L: 'hold', R: [0, 1, 2, 1, 0, 1, 2, 1] },
  { n: 'Akkorde rechts', L: [0, 2, 1, 2, 0, 2, 1, 2], R: 'hold' },
  { n: 'Welle', L: [0, 1, 2], R: [, , , 0, 1, 2, 1, 0] },
]
// Finger für Grundstellung, erste und zweite Umkehrung, wie in der Lektion Umkehrungen
const GRIP = { L: [[5, 3, 1], [5, 3, 1], [5, 2, 1]], R: [[1, 3, 5], [1, 2, 5], [1, 3, 5]] }
const WHO = { L: 'Nur links', R: 'Nur rechts', B: 'Beide Hände' }

const laid = {}
/** Legt die vier Akkorde für links so, dass die Hand im Kreis möglichst wenig wandert und außen nichts Schwarzes liegt.
 *  Rechts greift dasselbe eine Oktave höher. So bleiben beide Hände liegen, wenn nur das Muster wechselt. */
export function lay(key, prog) {
  if (laid[[key, prog]]) return laid[[key, prog]]
  const shapes = PROGS[prog].map(([d, min]) => [0, 1, 2].flatMap(inv => [24, 36, 48].map(o => {
    const r = KEYS[key].root + d + o
    return { inv, p: [r, r + (min ? 3 : 4), r + 7].map((p, i) => (i < inv ? p + 12 : p)).sort((a, b) => a - b) }
  })).filter(c => c.p[0] >= 46 && c.p[2] <= 63))
  const far = (a, b) => a.p.reduce((s, x, i) => s + Math.abs(x - b.p[i]), 0)
  // Bei gleichem Weg gewinnt die Mitte um E3. Dort liegt auch die andere Akkordfolge, jeder Akkord hat dann nur einen Griff.
  const edge = c => 6 * (isBlack(c.p[0]) + isBlack(c.p[2])) + Math.abs(c.p[0] - 52) / 100
  let best = { c: Infinity }
  const walk = (path, c) => {
    if (c >= best.c) return
    if (path.length < 4) { for (const s of shapes[path.length]) walk([...path, s], c + edge(s) + (path.length ? far(path.at(-1), s) : 0)); return }
    c += far(path[3], path[0])
    if (c < best.c) best = { c, path }
  }
  walk([], 0)
  return (laid[[key, prog]] = best.path)
}

/** Ein Strom: song wächst mit jeder Runde. next() hängt eine an und richtet sich danach, wie die letzte lief. */
export function createStream({ size = 'M', rnd = Math.random } = {}) {
  const all = KEYS.flatMap((_, k) => PROGS.flatMap((_, p) => lay(k, p).flatMap(c => c.p)))
  // lo: links bleiben ein paar Tasten frei, dort stehen Akkorde und Schilder
  const song = { title: 'Endlos', by: '', bpm: BPM, meter: 4, beat: Q, pick: 0, hands: ['R', 'L'], notes: [], bars: [], chords: [], sections: [], pos: { R: [], L: [] }, end: 0, lo: Math.min(...all) - 8, hi: Math.max(...all) + 12 }
  const rounds = []
  const id = r => [r.key, r.prog, r.tex].join(), app = (r, h) => r.role !== 'B' && r.role !== h
  const grip = (c, h) => c.p.map((p, v) => ({ h, p: p + (h === 'R' ? 12 : 0), f: GRIP[h][c.inv][v] }))

  function add(r) {
    const a = song.bars.length * BAR, prev = rounds.at(-1), k = KEYS[r.key], tex = TEX[r.tex], shapes = lay(r.key, r.prog), fresh = []
    Object.assign(r, { a, b: a + 4 * BAR, first: song.notes.length, bar: song.bars.length, pos: { L: song.pos.L.length, R: song.pos.R.length } })
    shapes.forEach((c, i) => {
      const s = a + i * BAR, [d, min] = PROGS[r.prog][i], root = (k.root + d) % 12
      song.bars.push(s); song.chords.push({ p: root, acc: isBlack(root) ? k.acc : 0, min })
      for (const h of song.hands) {
        // ring: so lange klingt der Ton, wenn die App ihn spielt, als läge das Pedal
        const g = grip(c, h), put = (v, at, q, len) => fresh.push({ ...g[v], bar: i, s: s + at * Q, e: s + (at + len) * Q, q, acc: isBlack(g[v].p) ? k.acc : 0, app: app(r, h), ring: s + 0.97 * BAR })
        if (tex[h] === 'hold') g.forEach((_, v) => put(v, 0, 4, 3.8)); else tex[h].forEach((v, j) => put(v, j / 2, 0.5, 0.48))
      }
    })
    fresh.sort((x, y) => x.s - y.s || x.p - y.p).forEach((n, i) => { n.i = r.first + i })
    song.notes.push(...fresh)
    // Eine Lage je Akkord, auch wo er gebrochen kommt. Lief die Hand schon, zählt der Akkord davor mit, dann hat auch der Übergang einen Namen.
    for (const h of song.hands) {
      const on = prev && app(prev, h) === app(r, h) ? 1 : 0
      const ns = [...(on ? [lay(prev.key, prev.prog)[3]] : []), ...shapes].flatMap((c, i) => grip(c, h).map(n => ({ ...n, bar: i - on, s: a + (i - on) * BAR, e: a + (i - on + 1) * BAR - 0.01 })))
      for (const p of positions(ns, ns.map(n => n.f), h, size)) {
        const bars = new Set(p.idx.map(i => ns[i].bar)), mine = fresh.filter(n => n.h === h && bars.has(n.bar)), s = mine[0]?.s
        if (!mine.length) continue
        const at = song.pos[h].push({ ...p, h, app: app(r, h), notes: mine.map(n => n.i), s, e: Math.max(...mine.map(n => n.e)), move: bars.has(-1) ? null : p.move }) - 1
        for (const n of mine) Object.assign(n, { pos: at, head: n.s - s < 0.031 })
      }
    }
    song.sections.push({ a, b: r.b, from: r.bar, to: r.bar + 3 }); song.end = r.b
    rounds.push(r)
    return r
  }

  /** Neue Schleife: Es ändert sich genau eins. Verstolpertes kommt einmal gleich nach der nächsten Schleife wieder, sonst das am seltensten Gespielte.
   *  sits: gleich mit beiden Händen. step: 1 = lief glatt, wieder etwas schneller, -1 = hakte, etwas langsamer. */
  function open(r, sits, step) {
    const loops = rounds.filter((q, i) => q.loop !== rounds[i - 1]?.loop), other = (n, x) => [...Array(n).keys()].filter(i => i !== x)
    const cost = x => {
      const ran = loops.filter(q => id(q) === id(x)), weak = ran.length === 1 && loops[ran[0].loop].step < 1
      return (weak ? -100 : 3 * ran.length) + 2 * (x.dim === r.dim) + rnd()
    }
    const [, x] = [
      ...(r.prog ? [] : other(KEYS.length, r.key).filter(k => Math.abs(k - r.key) === 1).map(key => ({ dim: 'key', key }))),
      ...other(PROGS.length, r.prog).map(prog => ({ dim: 'prog', prog })), ...other(TEX.length, r.tex).map(tex => ({ dim: 'tex', tex })),
    ].map(x => ({ key: r.key, prog: r.prog, tex: r.tex, ...x })).map(x => [cost(x), x]).reduce((p, q) => (q[0] < p[0] ? q : p))
    return add({ ...x, loop: r.loop + 1, step, both: 0, bad: 0, ...(sits ? { role: 'B', queue: [] } : { role: 'L', queue: ['R'] }) })
  }

  /** Hängt die nächste Runde an, sobald die Vorschau sie bei t braucht. score(a) gibt die Trefferquote seit a: { acc, L, R }. */
  function next(t, score) {
    const r = rounds.at(-1), p = rounds.at(-2)
    if (!r) return add({ key: 1, prog: 0, tex: 0, dim: '', loop: 1, step: 0, both: 0, bad: 0, role: 'L', queue: ['R'] })
    if (t < song.end - LEAD) return null
    // Entschieden wird vor dem Ende der Runde. Der Rest zählt bei der nächsten mit, wenn dieselben Hände weiterspielen.
    const { acc, L, R } = score(p?.loop === r.loop && p.role === r.role ? r.a - LEAD : r.a)
    const two = r.role === 'B', good = !r.fell && acc >= GOOD, poor = !!r.fell || acc < POOR, both = r.both + two, bad = r.bad + poor
    if (bad > 2) return open(r, false, -1) // es hakt zum dritten Mal, also erst etwas anderes
    if (two && !poor && both > 1 && (good || both > 3)) return open(r, good, good && !bad ? 1 : 0)
    // Wackelt es mit beiden Händen, übernimmt die App für eine Runde die sicherere Hand
    const role = !two ? (poor ? r.role : r.queue[0] || 'B') : !poor ? 'B' : L < R ? 'L' : 'R'
    return add({ ...r, fell: false, up: false, step: 0, both, bad, role, queue: two || poor ? r.queue : r.queue.slice(1) })
  }

  /** Nimmt alle Runden zurück, die nach x beginnen. Gibt die zurück, in der x liegt. */
  function back(x) {
    while (rounds.at(-1).a > Math.max(0, x) + 0.02) {
      const r = rounds.pop()
      song.notes.length = r.first; song.bars.length = song.chords.length = r.bar; song.sections.pop(); song.end = r.a
      for (const h of song.hands) song.pos[h].length = r.pos[h]
    }
    return rounds.at(-1)
  }

  const label = (i, names) => { const { p, acc, min } = song.chords[i]; return noteName(p, names, acc) + (min ? 'm' : '') }
  const at = t => rounds.findLast(r => r.a <= t + 0.02) || rounds[0]
  const name = r => `${KEYS[r.key].n}-Dur, ${TEX[r.tex].n}`
  /** Schild am Anfang einer Runde, je Zeile eine Änderung. r.up setzt der Spieler, wenn sein Tempo dort noch steigen darf. */
  function sign(r) {
    const p = rounds[rounds.indexOf(r) - 1], what = p && p.loop !== r.loop && { key: KEYS[r.key].n + '-Dur', prog: 'Andere Akkorde', tex: TEX[r.tex].n }[r.dim]
    return [what, p?.role !== r.role && WHO[r.role], r.up ? 'Schneller' : r.step < 0 && 'Langsamer'].filter(Boolean)
  }

  next()
  return { song, rounds, next, back, at, name, sign, label, top: 0.6 } // top: gewähltes Tempo, schneller wird der Strom von allein nicht
}
