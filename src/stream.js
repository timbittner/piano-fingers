// Endlosmodus: Akkordfolgen in festen Handmustern, Runde für Runde angehängt.
// Eine Runde sind vier Takte. Runden mit gleicher Tonart, Akkordfolge und gleichem Muster sind eine Schleife.
import { positions, isBlack } from './fingering.js'
import { noteName, ROLL } from './music.js'

const BPM = 100, Q = 60 / BPM, BAR = 4 * Q // Bei 100 ist die Prozentzahl des Spielers zugleich das Tempo
const LEAD = 3.5 // so viele Sekunden vor dem Ende steht die nächste Runde fest, etwas mehr als die Vorschau im Spieler
const MINUTE = 60, SOON = 45 // nach einer Minute geht es weiter, und ab 45 Sekunden bringt eine neue Schleife auch neue Akkorde
const GOOD = 0.85, POOR = 0.6 // ab hier sitzt eine Runde, darunter wackelt sie

// Nachbarn im Quintenzirkel stehen nebeneinander, sie unterscheiden sich nur in einem Ton
export const KEYS = [{ n: 'F', root: 5, acc: -1 }, { n: 'C', root: 0, acc: 0 }, { n: 'G', root: 7, acc: 1 }]
// Je Akkord: Halbtöne über dem Grundton der Tonart, 1 = Moll. Keine Folge ist nur eine verschobene andere, im Kreis klänge das gleich.
const I = [0], ii = [2, 1], iii = [4, 1], IV = [5], V = [7], vi = [9, 1]
export const PROGS = [[IV, V, iii, vi], [I, V, vi, IV], [I, vi, IV, V], [ii, V, I, vi], [vi, iii, IV, I], [I, iii, IV, V], [IV, iii, ii, I], [I, IV, vi, V]]
/** Erste und sechste Stufe gehören auch zu beiden Nachbartonarten. Nur nach ihnen wechselt die Tonart. */
export const pivot = prog => [I, vi].includes(PROGS[prog][3])
const SCALE = [0, 2, 4, 5, 7, 9, 11]
// Muster: je Hand ein Takt in Achteln. 0 1 2 sind die Töne des Griffs von unten nach oben, o die oberen beiden, x alle drei, r alle drei gerollt, n der Nachbarton neben dem kleinen Finger, - hält weiter, ein Punkt ist Pause.
export const TEX = [
  { n: 'Harfe', L: 'x-------', R: '01210121' },
  { n: 'Alberti-Bass', L: '02120212', R: 'x-------' },
  { n: 'Welle', L: '012.....', R: '...01210' },
  { n: 'Spiegel', L: '0n012101', R: '2n210121' },
  { n: 'Umspielt', L: 'x-------', R: '2n210121' },
  { n: 'Bogen', L: 'x---x---', R: '012n2101' },
  { n: 'Laufender Bass', L: '0n012101', R: 'x---x---' },
  { n: 'Parallel', L: '01210121', R: '01210121' },
  { n: 'Choral', L: 'x---x---', R: 'x---x---' },
  { n: 'Wechselschlag', L: 'x-..x-..', R: '..x-..x-' },
  { n: 'Puls', L: 'x-------', R: 'x-x-x-x-' },
  { n: 'Um-pa', L: '0-o-0-o-', R: 'x---x---' },
  { n: 'Links gerollt', L: 'r-------', R: '2-1-0-1-' },
  { n: 'Gerollt', L: 'r---r---', R: 'r---r---' },
]
/** Die Anschläge eines Musters: at = Schlag im Takt, q = Länge in Schlägen, vs = welche Töne des Griffs, late = so viel später kommt jeder nächste. */
export const beats = t => [...t].flatMap((c, i) => (c === '-' || c === '.' ? [] : [{ at: i / 2, q: (/^-*/.exec(t.slice(i + 1))[0].length + 1) / 2, vs: { x: [0, 1, 2], r: [0, 1, 2], o: [1, 2], n: [3] }[c] || [+c], late: c === 'r' ? ROLL : 0 }]))
/** Einzeltöne, Akkorde oder beides? */
export const sort = t => (/[012n]/.test(t) ? (/[xor]/.test(t) ? 'mix' : 'note') : 'chord')
// Was sich oben im Spieler wählen lässt. Auto: erst links, dann rechts, dann beide, und wackelt es, nimmt die App eine Hand ab.
export const HANDS = [['auto', 'Auto'], ['L', 'Links'], ['B', 'Beide'], ['R', 'Rechts']]
export const KINDS = [['note', 'Einzeltöne'], ['chord', 'Akkorde'], ['mix', 'Gemischt']]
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
export function createStream({ size = 'M', hand, kind, rnd = Math.random } = {}) {
  const known = (list, x, other) => (list.some(([k]) => k === x) ? x : other), wish = { hand: known(HANDS, hand, 'auto'), kind: known(KINDS, kind, 'mix') }
  const all = KEYS.flatMap((_, k) => PROGS.flatMap((_, p) => lay(k, p).flatMap(c => c.p)))
  // lo: links bleiben ein paar Tasten frei, dort stehen Akkorde und Schilder
  const song = { title: 'Endlos', by: '', bpm: BPM, meter: 4, beat: Q, pick: 0, hands: ['R', 'L'], notes: [], bars: [], chords: [], sections: [], pos: { R: [], L: [] }, end: 0, lo: Math.min(...all) - 8, hi: Math.max(...all) + 12 }
  const rounds = []
  const id = r => [r.key, r.prog, r.tex].join(), app = (r, h) => r.role !== 'B' && r.role !== h
  const goal = () => (wish.hand === 'auto' ? 'B' : wish.hand) // so soll es am Ende gespielt werden
  /** Muster, die zu den gewünschten Tönen passen. Mit nur einer Hand zählt, was sie selbst spielt. */
  const fits = () => [...TEX.keys()].filter(i => wish.kind === 'mix' || ['L', 'R'].every(h => goal() !== 'B' && goal() !== h || sort(TEX[i][h]) === wish.kind))
  const cast = sits => (sits || wish.hand !== 'auto' ? { role: goal(), queue: [] } : { role: 'L', queue: ['R'] })
  /** Die drei Töne des Griffs und als vierter der Nachbarton: rechts unter dem obersten, links über dem untersten. Den nimmt immer Finger 4. */
  const grip = (c, h, key) => {
    let n = h === 'R' ? c.p[2] : c.p[0]
    do n += h === 'R' ? -1 : 1; while (!SCALE.includes((n - KEYS[key].root + 120) % 12))
    return [...c.p, n].map((p, v) => ({ h, p: p + (h === 'R' ? 12 : 0), f: GRIP[h][c.inv][v] ?? 4 }))
  }

  function add(r) {
    const a = song.bars.length * BAR, prev = rounds.at(-1), k = KEYS[r.key], tex = TEX[r.tex], shapes = lay(r.key, r.prog), fresh = []
    Object.assign(r, { a, b: a + 4 * BAR, first: song.notes.length, bar: song.bars.length, pos: { L: song.pos.L.length, R: song.pos.R.length } })
    shapes.forEach((c, i) => {
      const s = a + i * BAR, [d, min] = PROGS[r.prog][i], root = (k.root + d) % 12
      song.bars.push(s); song.chords.push({ p: root, acc: isBlack(root) ? k.acc : 0, min })
      for (const h of song.hands) {
        // ring: so lange klingt der Ton, wenn die App ihn spielt. Einzeltöne klingen bis zum Taktende, als läge das Pedal, nur der Nachbarton nicht, der riebe sich.
        const g = grip(c, h, r.key)
        for (const { at, q, vs, late } of beats(tex[h])) for (const v of vs) { const e = s + (at + q * 0.95) * Q, on = s + at * Q, roll = late && (v ? fresh.at(-1).roll : { s: on, z: on + 2 * late, up: true }); fresh.push({ ...g[v], ...(roll && { roll, g: on }), bar: i, s: on + v * late, e, q, acc: isBlack(g[v].p) ? k.acc : 0, app: app(r, h), ring: vs.length > 1 || v === 3 ? e : s + 0.97 * BAR }) }
      }
    })
    fresh.sort((x, y) => x.s - y.s || x.p - y.p).forEach((n, i) => { n.i = r.first + i })
    song.notes.push(...fresh)
    // Eine Lage je Akkord, auch wo er gebrochen kommt. Lief die Hand schon, zählt der Akkord davor mit, dann hat auch der Übergang einen Namen.
    for (const h of song.hands) {
      const on = prev && app(prev, h) === app(r, h) ? 1 : 0, four = tex[h].includes('n')
      const ns = [...(on ? [lay(prev.key, prev.prog)[3]] : []), ...shapes].flatMap((c, i) => grip(c, h, i < on ? prev.key : r.key).filter((_, v) => v < 3 || four).sort((x, y) => x.p - y.p).map(n => ({ ...n, bar: i - on, s: a + (i - on) * BAR, e: a + (i - on + 1) * BAR - 0.01 })))
      for (const p of positions(ns, ns.map(n => n.f), h, size)) {
        const bars = new Set(p.idx.map(i => ns[i].bar)), mine = fresh.filter(n => n.h === h && bars.has(n.bar)), s = mine[0]?.s
        if (!mine.length) continue
        const at = song.pos[h].push({ ...p, h, app: app(r, h), notes: mine.map(n => n.i), s, e: Math.max(...mine.map(n => n.e)), move: bars.has(-1) ? null : p.move }) - 1
        for (const n of mine) Object.assign(n, { pos: at, head: (n.g ?? n.s) - s < 0.031 })
      }
    }
    song.sections.push({ a, b: r.b, from: r.bar, to: r.bar + 3 }); song.end = r.b
    rounds.push(r)
    return r
  }

  /** Wie viele Sekunden die Akkordfolge schon läuft. Beim Warten und nach Pausen ist die Übezeit länger als die Musik. */
  const age = (r, used) => { let n = 0; while (rounds.at(-1 - n)?.prog === r.prog) n++; return Math.max(4 * BAR * n / stream.top, used - r.since) }

  /** Neue Schleife. Etwa jede Minute kommen andere Akkorde, dazwischen ein anderes Muster oder die Nachbartonart.
   *  Nur was schon lange gleich ist, ändert sich zusammen mit den Akkorden. Verstolpertes kommt einmal gleich nach der nächsten Schleife wieder.
   *  sits: gleich wie gewünscht, ohne erst jede Hand allein. step: 1 = lief glatt, wieder etwas schneller, -1 = hakte, etwas langsamer. */
  function open(r, sits, step, used) {
    const loops = rounds.filter((q, i) => q.loop !== rounds[i - 1]?.loop), p = loops.at(-2), can = pivot(r.prog), x = { key: r.key, prog: r.prog, tex: r.tex }
    const same = d => { let n = 0; while (loops.at(-1 - n)?.[d] === r[d]) n++; return n }
    // Was am längsten nicht dran war, mit etwas Zufall. Einzeltöne und Akkorde wechseln sich eher ab, und neue Muster mit Finger 4 kommen früh, der hat sonst nichts zu tun.
    const own = i => TEX[i][goal() === 'L' ? 'L' : 'R'], nice = i => 0.7 * own(i).includes('n') + 0.8 * (sort(own(i)) !== sort(own(r.tex)))
    const pick = (d, list) => {
      const cost = v => { const i = loops.findLastIndex(q => q[d] === v); return (i < 0 ? rnd() - 9 : i + 3 * rnd()) - (d === 'tex' && nice(v)) }
      if (list.length) x[d] = list.map(v => [cost(v), v]).reduce((a, b) => (b[0] < a[0] ? b : a))[1]
    }
    const keys = [r.key - 1, r.key + 1].filter(k => KEYS[k]), texs = fits().filter(i => i !== r.tex), progs = [...PROGS.keys()].filter(i => i !== r.prog)
    const again = !!p && !r.again && !r.asked && loops.at(-1).step < 1 && id(p) !== id(r) && loops.filter(q => id(q) === id(p)).length === 1 && fits().includes(p.tex) && (p.key === r.key || can)
    if (again) Object.assign(x, { key: p.key, prog: p.prog, tex: p.tex })
    else if (age(r, used) < SOON && (texs.length || can)) { if (can && (same('key') > 3 || !texs.length)) pick('key', keys); else pick('tex', texs) }
    else { pick('prog', progs); if (same('tex') > 2) pick('tex', texs); else if (can && same('key') > 3) pick('key', keys) }
    return add({ ...x, loop: r.loop + 1, again, since: x.prog === r.prog ? r.since : used, step, both: 0, bad: 0, ...cast(sits) })
  }

  /** Hängt die nächste Runde an, sobald die Vorschau sie bei t braucht. score(a) gibt die Trefferquote seit a: { acc, L, R }. used: Übezeit bisher in Sekunden. */
  function next(t, score, used = 0) {
    const r = rounds.at(-1), p = rounds.at(-2)
    if (!r) return add({ key: 1, prog: 0, tex: fits()[0], since: 0, loop: 1, step: 0, both: 0, bad: 0, ...cast(false) })
    if (t < song.end - LEAD) return null
    // Entschieden wird vor dem Ende der Runde. Der Rest zählt bei der nächsten mit, wenn dieselben Hände weiterspielen.
    const { acc, L, R } = score(p?.loop === r.loop && p.role === r.role ? r.a - LEAD : r.a)
    const aim = r.role === goal(), good = !r.fell && acc >= GOOD, poor = !!r.fell || acc < POOR, both = r.both + aim, bad = r.bad + poor
    const long = age(r, used) > MINUTE
    if (bad > (long ? 1 : 2)) return open(r, false, -1, used) // es hakt immer wieder, also erst etwas anderes
    if (aim && !poor && (long || both > 1 && good || both > 2)) return open(r, good, good && !bad ? 1 : 0, used)
    // Wackelt es mit beiden Händen, übernimmt die App für eine Runde die sicherere Hand. Wer die Hände selbst gewählt hat, behält sie.
    const role = !aim ? (poor ? r.role : r.queue[0] || 'B') : !poor || wish.hand !== 'auto' ? goal() : L < R ? 'L' : 'R'
    return add({ ...r, fell: false, up: false, down: false, step: 0, both, bad, role, queue: aim || poor ? r.queue : r.queue.slice(1) })
  }

  /** Nimmt alle Runden zurück, die nach x beginnen. Gibt die zurück, in der x liegt. */
  function back(x) { while (rounds.at(-1).a > Math.max(0, x) + 0.02) drop(); return rounds.at(-1) }
  function drop() {
    const r = rounds.pop()
    song.notes.length = r.first; song.bars.length = song.chords.length = r.bar; song.sections.pop(); song.end = r.a
    for (const h of song.hands) song.pos[h].length = r.pos[h]
  }
  /** Andere Hände oder andere Töne gewünscht: Die Runde bei x fällt weg und alles danach. An ihrer Stelle beginnt eine neue Schleife. */
  function want(o, x) {
    Object.assign(wish, o)
    const r = back(x), tex = fits().includes(r.tex) ? r.tex : fits()[0]
    drop()
    return add({ key: r.key, prog: r.prog, tex, since: r.since, asked: true, loop: (rounds.at(-1)?.loop ?? 0) + 1, step: 0, both: 0, bad: 0, ...cast(false) })
  }

  const label = (i, names) => { const { p, acc, min } = song.chords[i]; return noteName(p, names, acc) + (min ? 'm' : '') }
  const at = t => rounds.findLast(r => r.a <= t + 0.02) || rounds[0]
  const name = r => `${KEYS[r.key].n}-Dur, ${TEX[r.tex].n}`
  /** Schild am Anfang einer Runde, je Zeile eine Änderung. r.up und r.down setzt der Spieler, wenn sich dort sein Tempo ändert. */
  function sign(r) {
    const p = rounds[rounds.indexOf(r) - 1], other = d => p && p[d] !== r[d]
    return [other('key') && KEYS[r.key].n + '-Dur', other('prog') && 'Andere Akkorde', other('tex') && TEX[r.tex].n, p?.role !== r.role && WHO[r.role], r.up ? 'Schneller' : r.down && 'Langsamer'].filter(Boolean)
  }

  const stream = { song, rounds, wish, want, next, back, at, name, sign, label, top: 0.6 } // top: gewähltes Tempo, schneller wird der Strom von allein nicht
  next()
  return stream
}
