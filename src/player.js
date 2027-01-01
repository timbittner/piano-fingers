// Der Spieler: Fallnoten, Klaviatur mit Hand, Handlagen, Übemodi, Auswertung.
import { isBlack } from './fingering.js'
import { noteName, keyName, moveLabel, barAt, barNo, barName, barSpan } from './music.js'
import { db, save, tone, click, audio, midi, addTime } from './io.js'
import { icon, esc } from './ui.js'
import { HANDS, KINDS } from './stream.js'

export const COL = {
  stage: '#21474e', lane: '#1c3e45', line: '#36626a', text: '#dcebea', felt: '#b5343f',
  R: '#a3d4f7', Rb: '#6db3e6', L: '#ffc27a', Lb: '#f09d4a', ink: '#12292d', wrong: '#ff7b74', off: '#ffe45c', white: '#fbfaf6', black: '#2a2d30',
}
const WIN = 0.22 // so viele Sekunden darf ein Ton im Tempo neben dem Puls liegen
const WHITE = [0, 2, 4, 5, 7, 9, 11]
const whites = p => Math.floor(p / 12) * 7 + WHITE.filter(q => q <= p % 12).length - 1

// Ein gerollter Akkord zählt als Ganzes ab seinem ersten Ton. Jeder seiner Töne darf kommen, solange er rollt.
const from = n => n.roll?.s ?? n.s, upto = n => n.roll?.z ?? n.s
const beside = (n, x) => x - Math.max(from(n), Math.min(upto(n), x)) // so weit liegt die Zeit x daneben
const onsets = ns => ns.map(from).sort((a, b) => a - b).filter((s, i, all) => !i || s - all[i - 1] > 0.031)

/** Tastengeometrie für einen Bereich. x/w je Taste. */
export function geometry(lo, hi, W) {
  const a = whites(lo), n = whites(hi) - a + 1, ww = W / n, keys = []
  for (let p = lo; p <= hi; p++) {
    const b = isBlack(p), x = (whites(p) - a) * ww, bw = ww * 0.6
    const nudge = { 1: -0.08, 3: 0.08, 6: -0.1, 8: 0, 10: 0.1 }[p % 12] || 0
    keys[p] = b ? { p, b, x: x + ww - bw / 2 + nudge * ww, w: bw } : { p, b, x, w: ww }
    keys[p].c = keys[p].x + keys[p].w / 2
  }
  return { lo, hi, ww, keys }
}
export function range(lo, hi, min = 22) {
  while (![0, 5].includes(lo % 12)) lo--
  while (![4, 11].includes(hi % 12)) hi++
  while (whites(hi) - whites(lo) + 1 < min) {
    if (hi < 107 && (hi - 66 < 66 - lo || lo <= 24)) { hi++; while (![4, 11].includes(hi % 12)) hi++ } else { lo--; while (![0, 5].includes(lo % 12)) lo-- }
  }
  return [Math.max(0, lo), Math.min(127, hi)]
}

/** Schläge je Takt und ihr Abstand. Geht der Schlag nicht glatt auf, etwa Viertel im 3/8-Takt, zählen seine Hälften. */
function count(song) {
  let beat = song.beat, per = song.meter * 60 / song.bpm / beat
  while (Math.abs(per - Math.round(per)) > 0.05 * per) { per *= 2; beat /= 2 }
  return { beat, per: Math.round(per) || 4 }
}
/** Alle Schläge des Stücks als [Zeit, Nummer im Takt]. Ein Auftakt zählt als Ende seines Takts, die Eins kommt erst danach. */
export function pulse(song) {
  const { beat, per } = count(song), bars = [...song.bars, song.end], out = []
  if (song.pick) for (let k = Math.floor((bars[1] - bars[0] + 0.05) / beat); k > 0; k--) out.push([bars[1] - k * beat, per - k])
  for (let i = song.pick ? 1 : 0; i < bars.length - 1; i++) for (let x = bars[i], k = 0; x < bars[i + 1] - 0.05; x += beat, k++) out.push([x, k])
  return out
}

const X0 = 46, PAD = 24 // Notenseite: Platz für die Schlüssel, dann Luft bis zur ersten Note
/** Teilt [a, b] in Notenseiten für einen Bildschirm der Breite W, rechts schaut die nächste Seite noch herein.
 *  Umgeblättert wird zwischen Abschnitten, wo die Noten dann zu eng stünden auch zwischen Takten, zur Not zwischen Schlägen.
 *  Alle Seiten liegen hintereinander auf einem Streifen: x = Anfang, w = Breite, k = Pixel je Sekunde, last = letzter Anschlag. */
export function pages(song, a, b, W) {
  const room = W - X0 - PAD - Math.max(34, Math.min(110, W * 0.08))
  const on = onsets(song.notes), wavy = new Set(song.notes.filter(n => n.roll).map(from)), beats = pulse(song).map(q => q[0])
  const inside = (xs, a, b) => xs.filter(x => x > a + 0.05 && x < b - 0.05)
  const first = x => { let i = 0, j = on.length; while (i < j) { const m = (i + j) >> 1; if (on[m] < x) i = m + 1; else j = m } return i }
  const hits = (a, b) => on.slice(first(a - 0.02), first(b - 0.02))
  // So viele Pixel je Sekunde braucht es: 24 für einen Kopf mit Vorzeichen oder Taktstrich. Eine Schlange davor braucht 12 mehr. Verzierungen unter 0,09 s dürfen enger stehen.
  const need = (a, b) => { const ns = hits(a, b); return Math.max(60, 24 / Math.min(1, ...ns.slice(1).map((s, i) => [s - ns[i], s]).filter(g => g[0] > 0.09).map(([g, s]) => (wavy.has(s) ? g * 2 / 3 : g)))) }
  const cut = (a, b) => {
    if ((b - a) * need(a, b) <= room) return [[a, b]]
    const sec = inside(song.sections.map(s => s.a), a, b)
    if (sec.length) return [a, ...sec].flatMap((x, i) => cut(x, sec[i] ?? b))
    const at = [song.bars, beats].map(xs => inside(xs, a, b)).find(xs => xs.length), off = x => Math.abs(x - (a + b) / 2)
    if (!at) return [[a, b]]
    const m = at.reduce((p, q) => (off(q) < off(p) + 0.01 ? q : p))
    return [...cut(a, m), ...cut(m, b)]
  }
  let x = 0
  return cut(a, b).map(([a, b]) => { const k = Math.min(Math.max(170, need(a, b)), room / (b - a)), p = { a, b, x, k, w: (b - a) * k, last: hits(a, b).at(-1) ?? a }; x += p.w; return p })
}

export function openPlayer(root, song, o) {
  const S = db().set
  const st = {
    mode: o.mode || 'warten', hand: o.hand || (song.hands.length > 1 ? 'B' : song.hands[0]), rate: o.rate || 1,
    a: o.a ?? 0, b: o.b ?? song.end, aid: o.aid || S.aid, play: false, repeat: false,
  }
  let t = st.a - 0.8, tv = t, W = 0, H = 0, G = null, kh = 0, dead = false, raf = 0, last = 0
  let tail = 0, groups = [], gi = 0, ev = 0, clicks = [], ci = 0, run = null, flash = [], tags = [], handPos = {}, need = new Set(), used = 0
  const down = new Map(), pointers = new Map()
  let follow = null // [Beschriftung, Funktion] für den Knopf nach geschaffter Übung
  let tap = 0 // letzter Druck auf die Start-Taste am Klavier
  let pick = null // offene Fingerwahl: { i, f, x, y, id, drag }
  let sc = null // Finger beim Spulen: { id, what: 'band' | 'seite' | 'strich', on, p, ... }
  let goal = null, landed = 0, stops = [] // gespulte Stelle, an der es noch nicht weiterging, seit wann, und alle Stellen zum Einrasten
  let slip = 0, fade = 8 // so viele Sekunden hinkt das Bild nach dem Loslassen hinterher, und wie schnell es aufholt
  let pg = [], cam = null // Notenseiten und der Blick auf ihren Streifen
  const flow = o.flow // Endlosmodus: Das Stück wächst beim Spielen, siehe stream.js
  let round = null, done = 0, why = '' // laufende Runde, letzter geprüfter Takt, und warum der Strom steht: 'fell' = auseinandergefallen, 'new' = umgestellt
  let sw = null, swept = false // Finger auf der Taktleiste: { id, x, y, to, knob, on, from, till }, und ob der letzte gewischt hat statt zu tippen
  let touched = 0 // letzter Tastendruck
  let home = null // Auswahl, Modus und Tempo vor „Stelle üben“, solange nur die Stelle gewählt ist
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches

  const seg = (name, key, list) => `<div class="seg" role="group" aria-label="${name}">${list.map(([k, n]) => `<button data-${key}="${k}" class="h${k}">${n}</button>`).join('')}</div>`
  root.innerHTML = `<section class="player" aria-label="Spieler">
    <header>
      <button class="ib" data-p="exit" aria-label="Zurück">${icon('back')}</button>
      <div class="ttl"><b>${esc(o.title || song.title)}</b><span id="pl-sub"></span></div>
      ${flow ? '' : seg('Modus', 'mode', [['hoeren', 'Vorspielen'], ['warten', 'Warten'], ['tempo', 'Im Tempo']]) + (song.hands.length > 1 ? seg('Hände', 'hand', [['L', 'Links'], ['B', 'Beide'], ['R', 'Rechts']]) : `<div class="seg"><span class="one">${song.hands[0] === 'R' ? 'Rechte Hand' : 'Linke Hand'}</span></div>`)}
      <div class="tempo"><button class="ib" data-rate="-1" aria-label="Langsamer">${icon('minus')}</button><output id="pl-rate"></output><button class="ib" data-rate="1" aria-label="Schneller">${icon('plus')}</button></div>
      <button class="tb" data-p="aid" id="pl-aid"></button>
      <button class="tb" data-p="staff" id="pl-staff">Noten</button>
      <div class="run">${flow ? '' : `<button class="ib" data-p="redo" id="pl-redo" aria-label="Von vorn" title="Von vorn (R)">${icon('redo')}</button>`}<button class="go" data-p="play" id="pl-play"></button></div>
    </header>
    ${flow ? `<div class="tune">${seg('Modus', 'mode', [['warten', 'Warten'], ['tempo', 'Im Tempo']])}${seg('Hände', 'hand', HANDS)}${seg('Töne', 'kind', KINDS)}</div>` : '<nav class="secs" aria-label="Takte" id="pl-secs"></nav>'}
    <canvas id="pl-notes" height="0" aria-label="Notenseite. Wischen blättert, Antippen setzt den roten Strich."></canvas>
    <div class="stage"><canvas id="pl-stage" aria-label="Fallende Noten über der Klaviatur"></canvas><p class="hint" id="pl-hint" aria-live="polite"></p><div class="pick" id="pl-pick" role="group" aria-label="Finger wählen" hidden></div></div>
    <div id="pl-res"></div>
  </section>`
  const $ = i => root.querySelector('#' + i)
  const cv = $('pl-stage'), cx = cv.getContext('2d'), nv = $('pl-notes'), nx = nv.getContext('2d')
  const mine = n => !n.app && (st.hand === 'B' || n.h === st.hand)
  const inLoop = n => from(n) >= st.a - 0.02 && from(n) < st.b - 0.02
  const since = () => (goal != null || sc?.on ? st.a : run?.from ?? st.a) // davor wird nicht gewertet
  const due = n => from(n) >= since() - 0.02 && from(n) < st.b - 0.02

  function layout() {
    const box = cv.parentElement.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1)
    if (W !== box.width) { W = box.width; row(); ui() }
    H = box.height
    cv.width = W * d; cv.height = H * d; cv.style.width = W + 'px'; cv.style.height = H + 'px'
    cx.setTransform(d, 0, 0, d, 0, 0)
    const [lo, hi] = range(song.lo - 1, song.hi + 1, W < 600 ? 10 : 22)
    G = geometry(lo, hi, W)
    kh = Math.min(H * 0.34, Math.max(90, G.ww * 3.6), 190)
    const nh = S.staff ? (innerHeight < 560 ? 120 : 150) : 0
    nv.style.display = nh ? 'block' : 'none'
    if (nh) { nv.width = W * d; nv.height = nh * d; nv.style.height = nh + 'px'; nx.setTransform(d, 0, 0, d, 0, 0) }
    paper(); cam = null; draw()
  }

  // ---- Ablauf ----
  /** Eigene Töne, die zusammen kommen, sind ein Griff, gerollte Akkorde auch. */
  function bunch(ns) { for (const n of ns) if (mine(n)) { const g = groups.findLast(g => g.s < from(n) + 0.01); if (g && from(n) - g.s <= 0.031) g.notes.push(n); else groups.push({ s: n.s, notes: [n], got: new Set(), err: 0, at: 0, lat: 0 }) } }
  function reset() {
    closePick(); sc = goal = null; slip = 0
    groups = []; bunch(song.notes.filter(inLoop))
    gi = 0; ev = song.notes.findIndex(inLoop); if (ev < 0) ev = song.notes.length
    // Spulen rastet auf Anschlägen ein, höchstens bis zum letzten eigenen
    const end = groups.at(-1)?.s ?? st.b
    stops = onsets(song.notes.filter(n => inLoop(n) && from(n) < end + 0.01))
    if (!stops.length) stops = [st.a]
    t = st.mode === 'tempo' ? metronome(st.a) - 0.15 * st.rate : st.a - 0.5
    // Warten endet erst, wenn der letzte Ton ausgeklungen ist. In der Schleife zählt das Abschnittsende.
    const out = Math.max(st.a, ...song.notes.filter(inLoop).map(n => n.e))
    tail = st.repeat ? Math.min(out, st.b) : out + 0.3
    run = { hit: new Map(), extra: [], miss: new Set(), why: new Map(), from: st.a, cut: false }
    for (const g of groups) g.at = 0
    flash = []; tags = []; down.clear()
    refreshNeed(); paper()
  }
  /** Schläge ab x, davor der Einzähler: ein Takt, mindestens drei Klicks und zwei ganze Schläge lang. Gibt den ersten Schlag zurück.
   *  Er beginnt mit der Eins, auch vor einem Auftakt. Nur wer mitten in einen Takt spult, muss darauf nicht warten. */
  function metronome(x) {
    const { beat, per } = count(song), all = pulse(song), least = Math.max(3, per, 2 * song.beat / beat)
    let [b, i] = all.findLast(q => q[0] < x + 0.01) || all[0] || [x, 0]
    for (; b > x + 0.01; b -= beat) i = (i || per) - 1 // Auftakt kürzer als ein Schlag
    const skip = x - b < 0.01 ? 1 : 0, one = skip && !i || x < st.a + 0.01, m = i ? per : Math.max(3, per)
    clicks = all.filter(q => q[0] > x - 0.01 && q[0] < st.b - 0.02).map(([q, k]) => [q, k === 0])
    for (let k = skip; k < least + skip || one && !clicks[0][1]; k++) clicks.unshift([b - k * beat, (i - k) % m === 0])
    ci = 0
    return clicks[0][0]
  }
  const wait = g => g.notes.filter(n => !flow && (goal != null || sc?.on) || !g.got.has(n.p)).map(n => n.p)
  function refreshNeed() { need = new Set((st.mode === 'warten' || flow && goal != null) && groups[gi] ? wait(groups[gi]) : []) }
  function start() {
    if (st.play) return
    audio(); $('pl-res').innerHTML = ''
    if (goal != null) resume(); else if (!run || run.done) reset()
    st.play = run.on = true; last = 0; ui()
  }
  const toggle = () => { if (st.play) pause(); else if (run?.done && goal == null) again(); else start() }
  function pause() { if (flow) { why = ''; halt(here()); return } st.play = false; ui() }
  function again() { run = null; pause(); reset(); tv = t; start() }
  function redo() { if (run?.on && !flow) again() } // auch mitten im Durchlauf, der angefangene zählt nicht
  function log() { if (used > 1) { addTime(used); used = 0 } }
  const pace = x => { st.rate = Math.max(0.3, Math.min(1.5, +x.toFixed(2))) }
  const bpm = () => Math.round(st.rate * 100) // nur im Endlosmodus, dort sind 100 % Tempo 100

  function step(dt) {
    // Wer beim Warten aufsteht, übt nicht: Eine halbe Minute nach dem letzten Tastendruck zählt die Zeit nicht mehr
    if (st.mode !== 'warten' || !groups[gi]?.at || performance.now() - Math.max(groups[gi].at, touched) < 30000) used += dt
    const prev = t
    let nt = t + dt * st.rate
    if (st.mode === 'warten') {
      const g = groups[gi]
      if (g && nt >= g.s) { nt = Math.max(t, g.s); if (!g.at) g.at = performance.now() }
    }
    t = nt
    while (ci < clicks.length && clicks[ci][0] <= t + 0.03 * st.rate) {
      if ((st.mode === 'tempo' && (S.met || clicks[ci][0] < run.from)) && clicks[ci][0] >= prev - 0.1) click(clicks[ci][1], Math.max(0, (clicks[ci][0] - t) / st.rate))
      ci++
    }
    while (ev < song.notes.length && song.notes[ev].s <= t + 0.03 * st.rate) {
      const n = song.notes[ev++], late = Math.max(0, t - n.s)
      if (from(n) >= st.b - 0.02) { ev = song.notes.length; break }
      // Wer beim Warten vorausspielt, lässt t springen. Was bis dahin verklungen wäre, bleibt stumm, sonst käme alles auf einmal.
      if (late > 0.15 && n.e <= t) continue
      if (st.mode === 'hoeren' || (!mine(n) && song.hands.length > 1)) tone(n.p, Math.max(0.08, ((n.ring ?? n.e) - n.s - late) / st.rate), st.mode === 'hoeren' ? 0.7 : 0.4, Math.max(0, (n.s - t) / st.rate))
    }
    if (st.mode === 'tempo') for (const g of groups) { if (g.s > t - 0.25 * st.rate) break; if (!g.skip) for (const n of g.notes) if (upto(n) <= t - 0.25 * st.rate && !run.hit.has(n.i) && !run.miss.has(n.i)) run.miss.add(n.i) }
    if (flow) { stream(); return }
    const over = st.mode === 'warten' ? gi >= groups.length && t >= tail : t >= st.b + 0.3
    if (over) finish()
  }

  // ---- Endlosmodus ----
  /** Trefferquote der eigenen Töne seit a, zusammen (B) und je Hand. Richtige Taste zur falschen Zeit zählt halb, falsche Tasten ziehen ab.
   *  Beim Warten zählt ein Griff mit Fehlgriff gar nicht, je Hand nur für die, die danebenlag, und einer nach mehr als zwei Sekunden Suchen halb. */
  function score(a) {
    const sum = { B: [0, 0], L: [0, 0], R: [0, 0] }, slips = new Set(run.extra.filter(e => e.h).flatMap(e => ['B' + e.t, e.h + e.t]))
    for (const g of groups) if (g.s > a - 0.02) for (const n of g.notes) if (run.hit.has(n.i) || run.miss.has(n.i)) for (const k of ['B', n.h]) {
      sum[k][0] += !run.hit.has(n.i) ? (run.why.has(n.i) ? 0.5 : 0) : slips.has(k + g.s) ? 0 : g.lat > 2000 ? 0.5 : 1; sum[k][1]++
    }
    sum.B[1] += run.extra.filter(e => e.k === 'wrong' && e.t > a - 0.02).length / 2
    const [acc, L, R] = ['B', 'L', 'R'].map(k => sum[k][0] / sum[k][1])
    return { acc, L, R }
  }
  /** Hängt die nächste Runde an, sobald die Vorschau sie braucht. */
  function grow() {
    const end = song.end, more = flow.next(t, score, used)
    if (!more) return
    if (st.mode === 'tempo') Object.assign(more, { up: more.step > 0 && st.rate < flow.top, down: more.step < 0 })
    st.b = song.end; bunch(song.notes.slice(more.first)); refreshNeed(); paper(); log()
    clicks.push(...pulse(song).filter(q => q[0] > end - 0.02).map(([q, k]) => [q, k === 0]))
  }
  /** Läuft mit jedem Bild mit: Rundenwechsel, und nach jedem Takt die Frage, ob er auseinanderfiel. */
  function stream() {
    const r = flow.at(t), i = barAt(song, t - 0.12)
    if (r !== round) { round = r; if (r.up) pace(Math.min(flow.top, st.rate + 0.05)); if (r.down) pace(st.rate - 0.05); ui() }
    if (i > done) {
      done = i
      // Hat ein Takt weniger als vier Anschläge, zählt der davor mit. Ein verpasster Griff allein hält nichts an.
      const n = groups.filter(g => g.s > song.bars[i - 1] - 0.02 && g.s < song.bars[i] - 0.02).length, k = i - (n < 4 ? 2 : 1)
      if (st.mode === 'tempo' && k >= barAt(song, run.from) && score(song.bars[k]).acc < 0.15) { halt(song.bars[i - 1], true); return }
    }
    grow()
  }
  /** Hält am ersten eigenen Griff ab x an. Liegt er, geht es ohne Einzähler weiter, siehe press(). Runden, die erst danach kämen, werden neu gewählt. */
  function halt(x, bad = false) {
    round = flow.back(x); done = barAt(song, x)
    if (bad) { why = 'fell'; round.fell = true; pace(Math.round(st.rate * 18) / 20) } // etwa ein Zehntel langsamer
    st.play = false; st.b = song.end; groups = groups.filter(g => g.s < st.b - 0.02); log()
    for (const m of [run.hit, run.miss, run.why]) for (const i of m.keys()) if (!(song.notes[i]?.s < x - 0.02)) m.delete(i)
    run.extra = run.extra.filter(e => e.t < x - 0.02)
    const g = groups.find(g => g.s > x - 0.02)
    g.got.clear(); goal = g.s; place(goal); slip = tv - t; fade = 8; paper(); grow(); ui()
  }
  /** Wo er stehen bleibt: am Anfang des Takts, beim Warten am nächsten Griff. Steht er schon, dann genau dort. */
  const here = () => goal ?? (st.mode === 'warten' ? groups[gi]?.s : null) ?? song.bars[barAt(song, Math.max(t, run.from))]
  /** Oben umgestellt. Danach steht der Strom, denn eine Hand war gerade am iPad. Andere Hände oder Töne beginnen dort eine neue Schleife. */
  function tune({ mode, hand, kind }) {
    if (mode === st.mode || hand === flow.wish.hand || kind === flow.wish.kind) return
    let x = here()
    if (mode) { // Warten und Tempo werden getrennt bewertet, und ein Anhalten von vorhin ist vergessen
      st.mode = mode; flow.at(x).fell = false; run.extra = []
      for (const m of [run.hit, run.miss, run.why]) m.clear()
    } else {
      const r = flow.want(hand ? { hand } : { kind }, x)
      x = r.a; groups = groups.filter(g => g.s < x - 0.02); bunch(song.notes.slice(r.first)); pg.key = ''
    }
    why = 'new'; halt(song.bars[barAt(song, x)]); keep()
  }
  const keep = () => o.onSet?.({ mode: st.mode, ...flow.wish, rate: flow.top })
  /** Steht der Strom, sagt er, wie es weitergeht. */
  function idle() {
    const wait = st.mode === 'warten', { acc } = score(0), first = `Spiel den ersten ${groups[gi]?.notes.length > 1 ? 'Griff' : 'Ton'}`
    if (!run.on) return wait ? `${first}. Die App wartet auf jeden Ton.` : `${first} oder tippe auf Start. Nimmst du die Hände weg, wartet die App.`
    return (why === 'fell' ? 'Angehalten. ' : why || !(acc >= 0) ? '' : `Pause. Bisher ${pct(acc)} ${wait ? 'auf Anhieb gefunden' : 'getroffen'}. `) + (wait ? 'Spiel einfach weiter, die App wartet auf jeden Ton.' : `${first}, dann geht es mit Tempo ${bpm()} weiter.`)
  }

  function press(p, vel = 0.7) {
    if (dead) return
    closePick()
    down.set(p, touched = performance.now())
    if (S.remote && p === S.remote) {
      // Einmal drücken: Start und Pause. Zweimal schnell: von vorn.
      const now = performance.now(), twice = now - tap < 400
      down.delete(p); tap = twice ? 0 : now
      if (twice) redo(); else toggle()
      return
    }
    if (flow && goal != null && st.mode === 'warten') start() // hier wartet die App ohnehin auf jeden Griff
    if (flow && goal != null) { // der Strom steht: Liegt der erste Griff, läuft er sofort weiter
      const x = goal, ok = groups[gi].notes.some(n => n.p === p)
      flash.push({ p, ok, at: performance.now() })
      if (ok) { groups[gi].got.add(p); refreshNeed() }
      if (need.size) return
      start(); t = x; slip = tv - t; ci = clicks.findIndex(q => q[0] > x - 0.02)
      for (const n of groups[gi].notes) run.hit.set(n.i, 0)
      return
    }
    if (!st.play || sc?.on || st.mode === 'hoeren' || goal != null && st.mode === 'tempo') return
    if (goal != null) resume()
    if (st.mode === 'warten') {
      const g = groups[gi]
      if (!g) return
      if (need.has(p)) {
        g.got.add(p); flash.push({ p, ok: true, at: performance.now() })
        if (g.notes.every(n => g.got.has(n.p))) {
          // Das Rollen selbst ist kein Zögern
          g.lat = g.cold ? NaN : g.at ? Math.max(0, performance.now() - g.at - Math.max(...g.notes.map(n => upto(n) - g.s)) * 1000) : 0
          for (const n of g.notes) run.hit.set(n.i, 0)
          t = Math.max(t, g.s); gi++
        }
        refreshNeed()
      } else if (!g.got.has(p) && !along(p)) {
        const { h } = g.notes.reduce((a, n) => (Math.abs(n.p - p) < Math.abs(a.p - p) ? n : a)) // so nah wie möglich, also vermutlich diese Hand
        g.err++; run.extra.push({ p, t: g.s, h }); flash.push({ p, ok: false, at: performance.now() })
      }
      return
    }
    let best = null
    const win = WIN * st.rate
    for (const g of groups) { if (g.s > t + win) break; if (g.s < run.from - 0.02) continue; for (const n of g.notes) if (n.p === p && Math.abs(beside(n, t)) <= win && !run.hit.has(n.i) && (!best || Math.abs(beside(n, t)) < Math.abs(beside(best, t)))) best = n }
    if (!best && along(p)) return
    // Wer über das Ende der Auswahl hinaus richtig weiterspielt, macht keinen Fehler
    if (!best && song.notes.some(n => n.p === p && mine(n) && n.s > st.b - 0.02 && Math.abs(n.s - t) <= win)) return
    if (best) { run.hit.set(best.i, beside(best, t) / st.rate); run.miss.delete(best.i); run.why.delete(best.i); flash.push({ p, ok: true, at: performance.now() }) } else if (t > run.from - 0.3) {
      const [k, d] = blame(p), at = performance.now()
      run.extra.push({ p, t, k }); flash.push({ p, ok: false, off: k === 'off', at })
      tags.push({ p, at, off: k === 'off', l: k === 'off' ? offBy(d) : k === 'twice' ? 'doppelt' : 'falsche Taste' })
    }
  }
  /** Wer mitspielt, was im Strom gerade die App übernimmt, greift nicht daneben. */
  const along = p => song.notes.some(n => n.app && n.p === p && t > n.s - 0.6 * st.rate && t < n.e + 0.6 * st.rate)
  /** Warum zählt dieser Anschlag nicht? Richtige Taste zur falschen Zeit, doppelt oder falsche Taste. */
  function blame(p) {
    let near = null
    for (const g of groups) if (g.s > run.from - 0.02) for (const n of g.notes) {
      if (n.p !== p) continue
      const d = beside(n, t) / st.rate
      if (run.hit.has(n.i)) { if (Math.abs(d) <= WIN) return ['twice'] } else if (!run.why.has(n.i) && Math.abs(d) < 0.6 && (!near || Math.abs(d) < Math.abs(near.d))) near = { i: n.i, d }
    }
    if (!near) return ['wrong']
    run.why.set(near.i, near.d)
    return ['off', near.d]
  }
  const offBy = d => `${Math.round(Math.abs(d) * 1000)} ms zu ${d > 0 ? 'spät' : 'früh'}`
  /** Alle Fehler eines Durchlaufs im Tempo als Sätze: erst die Ursache, dann Takt für Takt. */
  function reasons() {
    const list = [], name = n => noteName(n.p, S.names, n.acc), wrong = e => keyName(song, e.p, S.names), left = run.extra.filter(e => e.k === 'wrong')
    for (const i of [...run.miss].sort((a, b) => a - b)) {
      const n = song.notes[i], d = run.why.get(i)
      if (d != null) { list.push([n.s, `${name(n)} ${offBy(d)}`]); continue }
      const k = left.reduce((b, e, j) => Math.abs(e.t - n.s) < 0.4 * st.rate && (b < 0 || Math.abs(e.t - n.s) < Math.abs(left[b].t - n.s)) ? j : b, -1)
      list.push([n.s, k < 0 ? `${name(n)} nicht gespielt` : `${wrong(left.splice(k, 1)[0])} statt ${name(n)}`])
    }
    for (const e of left) list.push([e.t, `${wrong(e)} zu viel`])
    for (const e of run.extra) if (e.k === 'twice') list.push([e.t, `${wrong(e)} doppelt`])
    const out = [], ds = [...run.why].filter(([i]) => run.miss.has(i)).map(x => x[1])
    for (const [w, a] of [['spät', ds.filter(d => d > 0)], ['früh', ds.filter(d => d < 0)]]) if (a.length) out.push(`${a.length === 1 ? 'Ein Ton war richtig, kam aber' : a.length + ' Töne waren richtig, kamen aber'} zu ${w}. Erlaubt sind ${WIN * 1000} ms neben dem Puls.`)
    const bars = new Map()
    for (const [s, l] of list.sort((a, b) => a[0] - b[0])) { const b = barAt(song, Math.max(st.a, s)); bars.set(b, [...(bars.get(b) || []), l]) }
    const top = [...bars].sort((a, b) => b[1].length - a[1].length).slice(0, 3).sort((a, b) => a[0] - b[0])
    for (const [b, l] of top) out.push(`${barName(song, b)}: ${l.slice(0, 4).join(', ')}${l.length > 4 ? ` und ${l.length - 4} weitere` : ''}.`)
    if (bars.size > 3) out.push(`Dazu Fehler in ${bars.size - 3} weiteren ${bars.size === 4 ? 'Takt' : 'Takten'}.`)
    return out
  }
  function release(p) {
    down.delete(p)
    if (flow && goal != null && groups[gi].got.delete(p)) refreshNeed() // der Griff muss liegen, sonst startet jedes Suchen den Strom
  }

  // ---- Auswertung ----
  function finish() {
    st.play = false; run.done = true
    log()
    if (st.mode === 'hoeren') { ui(); if (st.repeat) again(); return }
    const did = groups.filter(g => !g.skip)
    /** Trefferquote von a bis b. Wo diese Hand nichts zu spielen hat, gibt es auch nichts zu verfehlen. */
    const part = (a, b) => {
      const inside = x => x > a - 0.02 && x < b - 0.02, gs = did.filter(g => inside(g.s)), ns = gs.flatMap(g => g.notes)
      if (!ns.length) return 1
      if (st.mode === 'warten') return gs.filter(g => !g.err).length / gs.length
      return ns.filter(n => run.hit.has(n.i)).length / (ns.length + run.extra.filter(e => inside(Math.max(st.a, Math.min(st.b - 0.03, e.t)))).length / 2)
    }
    const acc = part(st.a, st.b)
    // Fehler und Zögern je Takt
    const byBar = {}, add = (s, v) => { const b = barAt(song, s); byBar[b] = (byBar[b] || 0) + v }
    if (st.mode === 'warten') groups.forEach(g => { if (g.err) add(g.s, g.err) })
    else { for (const i of run.miss) add(song.notes[i].s, 1); for (const e of run.extra) add(Math.max(st.a, e.t), 0.5) }
    const worst = Object.entries(byBar).sort((a, b) => b[1] - a[1])[0]
    // Wie viel später kommen die Töne, an denen die Hand umgreift?
    const val = g => (st.mode === 'warten' ? g.lat / 1000 : Math.max(...g.notes.map(n => run.hit.get(n.i) ?? NaN)))
    const heads = [], rest = []
    did.slice(1).forEach(g => { const v = val(g); if (Number.isFinite(v) && v < 6) (g.notes.some(n => n.head && n.pos > 0) ? heads : rest).push(v) })
    const mean = a => a.reduce((x, y) => x + y, 0) / a.length
    const lag = heads.length >= 2 && rest.length >= 3 ? mean(heads) - mean(rest) : 0
    const off = st.mode === 'tempo' && run.hit.size ? mean([...run.hit.values()]) : 0
    const res = { acc, mode: st.mode, hand: st.hand, rate: st.rate, a: st.a, b: st.b, part, cut: run.cut, whole: !run.cut && st.a <= (o.a ?? 0) + 0.01 && st.b >= (o.b ?? song.end) - 0.01 }
    const { note = '', ok = false, next = false, go = null } = o.onResult?.(res) || {}
    if (st.repeat && acc >= 0.9 && !run.cut && st.mode === 'tempo' && st.rate < 1) { st.rate = Math.min(1, +(st.rate + 0.05).toFixed(2)); toast(`${pct(acc)} getroffen. Weiter mit ${Math.round(st.rate * 100)} %.`); again(); return }
    if (st.repeat) { toast(`${pct(acc)} getroffen.`); again(); return }
    const say = []
    if (lag > (st.mode === 'warten' ? 0.35 : 0.05)) say.push(`An den Lagenwechseln kommst du im Schnitt ${Math.round(lag * 1000)} ms später als sonst. Übe dort den Griff, nicht das ganze Stück.`)
    if (Math.abs(off) > 0.05) say.push(off > 0 ? `Du bist insgesamt etwa ${Math.round(off * 1000)} ms hinter dem Puls.` : `Du bist insgesamt etwa ${Math.round(-off * 1000)} ms zu früh.`)
    if (st.mode === 'tempo') say.push(...reasons())
    else if (worst) say.push(`Die meisten Fehler liegen ${barNo(song, +worst[0]) ? 'in' : 'im'} ${barName(song, +worst[0])}.`)
    if (!did.length) say.push('In diesen Takten hat diese Hand Pause.')
    if (!say.length && acc >= 0.95) say.push(st.mode === 'warten' ? (home ? 'Die Stelle sitzt.' : 'Sauber. Jetzt im Tempo.') : st.rate < 1 ? 'Sauber. Du kannst schneller werden.' : 'Sauber gespielt.')
    if (run.cut && o.onResult) say.push('Du hast gespult. Für den Lernstand zählt nur ein Durchlauf am Stück.')
    // Der erste Knopf ist der empfohlene Schritt
    follow = go
    const whole = home && !ok && ['whole', `Wieder ${home.a < 0.01 && home.b > song.end - 0.01 ? 'ganz' : span(home)}`], firm = acc >= 0.9
    const acts = [go && ['next', go[0]], ok && !go && ['exit', 'Fertig'], next && !home && ['tempo', 'Jetzt im Tempo'], firm && whole, whole ? ['again', 'Stelle nochmal'] : worst && ['spot', 'Stelle üben'], whole ? !firm && whole : ['again', 'Nochmal'], (go || !ok) && ['exit', 'Fertig']].filter(Boolean)
    $('pl-res').innerHTML = `<div class="result" role="dialog" aria-label="Ergebnis"><div class="big">${pct(acc)}</div><div><b>${st.mode === 'warten' ? 'ohne Fehlgriff' : 'getroffen'}</b>${say.map(x => `<p>${x}</p>`).join('')}${note ? `<p class="won">${note}</p>` : ''}</div>
      <div class="acts">${acts.map(([k, n], i) => `<button class="${i ? 'tb' : 'go'}" data-p="${k}" data-bar="${worst?.[0] ?? ''}">${n}</button>`).join('')}</div></div>`
    ui()
  }
  const span = ({ a, b }) => `Takt ${barSpan(song, barAt(song, a), barAt(song, b - 0.05), ' bis ')}`
  const pct = x => Math.round(x * 100) + ' %'
  let tt = 0 // läuft, solange eine Meldung steht
  function toast(m) { $('pl-hint').textContent = m; clearTimeout(tt); tt = setTimeout(() => { tt = 0; if (!dead) ui() }, 2600) }

  // ---- Bedienung ----
  function ui() {
    const now = flow ? { mode: st.mode, ...flow.wish } : st, same = (x, y) => Math.abs(x - y) < 0.01
    for (const k of ['mode', 'hand', 'kind']) root.querySelectorAll(`[data-${k}]`).forEach(b => b.setAttribute('aria-pressed', b.dataset[k] === now[k]))
    root.querySelectorAll('[data-sec]').forEach(b => { const q = song.sections[b.dataset.sec] || { a: 0, b: song.end }; b.setAttribute('aria-pressed', same(st.a, q.a) && same(st.b, q.b)) })
    root.querySelector('[data-p=repeat]')?.setAttribute('aria-pressed', st.repeat)
    if (!sw?.on) light(barAt(song, st.a), barAt(song, st.b - 0.05))
    $('pl-rate').textContent = flow ? bpm() + ' bpm' : pct(st.rate)
    $('pl-aid').textContent = 'Hilfe: ' + { voll: 'Hand', lage: 'Lagen', aus: 'aus' }[st.aid]
    $('pl-staff').setAttribute('aria-pressed', !!S.staff)
    $('pl-play').innerHTML = st.play ? icon('pause') + '<span>Pause</span>' : icon('play') + '<span>Start</span>'
    if (!flow) $('pl-redo').style.visibility = run?.on ? '' : 'hidden' // Platz bleibt frei, damit nichts springt
    $('pl-sub').textContent = flow ? flow.name(flow.at(t)) : song.bars.length > 1 ? span(st) : song.by || ''
    hint()
  }
  /** Taktleiste unter dem Kopf: ein Kästchen je Takt, in Abschnitten zusammengefasst. Lange Stücke bekommen zwei oder drei Zeilen, damit jeder Abschnitt breit genug zum Antippen bleibt. */
  function row() {
    const ss = song.sections, n = song.bars.length
    if (flow || ss.length < 2) return
    const room = W - 210, lines = Math.max(1, Math.min(3, Math.ceil(ss.length * 36 / room))), per = Math.ceil(ss.length / lines)
    // Passt nicht in jedes Kästchen eine Nummer, steht eine über dem Abschnitt. Ist auch der zu schmal, nur über jedem zweiten, dritten ...
    const tight = room / per / (n / ss.length) < 26, each = Math.ceil(26 * per / room)
    const boxes = (a, z) => Array.from({ length: z - a + 1 }, (_, j) => `<i>${tight ? '' : barNo(song, a + j) || ''}</i>`).join('')
    const rest = (a, z) => (z < a ? '' : `<span style="flex:${z - a + 1}">${boxes(a, z)}</span>`) // Takte ohne Noten gehören zu keinem Abschnitt
    const parts = ss.map((q, k) => `${rest((ss[k - 1]?.to ?? -1) + 1, q.from - 1)}<button data-sec="${k}" style="flex:${q.to - q.from + 1}" aria-label="Takt ${barSpan(song, q.from, q.to, ' bis ')}">${tight && k % each === 0 ? `<b>${barSpan(song, q.from, q.from)}</b>` : ''}${boxes(q.from, q.to)}</button>`)
    parts[ss.length - 1] += rest(ss.at(-1).to + 1, n - 1)
    $('pl-secs').innerHTML = `<button data-sec="all">Ganz</button><div class="strip${tight ? ' tight' : ''}">${Array.from({ length: lines }, (_, k) => `<div>${parts.slice(k * per, (k + 1) * per).join('')}</div>`).join('')}</div><button data-p="repeat">${icon('loop')} Schleife</button>`
  }
  const cells = () => [...root.querySelectorAll('.strip i')]
  /** Takt a bis z hell, mit Griffen an beiden Enden. Beim ganzen Stück gibt es nichts zu verlängern, also auch keine Griffe. */
  const light = (a, z) => cells().forEach((c, k, all) => { const part = a > 0 || z < all.length - 1; c.className = k < a || k > z ? '' : 'on' + (part && k === a ? ' a' : '') + (part && k === z ? ' z' : '') })
  // Taktleiste: Antippen wählt den Abschnitt, Wischen beliebige Takte. An den roten Griffen lässt sich die Auswahl verlängern und kürzen.
  function sDown(e) {
    if (!e.isPrimary || e.button > 0 || !e.target.closest('.strip')) return
    const xs = cells().map(c => c.getBoundingClientRect()), a = barAt(song, st.a), z = barAt(song, st.b - 0.05), x0 = e.clientX, y0 = e.clientY
    /** Der Takt, dessen Kante oder Mitte (0 = links, 0,5 = Mitte, 1 = rechts) am nächsten liegt. Erst entscheidet die Zeile. */
    const near = (f, x, y) => xs.map(q => Math.abs(q.top + q.bottom - 2 * y) * 1e4 + Math.abs(q.left + f * q.width - x)).reduce((b, d, k, all) => (d < all[b] ? k : b), 0)
    const line = xs[near(0.5, x0, y0)].top, far = (f, q) => (q.top === line ? Math.abs(q.left + f * q.width - x0) : 1e4), l = far(0, xs[a]), r = far(1, xs[z]), right = r <= l, own = Math.min(l, r)
    const wipe = (x, y) => [near(0.5, x0, y0), near(0.5, x, y)].sort((p, q) => p - q)
    // Wer einen Griff über das andere Ende hinauszieht, meint alles vom Griff bis zum Finger
    const pull = (x, y) => {
      const q = xs[right ? z : a], k = near(+right, q.left + right * q.width + x - x0, (q.top + q.bottom) / 2 + y - y0), u = near(0.5, x, y)
      return right ? (k >= a ? [a, k] : [Math.min(u, z), z]) : k <= z ? [k, z] : [a, Math.max(u, a)]
    }
    const grip = own < 12 && (a > 0 || z < xs.length - 1)
    sw = { id: e.pointerId, x: x0, y: y0, to: grip ? pull : wipe, knob: grip && own < 9, on: false }
  }
  function sMove(e) {
    if (sw?.id !== e.pointerId) return
    if (!sw.on) {
      if (Math.hypot(e.clientX - sw.x, e.clientY - sw.y) < (sw.knob ? 3 : 8)) return
      sw.on = true; $('pl-secs').setPointerCapture(e.pointerId); clearTimeout(tt); tt = 0
      if (st.play) pause()
    }
    const q = sw.to(e.clientX, e.clientY);
    [sw.from, sw.till] = q; light(...q); hint()
  }
  function sUp(e) {
    if (sw?.id !== e.pointerId) return
    const q = sw
    sw = null
    swept = q.on || q.knob
    if (!q.on) return
    if (e.type === 'pointercancel') ui(); else { home = null; setLoop(song.bars[q.from], song.bars[q.till + 1] ?? song.end) }
  }
  function hint() {
    if (tt) return
    const bar = barName(song, barAt(song, t)), tip = o.onFinger && !S.dragged ? 'Tipp: Zieh einen Balken nach links oder rechts, um den Finger zu ändern.' : '', here = midi.state === 'bereit'
    const s = sw?.on ? `Takt ${barSpan(song, sw.from, sw.till, ' bis ')}` : sc?.on || goal != null && st.play ? bar : st.play ? '' : flow && (run.on || here) ? idle() : goal != null && !flow ? `Weiter ab ${bar}.` : here ? tip : 'Kein Klavier verbunden. Du kannst die Tasten unten antippen.'
    if ($('pl-hint').textContent !== s) $('pl-hint').textContent = s
  }
  function setLoop(a, b) { if (home && a < home.a + 0.01 && b > home.b - 0.01) home = null; st.a = a; st.b = b; pause(); $('pl-res').innerHTML = ''; run = null; reset(); tv = t; ui() }
  const onClick = e => {
    const b = e.target.closest('button')
    if (!b) return
    const d = b.dataset
    if (d.pf) { const i = pick?.i; closePick(); if (i != null) setFinger(i, +d.pf); return }
    closePick()
    if (swept && b.closest('.strip')) { swept = false; return } // Ende eines Wischers oder ein Tipp auf den Griff, kein neuer Abschnitt
    if (flow && (d.mode || d.hand || d.kind)) { tune(d); return }
    // Ohne Taktleiste gäbe es sonst keinen Weg aus der Stelle heraus
    if (d.mode) { const { a, b } = home && song.sections.length < 2 ? home : st; st.mode = d.mode; setLoop(a, b) }
    if (d.hand) { st.hand = d.hand; setLoop(st.a, st.b) }
    if (d.rate) { pace(st.rate + d.rate * 0.05); if (flow) { flow.top = st.rate; keep() } else if (st.mode === 'tempo' && st.play) { again(); return } ui() }
    if (d.sec) { home = null; if (d.sec === 'all') setLoop(0, song.end); else { const s = song.sections[d.sec]; setLoop(s.a, s.b) } }
    if (d.p === 'play') toggle()
    if (d.p === 'again') again()
    if (d.p === 'redo') redo()
    if (d.p === 'tempo') { st.mode = 'tempo'; st.rate = 1; setLoop(st.a, st.b); start() }
    if (d.p === 'whole') { const { a, b, mode, rate } = home; Object.assign(st, { mode, rate }); setLoop(a, b); start() }
    if (d.p === 'exit') { close(); o.onExit?.() }
    if (d.p === 'next') { close(); o.onExit?.(); follow[1]() }
    if (d.p === 'repeat') { st.repeat = !st.repeat; ui() }
    if (d.p === 'aid') { st.aid = { voll: 'lage', lage: 'aus', aus: 'voll' }[st.aid]; if (!o.aid) { S.aid = st.aid; save() } ui() }
    if (d.p === 'staff') { S.staff = !S.staff; save(); layout(); ui() }
    if (d.p === 'spot') {
      const i = +d.bar, bars = [...song.bars, song.end]
      home ||= { a: st.a, b: st.b, mode: st.mode, rate: st.rate }
      st.mode = 'warten'; st.rate = Math.min(st.rate, 0.75)
      setLoop(bars[Math.max(0, i - 1)], bars[Math.min(bars.length - 1, i + 2)]); start()
      if (home) toast(`Jetzt nur ${span(st)}.`)
    }
  }
  const KEYS = 'awsedftgyhujkolpö'
  const onKey = e => {
    if (e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return
    if (e.type === 'keydown') {
      if (e.repeat) return
      if (e.code === 'Space') { e.preventDefault(); toggle(); return }
      if (e.key.toLowerCase() === 'r') { redo(); return }
      if (e.key === 'Escape' && pick) { closePick(); return }
      if (e.key === 'Escape') { close(); o.onExit?.(); return }
    }
    const i = KEYS.indexOf(e.key.toLowerCase())
    if (i < 0) return
    const base = (flow ? flow.at(t).role : st.hand) === 'L' || song.hi < 62 ? 48 : 60, p = base + i
    if (e.type === 'keydown') { tone(p, 0.5); press(p) } else release(p)
  }
  function hitKey(e) {
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, top = H - kh
    if (y < top) return 0
    const all = Object.values(G.keys)
    return (y < top + kh * 0.62 && all.find(k => k.b && x >= k.x && x <= k.x + k.w) || all.find(k => !k.b && x >= k.x && x <= k.x + k.w))?.p || 0
  }
  const pDown = e => { const p = hitKey(e); if (!p) { grab(e); return } e.preventDefault(); pointers.set(e.pointerId, p); tone(p, 0.6); press(p) }
  const pUp = e => { if (pick?.id === e.pointerId) { drop(e); return } if (sc?.id === e.pointerId) { letGo(e); return } const p = pointers.get(e.pointerId); if (p) { release(p); pointers.delete(e.pointerId) } }

  // ---- Finger ändern: Balken greifen und ziehen, oder antippen und Zahl wählen ----
  const order = h => (h === 'R' ? [1, 2, 3, 4, 5] : [5, 4, 3, 2, 1]) // so, wie die Finger auf den Tasten liegen
  function noteAt(x, y) {
    let best = null, bd = 14
    for (const n of song.notes) {
      const b = bar(n)
      if (!b) continue
      const d = Math.hypot(Math.max(b.x - x, 0, x - b.x - b.w), Math.max(b.y - y, 0, y - b.y - b.h))
      if (d < bd) { bd = d; best = n }
    }
    return best
  }
  function grab(e) {
    if (busy(e)) return
    closePick(); sc = null
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, n = noteAt(x, y)
    if (!n) { if (!flow) hold(e, cv, 'band'); return }
    e.preventDefault()
    if (!o.onFinger) { toast(`${flow ? 'Im Endlosmodus' : 'In den Lektionen'} ist der Fingersatz fest. In deinen Stücken kannst du ihn ändern.`); return }
    if (st.play && st.mode !== 'warten') pause()
    cv.setPointerCapture?.(e.pointerId)
    pick = { i: n.i, f: n.f, x, y, id: e.pointerId, drag: true, moved: false }
    const box = $('pl-pick'), w = 5 * 50 + 6 + (n.mine ? 68 : 0), k = order(n.h).indexOf(n.f)
    box.innerHTML = order(n.h).map(f => `<button data-pf="${f}" class="${f === n.f ? 'cur on' : ''}" aria-label="Finger ${f}">${f}</button>`).join('') + (n.mine ? '<button data-pf="-1" class="auto">Auto</button>' : '')
    box.className = 'pick drag ' + n.h; box.hidden = false
    box.style.left = Math.max(6, Math.min(W - w - 6, x - 28 - k * 50)) + 'px'
    box.style.top = (y > 120 ? y - 108 : y + 44) + 'px'
  }
  function drag(e) {
    if (!pick?.drag || pick.id !== e.pointerId) return
    const n = song.notes[pick.i], ord = order(n.h), k = ord.indexOf(n.f), dx = e.clientX - cv.getBoundingClientRect().left - pick.x
    if (Math.abs(dx) > 10) pick.moved = true
    // Am Bildrand ist weniger Platz, dort reicht ein kürzerer Weg je Finger
    const steps = dx > 0 ? 4 - k : k, room = dx > 0 ? W - pick.x : pick.x, w = Math.max(16, Math.min(44, room / (steps + 0.5)))
    pick.f = ord[Math.max(0, Math.min(4, k + Math.round(dx / w)))]
    for (const b of $('pl-pick').children) b.classList.toggle('on', +b.dataset.pf === pick.f)
  }
  function drop(e) {
    if (!pick.drag) return
    if (e.type === 'pointercancel') { closePick(); return }
    pick.drag = false; pick.id = null
    if (!pick.moved) { $('pl-pick').classList.remove('drag'); return } // nur angetippt: Auswahl bleibt offen
    const { i, f } = pick
    closePick()
    if (f !== song.notes[i].f) setFinger(i, f)
  }
  function closePick() {
    if (!pick) return
    pick = null; $('pl-pick').hidden = true
    if (groups[gi]?.at) groups[gi].at = performance.now() // Umstellen zählt nicht als Zögern
  }
  /** f = -1 stellt den berechneten Finger wieder her. Der Rest der Hand wird neu gerechnet. */
  function setFinger(i, f) {
    const old = song.notes[i]
    if (f === old.f) return
    let s = o.onFinger(i, Math.max(0, f)), text = f < 0 ? `Wieder automatisch: Finger ${s.notes[i].f}.` : `Finger ${f} gespeichert.`
    if (f > 0 && s.notes[i].f !== f) { s = o.onFinger(i, old.mine ? old.f : 0); text = `Finger ${f} geht hier nicht, er wird für einen anderen Ton gebraucht.` }
    song = s
    for (const g of groups) g.notes = g.notes.map(n => song.notes[n.i])
    S.dragged = true; save(); toast(text)
  }

  // ---- Spulen: Hintergrund der Fallnoten schieben, Notenseite wischen oder antippen, roten Strich ziehen ----
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
  const soft = (x, lo, hi) => { const q = clamp(x, lo, hi); return q + (x - q) * 0.3 } // an den Enden zäh statt hart
  /** Zeigt die Zeit x. Gewertet wird erst wieder ab resume(). */
  function place(x) { t = x; gi = groups.findIndex(g => g.s > x - 0.02); if (gi < 0) gi = groups.length; refreshNeed(); hint() }
  /** Rastet auf dem Anschlag ein, der x am nächsten liegt. Läuft das Stück, geht es gleich von dort weiter, sonst mit Start.
   *  was = Stand vor dem Spulen, v = Schwung in Sekunden je Sekunde. */
  function jump(x, [t0, g0], v = 0) {
    const to = stops.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a))
    place(to)
    if (goal == null && Math.abs(to - t0) < 0.02 && gi === g0) { t = t0; slip = tv - t; refreshNeed(); return } // wieder am alten Fleck: nichts passiert
    goal = to; landed = performance.now(); slip = tv - t; fade = v ? clamp(Math.abs(v / slip), 5, 12) : 8
    $('pl-res').innerHTML = ''; refreshNeed(); ui()
  }
  /** Weiter ab der gespulten Stelle. Was davor gespielt ist, bleibt stehen, ab hier wird neu gewertet. */
  function resume() {
    const x = goal, judged = n => run.hit.has(n.i) || run.miss.has(n.i)
    if (x < stops[0] + 0.01 && !flow) reset() // ganz vorn: ein neuer Durchlauf
    else {
      goal = null
      let cut = run.cut
      for (const g of groups) {
        const past = g.s < x - 0.02
        if (past && g.notes.every(judged)) continue
        if (past || g.err || g.notes.some(judged)) cut = true
        Object.assign(g, { got: new Set(), err: 0, at: 0, lat: 0, skip: past, cold: false })
        for (const n of g.notes) for (const m of [run.hit, run.miss, run.why]) m.delete(n.i)
      }
      run.extra = run.extra.filter(e => e.t < x - 0.02)
      Object.assign(run, { from: x, done: false, cut: cut && groups[0]?.s < x - 0.02 })
      if (groups[gi]) groups[gi].cold = true // der Weg der Hand zurück zum Klavier ist kein Zögern
      ev = song.notes.findIndex(n => inLoop(n) && n.s > x - 0.02); if (ev < 0) ev = song.notes.length
      if (st.mode === 'tempo') t = metronome(x) - 0.3 * st.rate
      refreshNeed()
    }
    run.on = true; slip = tv - t; hint()
  }
  const busy = e => pick?.drag || sc && !e.isPrimary // ein neuer erster Finger heißt: der alte ist weg, auch wenn sein Loslassen nie ankam
  // Ein aufgesetzter Finger tut noch nichts. Erst nach acht Pixeln Weg steht das Stück und folgt ihm.
  function hold(e, el, what) {
    if (e.button > 0) return
    e.preventDefault(); el.setPointerCapture?.(e.pointerId)
    const p = what === 'band' ? e.clientY : e.clientX
    sc = { id: e.pointerId, what, on: false, p, at: [e.clientX, e.clientY], log: [[e.timeStamp, p]], was: [t, gi], s: what === 'band' ? t : timeAt(Math.max(X0 + PAD, e.clientX - nv.getBoundingClientRect().left)) }
  }
  function slide(e) {
    if (!sc || sc.id !== e.pointerId) return
    const p = sc.what === 'band' ? e.clientY : e.clientX
    sc.log.push([e.timeStamp, p])
    while (e.timeStamp - sc.log[0][0] > 100) sc.log.shift()
    if (!sc.on) {
      if (Math.abs(p - sc.p) < 8) return
      Object.assign(sc, { on: true, p: sc.p + 8 * Math.sign(p - sc.p), was: [t, gi], t: tv, k: page(), cam, x: lineX() })
      slip = 0; clearTimeout(tt); tt = 0; $('pl-res').innerHTML = ''; refreshNeed(); hint()
    }
    const d = p - sc.p
    if (sc.what === 'band') place(soft(sc.t + d * look / (H - kh), Math.min(sc.t, stops[0]), Math.max(sc.t, stops.at(-1))))
    else if (sc.what === 'seite') cam = soft(sc.cam - d, 0, Math.max(sc.cam, pg[pageAt(stops.at(-1))].x))
    else { const q = pg[sc.k], on = stops.filter(s => s > q.a - 0.02 && s < q.b - 0.02); place(clamp(timeAt(sc.x + d), on[0] ?? q.a, on.at(-1) ?? q.a)) }
  }
  function letGo(e) {
    const q = sc, [ta, pa] = q.log[0], [tz, pz] = q.log.at(-1)
    sc = null
    if (e.type === 'pointercancel' && q.on) [t, gi] = q.was
    refreshNeed(); hint()
    if (e.type === 'pointercancel') return
    const v = e.timeStamp - tz > 80 || tz - ta < 10 ? 0 : (pz - pa) / (tz - ta) * 1000 // Schwung in Pixeln je Sekunde
    if (q.what === 'band') { const s = v * look / (H - kh); if (q.on) jump(t + s / 5, q.was, s); return }
    if (!q.on) { // angetippt: es gilt, was beim Aufsetzen unter dem Finger lag
      if (Math.hypot(e.clientX - q.at[0], e.clientY - q.at[1]) > 12) return
      if (q.s < st.b) jump(q.s, q.was); else edge()
      return
    }
    if (q.what === 'strich') { jump(t, q.was); return }
    const d = pz - q.p + v * 0.3, far = pg[q.k].w * 0.18, k = q.k + (d < -far ? 1 : d > far ? -1 : 0)
    if (k !== q.k && k >= 0 && k <= pageAt(stops.at(-1))) jump(stops.find(s => s > pg[k].a - 0.02), q.was)
    else if (k !== q.k) edge()
  }
  const edge = () => { if (song.sections.length > 1 && (st.a > 0.05 || st.b < song.end - 0.05)) toast('Weiter reicht die Auswahl nicht. Oben kannst du sie an den roten Griffen verlängern.') }
  const nDown = e => { if (busy(e) || flow) return; closePick(); hold(e, nv, Math.abs(e.clientX - nv.getBoundingClientRect().left - lineX()) < 26 ? 'strich' : 'seite') }

  // ---- Notenseiten ----
  const pageAt = s => Math.max(0, pg.findLastIndex(p => p.a <= s + 0.02))
  const strip = s => { const p = pg[pageAt(s)]; return p.x + (s - p.a) * p.k } // Lage auf dem Streifen aller Seiten
  const X = s => X0 + PAD + strip(s) - cam // linke Kante des Notenkopfs auf dem Bildschirm
  const mid = () => parseFloat(nv.style.height) / 19 * 0.55 // von dort bis zu seiner Mitte
  const timeAt = x => { const q = x - mid() - X0 - PAD + cam, p = pg.findLast(p => p.x <= q) ?? pg[0]; return p.a + (q - p.x) / p.k }
  const lineX = () => Math.max(X0 + 4, Math.min(X(tv) + mid(), X(st.b) - 14))
  function paper() { // Seiten für den geübten Bereich
    const key = [st.a, st.b, W].join()
    if (!W || pg.key === key) return
    pg = pages(song, st.a, st.b, W); pg.key = key
    if (!flow) cam = null // beim Strom kommen hinten nur Seiten dazu
    pg.at = []; pg.no = []
    pg.deep = [...new Set(song.notes.filter(n => n.roll && n.acc).map(from))] // hier steht die Schlange noch vor einem Vorzeichen
    for (const n of song.notes) { const s = from(n), k = pageAt(s); pg.at.push(pg[k].x + (s - pg[k].a) * pg[k].k); pg.no.push(s < st.a - 0.02 ? -1 : s < st.b - 0.02 ? k : pg.length) }
  }
  /** Aufgeschlagene Seite. Umgeblättert wird kurz vor ihrem Ende, aber erst nach dem letzten Anschlag. */
  function page() {
    if (sc?.on && sc.what !== 'band') return sc.k
    const k = pageAt(Math.max(slip ? t : tv, since())), p = pg[k]
    return pg[k + 1] && !sc?.on && !slip && tv > Math.max(p.last + 0.1, p.b - 0.3 * st.rate) ? k + 1 : k
  }
  function turn(dt) {
    if (!S.staff || !pg.length || sc?.on && sc.what === 'seite') return
    const to = pg[page()].x
    if (cam == null || calm) { cam = to; return }
    if (Math.abs(to - cam) > 1.5 * W) cam = to - Math.sign(to - cam) * W // weite Sprünge zeigen nur das letzte Blatt
    cam += (to - cam) * (1 - Math.exp(-dt * 14))
  }

  // ---- Zeichnen ----
  const look = 3.4 // Sekunden Vorschau bei vollem Tempo
  const segAt = h => {
    const ps = song.pos[h]
    if (!ps?.length) return null
    // Klingt noch ein Ton dieser Hand, bleibt sie darauf liegen, bis sie wieder dran ist
    const holds = () => !groups[gi]?.notes.some(n => n.h === h) && song.notes.some(n => n.h === h && n.s <= tv + 0.02 && n.e > tv + 0.05 && inLoop(n))
    if (st.mode === 'warten' && mine({ h }) && (flow || !holds())) {
      // Im Strom liegt nur die Hand schon auf ihrem nächsten Griff, die gleich dran ist. Die andere hält noch ihren Akkord.
      for (let k = gi; k < (flow ? Math.min(gi + 1, groups.length) : groups.length); k++) { const n = groups[k].notes.find(q => q.h === h); if (n) return n.pos }
      if (!flow) return ps.length - 1
    }
    let i = 0
    while (i + 1 < ps.length && ps[i + 1].s - Math.min(0.4, Math.max(0.03, (ps[i + 1].s - ps[i].e) * 0.6 + 0.08)) <= tv) i++
    const k = ps[i].app ? ps.findIndex((p, k) => k > i && !p.app) : -1 // Gleich bist du mit dieser Hand wieder dran: einen Takt vorher liegt sie schon da
    return k > 0 && ps[k].s - tv < 2.4 ? k : i
  }
  // Lage eines Balkens auf der Bühne, null wenn er nicht zu sehen ist
  function bar(n) {
    const top = H - kh, pps = top / look, ys = top - (n.s - tv) * pps, y1 = Math.min(top, ys), y0 = top - (n.e - tv) * pps + 3
    if (y1 < 0 || y0 > top || n.e < tv) return null
    const k = G.keys[n.p], w = k.b ? k.w : Math.min(k.w * 0.78, 46), h = Math.max(14, y1 - y0)
    return { x: k.c - w / 2, y: y1 - h, w, h, y1, ys }
  }
  /** Im Strom verblasst ein langer Ton, den du zu früh loslässt. Das ist nur ein Hinweis, kein Fehler. Das Pedal hält auch. */
  const gone = n => flow && n.q > 2 && run.hit.has(n.i) && st.play && tv > n.s + 0.3 && !down.has(n.p) && !midi.pedal
  const mark = i => (flow ? flow.label(i, S.names) : barNo(song, i) || '') // steht am Taktstrich: Taktnummer oder Akkord
  const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, Math.min(r, w / 2, Math.abs(h) / 2)) }
  function tipY(p, f) { const top = H - kh; return isBlack(p) ? top + kh * 0.42 : top + kh * (f === 1 ? 0.8 : f === 5 ? 0.72 : 0.66) }

  function draw() {
    if (!G) return
    const top = H - kh, pps = top / look, y = s => top - (s - tv) * pps, now = performance.now()
    cx.fillStyle = COL.stage; cx.fillRect(0, 0, W, H)
    for (const k of Object.values(G.keys)) if (k.b) { cx.fillStyle = COL.lane; cx.fillRect(k.x, 0, k.w, top) } else if ([0, 5].includes(k.p % 12)) { cx.fillStyle = COL.line; cx.fillRect(k.x, 0, 1, top) }
    // Taktstriche
    cx.font = '600 13px Figtree, sans-serif'; cx.textBaseline = 'alphabetic'; cx.textAlign = 'left'
    if (flow) cx.font = '700 17px Figtree, sans-serif'
    song.bars.forEach((b, i) => { const q = y(b); if (q > 0 && q < top + (flow ? 18 : 0)) { cx.fillStyle = COL.line; cx.fillRect(0, q, W, 1); cx.fillStyle = flow ? COL.text : '#8db4b6'; cx.fillText(mark(i), 6, q - 5) } })
    // Handlagen als Felder
    const chips = []
    if (st.aid !== 'aus') for (const h of song.hands) song.pos[h].forEach((p, i, ps) => {
      if (!mine(p) && st.mode !== 'hoeren') return
      const y1 = y(p.s), end = ps[i + 1] ? Math.min(ps[i + 1].s, Math.max(p.e, p.s + 0.1)) : p.e, y0 = y(end)
      if (y1 < 0 || y0 > top) return
      const area = (full, ya, yb) => {
        const xs = Object.values(full).map(q => G.keys[q]).filter(Boolean)
        if (!xs.length) return [0, 0]
        const x0 = Math.min(...xs.map(k => k.x)), x1 = Math.max(...xs.map(k => k.x + k.w))
        if (ya - yb > 5) { cx.globalAlpha = 0.16; cx.fillStyle = COL[h]; rr(cx, x0 + 1, yb + 2, x1 - x0 - 2, ya - yb - 4, 9); cx.fill(); cx.globalAlpha = 1 }
        return [x0, x1]
      }
      const cut = p.pose ? y(Math.min(p.pose.till, end)) : y1, [x0, x1] = area(p.full, cut, y0)
      if (p.pose) area(p.pose.full, y1, cut)
      // Der Finger, der liegen bleibt, verbindet beide Felder
      const stay = p.move?.hold, k = stay && G.keys[(p.pose?.full || p.full)[stay]]
      if (k) {
        const a = Math.min(y1 + 30, y(ps[i - 1].s)), b = Math.max(y1 - 30, y0)
        cx.globalAlpha = 0.5; cx.fillStyle = COL[h]; rr(cx, k.c - 5, b, 10, a - b, 5); cx.fill(); cx.globalAlpha = 1
      }
      if (p.move && y1 < top + 4) chips.push({ h, y: y1, x0, x1, l: flow && p.move.hold ? `${p.move.hold} bleibt` : moveLabel(p.move) })
    })
    // Noten
    cx.textAlign = 'center'; cx.textBaseline = 'middle'
    for (const n of song.notes) {
      if (y(n.s) < 0) break
      const q = bar(n)
      if (!q) continue
      const { x, w, h, y1 } = q, k = G.keys[n.p], act = mine(n) || st.mode === 'hoeren', held = pick?.i === n.i
      cx.globalAlpha = act ? (due(n) && !gone(n) ? 1 : 0.35) : 0.28
      cx.fillStyle = COL[n.h + (k.b ? 'b' : '')]
      rr(cx, x, y1 - h, w, h, 7); cx.fill()
      if (run?.hit.has(n.i) && st.mode === 'tempo') { cx.lineWidth = 3; cx.strokeStyle = '#fff'; cx.stroke() }
      if (run?.miss.has(n.i)) { cx.lineWidth = 3; cx.strokeStyle = run.why.has(n.i) ? COL.off : COL.wrong; cx.stroke() }
      if (held) { cx.globalAlpha = 1; cx.lineWidth = 3; cx.strokeStyle = '#fff'; cx.stroke() }
      if (held || act && (st.aid === 'voll' || (st.aid === 'lage' && n.head))) {
        const r = Math.min(w * 0.5, 15), cy = Math.max(y1 - r - 2, y1 - h / 2 - 2)
        cx.fillStyle = COL.ink; cx.font = `700 ${Math.max(13, Math.min(20, r * 1.35))}px Figtree, sans-serif`; cx.fillText(held ? pick.f : n.f, k.c, h > 2 * r ? cy : y1 - h / 2)
        // Strich unter der Zahl: selbst festgelegt
        if (n.mine && !held && h > 2 * r) cx.fillRect(k.c - 6, cy + r * 0.62, 12, 2)
      }
      cx.globalAlpha = 1
    }
    // Schilder an den Lagenwechseln
    cx.font = '700 13px Figtree, sans-serif'
    for (const c of chips) {
      const w = cx.measureText(c.l).width + 18, right = c.h === 'R' ? c.x1 + 6 + w < W : c.x0 - 6 - w < 0
      let x = right ? c.x1 + 6 : c.x0 - 6 - w
      x = Math.max(4, Math.min(W - w - 4, x))
      const yy = Math.min(top - 14, Math.max(14, c.y - 12))
      cx.fillStyle = COL.ink; rr(cx, x, yy - 12, w, 24, 12); cx.fill()
      cx.strokeStyle = COL[c.h]; cx.lineWidth = 1.5; cx.stroke()
      cx.fillStyle = COL[c.h]; cx.fillText(c.l, x + w / 2, yy + 1)
    }
    // Im Strom steht am Anfang einer Runde, was sich ändert
    cx.font = '700 15px Figtree, sans-serif'
    if (flow) for (const r of flow.rounds) {
      const q = y(r.a), ls = q > 0 && q < top + 90 ? flow.sign(r) : [], hh = 20 * ls.length + 8
      if (!ls.length) continue
      cx.fillStyle = COL.text; cx.fillRect(0, q - 1, W, 2)
      cx.fillStyle = '#f7f8f6'; rr(cx, 6, q - 28 - hh, Math.max(...ls.map(l => cx.measureText(l).width)) + 24, hh, 14); cx.fill()
      cx.textAlign = 'left'; cx.fillStyle = COL.ink; ls.forEach((l, i) => cx.fillText(l, 18, q - 13 - hh + 20 * i)); cx.textAlign = 'center'
    }
    // Eine Linie von Ton zu Ton zeigt, in welcher Richtung ein Akkord gerollt wird
    for (const r of new Set(song.notes.filter(n => n.roll && y(n.roll.s) > 0 && n.e > tv).map(n => n.roll))) {
      const q = song.notes.filter(n => n.roll === r).map(n => [n, bar(n)]).filter(x => x[1]).sort((a, b) => a[0].s - b[0].s)
      if (q.length < 2) continue
      cx.globalAlpha = q.some(([n]) => mine(n)) || st.mode === 'hoeren' ? 0.9 : 0.3; cx.strokeStyle = cx.fillStyle = COL.text; cx.lineWidth = 2.5; cx.lineJoin = 'round'
      const at = q.map(([, b]) => [b.x + b.w / 2, b.y1 - 3]), [x, v] = at.at(-1), [u, w] = at.at(-2), an = Math.atan2(v - w, x - u)
      cx.beginPath(); at.forEach(([x, y]) => cx.lineTo(x, y)); cx.stroke()
      cx.beginPath(); cx.moveTo(x + 5 * Math.cos(an), v + 5 * Math.sin(an)); for (const s of [2.5, -2.5]) cx.lineTo(x + 9 * Math.cos(an + s), v + 9 * Math.sin(an + s)); cx.fill()
      cx.globalAlpha = 1
    }
    keyboard(top, now)
    // Warum ein Anschlag nicht zählt, steht kurz über der Taste
    tags = tags.filter(g => now - g.at < 1100)
    cx.font = '700 14px Figtree, sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle'
    tags.forEach((g, i) => {
      const k = G.keys[g.p], w = cx.measureText(g.l).width + 20, x = Math.max(4, Math.min(W - w - 4, (k?.c ?? W / 2) - w / 2)), yy = top - 22 - (tags.length - 1 - i) * 30
      cx.fillStyle = g.off ? COL.off : COL.wrong; rr(cx, x, yy - 13, w, 26, 13); cx.fill()
      cx.fillStyle = COL.ink; cx.fillText(g.l, x + w / 2, yy + 1)
    })
    if (S.staff) staff()
  }

  function keyboard(top, now) {
    flash = flash.filter(f => now - f.at < 350)
    const lit = {}
    if (st.play || st.mode === 'warten') for (const n of song.notes) { if (n.s > tv + 0.05) break; const a = st.mode === 'hoeren' || !mine(n) ? n.e > tv && st.play : st.mode === 'tempo' && n.e > tv; if (a && due(n)) lit[n.p] = { h: n.h, a: mine(n) || st.mode === 'hoeren' ? 1 : 0.45 } }
    if (need.size) for (const n of groups[gi].notes) if (need.has(n.p)) lit[n.p] = { h: n.h, a: n.roll && groups[gi].notes.some(m => m.roll === n.roll && m.h === n.h && m.s < n.s && need.has(m.p)) ? 0.45 : 1 } // beim Rollen leuchtet der nächste Ton am hellsten
    const paint = k => {
      const h = k.b ? kh * 0.62 : kh, f = flash.find(q => q.p === k.p), l = lit[k.p], d = down.has(k.p)
      cx.fillStyle = k.b ? COL.black : COL.white
      rr(cx, k.x + (k.b ? 0 : 0.75), top + 4 - 6, k.w - (k.b ? 0 : 1.5), h - (k.b ? 0 : 5) + 6, 5); cx.fill()
      if (l) { cx.globalAlpha = l.a; cx.fillStyle = COL[l.h + (k.b ? 'b' : '')]; cx.fill(); cx.globalAlpha = 1 }
      if (d) { cx.globalAlpha = 0.35; cx.fillStyle = '#4f7f86'; cx.fill(); cx.globalAlpha = 1 }
      if (f && !f.ok) { cx.fillStyle = f.off ? COL.off : COL.wrong; cx.fill() }
      if (f?.ok) { cx.lineWidth = 4; cx.strokeStyle = '#fff'; cx.stroke() }
    }
    cx.fillStyle = '#14282c'; cx.fillRect(0, top, W, kh)
    const all = Object.values(G.keys)
    all.filter(k => !k.b).forEach(paint)
    cx.font = `600 ${G.ww < 30 ? 13 : 14}px Figtree, sans-serif`; cx.textAlign = 'center'; cx.textBaseline = 'alphabetic'
    for (const k of all) if (!k.b && (k.p % 12 === 0 || G.ww > 38)) { cx.fillStyle = k.p === 60 ? COL.felt : '#6d7577'; cx.fillText(noteName(k.p, S.names) + (k.p % 12 === 0 && G.ww > 26 ? Math.floor(k.p / 12) - 1 : ''), k.c, H - 11) }
    all.filter(k => k.b).forEach(paint)
    cx.fillStyle = COL.felt; cx.fillRect(0, top - 3, W, 6)
    if (st.aid === 'voll') for (const h of song.hands) hand(h, lit)
  }

  function hand(h, lit) {
    const i = segAt(h)
    if (i == null || !mine(song.pos[h][i]) && st.mode !== 'hoeren') return
    const ps = song.pos[h], seg = ps[i], narrow = seg.pose && (st.mode === 'warten' && mine({ h }) ? (groups[gi]?.s ?? 1e9) < seg.pose.till - 0.02 : tv < seg.pose.till - 0.12), full = narrow ? seg.pose.full : seg.full, fw = Math.max(20, Math.min(34, G.ww * 0.66)), tips = (handPos[h] ||= {})
    for (let f = 1; f <= 5; f++) {
      let k = G.keys[full[f]], x = k?.c, y = k && tipY(k.p, f)
      if (!k && narrow) { // enge Hand: die übrigen Finger liegen dicht dazwischen
        const lo = Math.max(...Object.keys(full).filter(q => q < f)), hi = Math.min(...Object.keys(full).filter(q => q > f)), A = G.keys[full[lo]], B = G.keys[full[hi]]
        if (A && B) { x = A.c + (B.c - A.c) * (f - lo) / (hi - lo); y = H - kh * 0.4 }
      }
      if (x == null) { delete tips[f]; continue }
      const q = tips[f]
      if (!q) tips[f] = { x, y }; else { q.x += (x - q.x) * 0.22; q.y += (y - q.y) * 0.22 }
    }
    const have = [1, 2, 3, 4, 5].filter(f => tips[f])
    if (!have.length) return
    const cxm = have.reduce((a, f) => a + tips[f].x, 0) / have.length, by = H + fw * 1.4
    cx.lineCap = 'round'; cx.lineWidth = fw; cx.globalAlpha = 0.42; cx.strokeStyle = h === 'R' ? '#2f6f9e' : '#a7621c'
    cx.beginPath()
    for (const f of have) { const p = tips[f], bx = cxm + (p.x - cxm) * 0.55; cx.moveTo(bx, by); cx.quadraticCurveTo(bx + (p.x - bx) * 0.8, by - (by - p.y) * 0.45, p.x, p.y) }
    cx.stroke(); cx.globalAlpha = 1
    // nächste Lage
    const nxt = ps[i + 1]
    if (nxt?.move && nxt.s < st.b - 0.02 && nxt.s - tv < 1.6 && nxt.s > tv - 0.3) {
      const stay = tips[nxt.move.hold]
      if (stay) { cx.lineWidth = 3; cx.strokeStyle = h === 'R' ? '#1d5a88' : '#8a4c0e'; cx.beginPath(); cx.arc(stay.x, stay.y, fw / 2 + 5, 0, 7); cx.stroke() }
      const f = nxt.move.f, k = G.keys[nxt.keys[f]], from = tips[nxt.move.type === 'under' ? 1 : f]
      if (k && from) {
        const x = k.c, y = tipY(k.p, f), low = nxt.move.type === 'under'
        cx.setLineDash([5, 5]); cx.lineWidth = 3; cx.strokeStyle = h === 'R' ? '#1d5a88' : '#8a4c0e'
        cx.beginPath(); cx.arc(x, y, fw / 2, 0, 7); cx.stroke(); cx.setLineDash([])
        if (Math.abs(from.x - x) > fw) {
          const my = low ? Math.max(from.y, y) + kh * 0.16 : Math.min(from.y, y) - kh * 0.26, dx = Math.sign(x - from.x), ex = x - dx * fw * 0.55
          cx.beginPath(); cx.moveTo(from.x, from.y); cx.quadraticCurveTo((from.x + x) / 2, my, ex, y); cx.stroke()
          const an = Math.atan2(y - my, ex - (from.x + x) / 2)
          cx.beginPath(); cx.moveTo(ex - 11 * Math.cos(an - 0.5), y - 11 * Math.sin(an - 0.5)); cx.lineTo(ex, y); cx.lineTo(ex - 11 * Math.cos(an + 0.5), y - 11 * Math.sin(an + 0.5)); cx.stroke()
        }
      }
    }
    cx.textAlign = 'center'; cx.textBaseline = 'middle'
    for (const f of have) {
      const p = tips[f], used = seg.keys[f] != null, on = lit[full[f]] && used
      cx.beginPath(); cx.arc(p.x, p.y, on ? fw / 2 + 2 : fw / 2 - 1, 0, 7)
      cx.fillStyle = on ? COL.ink : used ? COL[h] : h === 'R' ? '#dcebf5' : '#f7e6d3'; cx.fill()
      cx.fillStyle = on ? '#fff' : used ? COL.ink : '#6d7577'; cx.font = `700 ${Math.round(fw * 0.56)}px Figtree, sans-serif`; cx.fillText(f, p.x, p.y + 1)
    }
  }

  // Notenseite: zeitgenau gesetzt, ohne Balken. Vorzeichen stehen direkt vor der Note. Der rote Strich wandert über die Seite, dann wird umgeblättert.
  function staff() {
    if (cam == null) cam = pg[page()].x
    const c = nx, h = parseFloat(nv.style.height), sp = h / 19, ink = '#1b2a2d', paperCol = '#fbfaf6'
    const lineY = d => h / 2 - (d - 35) * sp / 2 // d = Stammtonnummer, C4 = 35
    const top = lineY(45), low = lineY(25), fin = flow ? W : X(song.end) - 14, lines = w => { for (const d of [37, 39, 41, 43, 45, 33, 31, 29, 27, 25]) c.fillRect(0, lineY(d) - 0.5, w, 1) }
    // Wie weit ist jede Seite aufgeschlagen? 1 = ganz. Die nächste schaut rechts schon blass herein.
    const open = pg.map((p, j) => clamp(1 - (cam > p.x ? (cam - p.x) / p.w : (p.x - cam) / (pg[j - 1]?.w ?? p.w)), 0, 1))
    c.fillStyle = paperCol; c.fillRect(0, 0, W, h)
    const shade = (a, b, f) => { if (b > X0 && a < W) { c.globalAlpha = 0.07 * (1 - f); c.fillStyle = ink; c.fillRect(a, 0, b - a, h); c.globalAlpha = 1 } }
    pg.forEach((p, j) => { if (p.x > cam) shade(X(p.a) - 14, X(p.a) + p.w - 14, open[j]) })
    if (st.b < song.end - 0.05) shade(X(st.b) - 14, W, 0)
    c.fillStyle = ink; lines(Math.min(W, fin))
    c.font = '600 13px Figtree, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'alphabetic'
    song.bars.forEach((b, i) => {
      const x = X(b) - 14 - (pg.deep.some(s => Math.abs(s - b) < 0.02) ? sp : 0)
      if (x < X0 - 20 || x > W + 20) return
      if (x > X0 + 12) { c.fillStyle = ink; c.fillRect(x, top, 1, low - top) }
      c.fillStyle = '#6d7577'; c.fillText(mark(i), x, 15)
    })
    if (fin < W) { c.fillStyle = ink; c.fillRect(fin - 7, top, 1, low - top); c.fillRect(fin - 3, top, 3, low - top) }
    c.font = `${sp * 4}px Noten`; c.textAlign = 'left'
    const old = Math.max(tv - 0.027, since() - 0.02), waves = new Map()
    for (const n of song.notes) {
      const x = X0 + PAD + pg.at[n.i] - cam, f = open[pg.no[n.i]] ?? 0
      if (x > W + 20) break
      if (x < X0 - 20 || f < 0.05 && pg.at[n.i] < cam) continue // umgeblättert
      const acc = n.acc, d = whites(n.p - acc), y = lineY(d), q = n.q || (n.e - n.s) / song.beat, act = mine(n) || st.mode === 'hoeren'
      c.globalAlpha = (act ? 1 : 0.35) * (0.35 + 0.65 * f); c.fillStyle = c.strokeStyle = run?.miss.has(n.i) ? COL.felt : from(n) < old ? '#8a9698' : n.h === 'R' ? '#1b5f92' : '#9a560f'
      const w = sp * 1.18
      for (let l = 35; l <= 35 && d === 35; l++) c.fillRect(x - w * 0.4, lineY(35) - 0.5, w * 1.8, 1)
      for (let l = 47; l <= d; l += 2) c.fillRect(x - w * 0.4, lineY(l) - 0.5, w * 1.8, 1)
      for (let l = 23; l >= d; l -= 2) c.fillRect(x - w * 0.4, lineY(l) - 0.5, w * 1.8, 1)
      c.fillText(q >= 3.6 ? '\uE0A2' : q >= 1.7 ? '\uE0A3' : '\uE0A4', x, y)
      if (n.roll) { const v = waves.get(n.roll) || { x, a: y, b: y, c: c.fillStyle, al: c.globalAlpha }; waves.set(n.roll, v); v.a = Math.min(v.a, y); v.b = Math.max(v.b, y) }
      if (acc) c.fillText(acc > 0 ? '\uE262' : '\uE260', x - sp * 1.3, y)
      if (Math.abs(q - 1.5) < 0.15 || Math.abs(q - 3) < 0.2 || Math.abs(q - 0.75) < 0.05) c.fillText('\uE1E7', x + w * 1.25, d % 2 ? y - sp / 2 : y)
      if (q < 3.6) {
        const up = d < 41 && d >= 35 || d < 29, sx = up ? x + w - 1 : x, ey = y + (up ? -1 : 1) * sp * 3.4
        c.fillRect(sx, Math.min(y, ey), 1.4, Math.abs(ey - y))
        if (q < 0.7) c.fillText(q < 0.35 ? (up ? '\uE242' : '\uE243') : up ? '\uE240' : '\uE241', sx, ey)
      }
      c.globalAlpha = 1
    }
    // Schlange vor gerollten Akkorden. Abwärts mit Pfeil, wie im Notendruck.
    for (const [r, v] of waves) {
      const x = v.x - sp * (pg.deep.includes(r.s) ? 1.95 : 0.75), a = v.a - sp * 0.6, b = v.b + sp * 0.6, n = Math.max(2, Math.round((b - a) / (sp * 0.5))), s = (b - a) / n
      c.globalAlpha = v.al; c.strokeStyle = c.fillStyle = v.c; c.lineWidth = 1.8
      c.beginPath(); c.moveTo(x, a); for (let i = 0; i < n; i++) c.quadraticCurveTo(x + (i % 2 ? -1 : 1) * sp * 0.42, a + (i + 0.5) * s, x, a + (i + 1) * s); c.stroke()
      if (!r.up) { c.beginPath(); c.moveTo(x, b + sp * 0.7); c.lineTo(x - sp * 0.42, b - sp * 0.15); c.lineTo(x + sp * 0.42, b - sp * 0.15); c.fill() }
      c.globalAlpha = 1
    }
    c.fillStyle = paperCol; c.fillRect(0, 0, X0, h); c.fillStyle = ink; lines(X0)
    c.fillText('\uE050', 12, lineY(39)); c.fillText('\uE062', 12, lineY(31))
    // Roter Strich mit Knopf zum Anfassen
    const lx = lineX()
    c.fillStyle = COL.felt; c.fillRect(lx, 4, 2, h - 12)
    c.beginPath(); c.arc(lx + 1, h - 10, sc?.on && sc.what === 'strich' ? 9 : 6, 0, 7); c.fill()
  }

  function frame(now) {
    if (dead) return
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
    last = now
    // Nach dem Loslassen liegt das Stück kurz still. So kann man mehrmals nachfassen, ehe Ton oder Einzähler loslegen.
    if (goal != null && st.play && !sc && !pick && Math.abs(slip) < 0.05 && now - landed > { hoeren: 400, warten: 0, tempo: 700 }[st.mode]) resume()
    if (st.play && !pick && !sc?.on && goal == null) step(dt)
    slip = calm || Math.abs(slip) < 0.004 ? 0 : slip * Math.exp(-dt * fade)
    tv = sc?.on || slip || Math.abs(t - tv) > 4 || st.mode !== 'warten' ? t + slip : tv + (t - tv) * Math.min(1, dt * 16)
    turn(dt); draw()
    raf = requestAnimationFrame(frame)
  }
  function close() {
    if (dead) return
    dead = true; cancelAnimationFrame(raf); log()
    ro.disconnect(); removeEventListener('keydown', onKey); removeEventListener('keyup', onKey)
    root.removeEventListener('click', onClick); midi.on = null; root.innerHTML = ''
  }
  root.addEventListener('click', onClick)
  addEventListener('keydown', onKey); addEventListener('keyup', onKey)
  cv.addEventListener('pointerdown', pDown); cv.addEventListener('pointermove', drag); nv.addEventListener('pointerdown', nDown)
  if (!flow) { const c = $('pl-secs'); c.addEventListener('pointerdown', sDown); c.addEventListener('pointermove', sMove); for (const x of ['pointerup', 'pointercancel']) c.addEventListener(x, sUp) }
  for (const c of [cv, nv]) { c.addEventListener('pointermove', slide); for (const x of ['pointerup', 'pointercancel', 'pointerleave']) c.addEventListener(x, pUp) }
  midi.on = (p, on, v) => (on ? press(p, v) : release(p))
  const ro = new ResizeObserver(layout); ro.observe(cv.parentElement)
  reset()
  if (flow) { audio(); halt(0); slip = 0 } // Der Strom wartet auf den ersten Griff. Ton erlaubt der Browser nur jetzt, beim Antippen, eine Klaviertaste zählt dafür nicht
  tv = t; ui(); layout(); raf = requestAnimationFrame(frame)
  document.fonts?.load('20px Noten')
  return { close, st, ui, bar, flow, get song() { return song }, get state() { return { t, gi, run, groups, st, goal, stops, need, pg, used, page: page(), line: lineX(), X, segAt } }, press }
}
