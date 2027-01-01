// Notennamen, Kurzschrift, MIDI- und MusicXML-Import, Aufbereitung zum Übungsstück.
import { fingerHand, positions, splitHands, schoolThumbs, isBlack, canGrip } from './fingering.js'

const STEM = { 0: 'C', 2: 'D', 4: 'E', 5: 'F', 7: 'G', 9: 'A', 11: 'H' }
const USUAL = [0, 1, 0, -1, 0, 0, 1, 0, -1, 0, -1, 0] // ohne Stück drumherum: Cis, Es, Fis, As, B
/** Tonname. acc = Vorzeichen: 1 Kreuz, -1 Be, 0 keins. Ob eine Taste Dis oder Es heißt, entscheidet spell(). */
export function noteName(p, names = 'de', acc = USUAL[p % 12]) {
  const l = STEM[(p - acc) % 12]
  if (names !== 'de') return (l === 'H' ? 'B' : l) + ['♭', '', '♯'][acc + 1]
  return acc > 0 ? l + 'is' : acc < 0 ? { E: 'Es', A: 'As', H: 'B' }[l] || l + 'es' : l
}

// ---- Dis oder Es? ----
// Verfahren ps13 nach Meredith 2006: Jeder Ton der Umgebung stimmt als möglicher Grundton ab, wie die Taste heißt.
// Gerechnet wird im Quintenzirkel: C = 0, G = 1, F = -1. Ab 6 beginnen die Kreuze, ab -2 die Be.
const FIFTHS = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5] // Halbtöne über dem Grundton als Quintschritte
const sign = l => Math.floor((l + 1) / 7)
/** Schreibt jedem Ton sein Vorzeichen acc an. notes nach Beginn sortiert. */
export function spell(notes) {
  const c0 = notes[0]?.p % 12, cnt = Array(12).fill(0)
  let a = 0, b = 0
  const at = notes.map((n, i) => {
    while (b < Math.min(notes.length, i + 42)) cnt[notes[b++].p % 12]++
    while (a < i - 10) cnt[notes[a++].p % 12]--
    const votes = {}
    cnt.forEach((k, c) => { if (k) { const l = FIFTHS[c0] - FIFTHS[(c0 - c + 12) % 12] + FIFTHS[(n.p - c) % 12]; votes[l] = (votes[l] || 0) + k } })
    return +Object.keys(votes).reduce((x, y) => (votes[y] > votes[x] ? y : x))
  })
  // Jede Tonart gibt es mit Kreuzen und mit Been, etwa Cis- und Des-Dur. Es gilt, was weniger Vorzeichen braucht.
  const cost = k => at.reduce((s, l) => s + Math.abs(sign(l + k)), 0), k = [0, -12, 12, -24, 24].reduce((x, y) => (cost(y) < cost(x) ? y : x))
  notes.forEach((n, i) => { const v = sign(at[i] + k); n.acc = Math.abs(v) < 2 ? v : isBlack(n.p) ? Math.sign(v) : 0 }) // Doppelkreuze vereinfacht
}
/** Name einer Taste, die so nicht in den Noten steht: wie das Stück sie sonst schreibt. */
export function keyName(song, p, names) {
  const same = song.notes.find(n => n.p % 12 === p % 12), lean = Math.sign(song.notes.reduce((s, n) => s + n.acc, 0))
  return noteName(p, names, same ? same.acc : isBlack(p) && lean ? lean : undefined)
}

// ---- Kurzschrift: "c4/1 d4/2:0.5 [c3/5 g3/1]:2 ~[c3/5 e3/3 g3/1]:4 -:1 |"  Ton/Finger:Dauer in Vierteln, ~ rollt den Akkord aufwärts ----
export const ROLL = 0.066 // so viele Sekunden nach dem vorigen Ton lässt MuseScore beim Rollen den nächsten kommen
const STEP = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11, h: 11 }
export function parsePitch(t) {
  const m = /^([a-h])(#|b)?(-?\d)$/.exec(t)
  if (!m) throw new Error('Unbekannter Ton: ' + t)
  return STEP[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12 * (+m[3] + 1)
}
export function parseLine(src, hand, spb, def = 1) {
  const out = []
  let t = 0
  for (const tok of src.match(/~?\[[^\]]+\](?::[\d.]+)?|[^\s|]+/g) || []) {
    const [, body, dur] = /^(~?\[[^\]]+\]|[^:]+)(?::([\d.]+))?$/.exec(tok)
    const d = dur ? +dur : def, late = body[0] === '~' ? ROLL : 0
    if (body !== '-') for (const [i, n] of body.replace(/[~[\]]/g, '').split(/\s+/).entries()) {
      const [k, f] = n.split('/')
      out.push({ p: parsePitch(k), s: t * spb + i * late, e: (t + d) * spb - 0.01, h: hand, q: d, ...(f ? { lock: +f } : {}) })
    }
    t += d
  }
  out.len = t
  return out
}

/** Baut aus {r, l, bpm, meter, pickup} ein Rohstück. */
export function fromShort(d) {
  const spb = 60 / d.bpm, R = parseLine(d.r || '', 'R', spb, d.def), L = parseLine(d.l || '', 'L', spb, d.def)
  const len = Math.max(R.len, L.len), meter = d.meter || 4, bars = []
  if (d.pickup) bars.push(0)
  for (let b = d.pickup || 0; b < len - 0.01; b += meter) bars.push(b * spb)
  return { ...d, meter, r: undefined, l: undefined, notes: [...R, ...L], bars, beat: spb * (d.beat || 1), end: len * spb, pick: d.pickup ? 1 : 0 }
}

// ---- MIDI-Datei ----
export function parseMidi(buf) {
  const v = new DataView(buf), str = (o, n) => String.fromCharCode(...new Uint8Array(buf, o, n))
  if (buf.byteLength < 14 || str(0, 4) !== 'MThd') throw new Error('Das ist keine MIDI-Datei.')
  const nt = v.getUint16(10), div = v.getUint16(12)
  let o = 8 + v.getUint32(4)
  if (div & 0x8000) throw new Error('MIDI-Dateien mit SMPTE-Zeitformat werden nicht unterstützt. Exportiere aus MuseScore neu.')
  const tempos = [], meters = [], groups = new Map()
  let endTick = 0
  for (let ti = 0; ti < nt && o + 8 <= buf.byteLength; ti++) {
    const id = str(o, 4), len = v.getUint32(o + 4), end = Math.min(o + 8 + len, buf.byteLength)
    o += 8
    if (id !== 'MTrk') { o = end; ti--; continue }
    let t = 0, run = 0, name = ''
    const open = {}
    const vlq = () => { let x = 0, b; do { b = v.getUint8(o++); x = x * 128 + (b & 127) } while (b & 128 && o < end); return x }
    while (o < end) {
      t += vlq()
      let st = v.getUint8(o)
      if (st & 128) o++; else st = run
      if (st === 0xff) {
        const ty = v.getUint8(o++), n = vlq(), d = new Uint8Array(buf, o, Math.min(n, end - o))
        if (ty === 0x51) tempos.push({ t, us: (d[0] << 16) | (d[1] << 8) | d[2] })
        else if (ty === 0x58) meters.push({ t, n: d[0], d: 2 ** d[1] })
        else if (ty === 3 && !name) name = new TextDecoder().decode(d).replace(/\0/g, '').trim()
        o += n
        if (ty === 0x2f) break
        continue
      }
      if (st === 0xf0 || st === 0xf7) { o += vlq(); continue }
      run = st
      const cmd = st >> 4, ch = st & 15, a = v.getUint8(o++), b = cmd === 12 || cmd === 13 ? 0 : v.getUint8(o++)
      if (ch === 9) continue // Schlagzeug
      const k = ch * 128 + a
      if (cmd === 9 && b) (open[k] ||= []).push({ t, v: b })
      else if ((cmd === 9 || cmd === 8) && open[k]?.length) {
        const on = open[k].shift(), g = ti + '/' + ch
        if (!groups.has(g)) groups.set(g, { name, notes: [] })
        groups.get(g).notes.push({ p: a, t0: on.t, t1: Math.max(t, on.t + 1), v: on.v })
        endTick = Math.max(endTick, t)
      }
    }
    if (name) for (const [g, q] of groups) if (g.startsWith(ti + '/')) q.name = name
    o = end
  }
  if (!groups.size) throw new Error('In der Datei stecken keine Noten.')
  tempos.sort((a, b) => a.t - b.t)
  if (!tempos.length || tempos[0].t > 0) tempos.unshift({ t: 0, us: 500000 })
  const sec = tick => { let s = 0; for (let i = 0; i < tempos.length && tempos[i].t < tick; i++) s += (Math.min(tick, tempos[i + 1]?.t ?? Infinity) - tempos[i].t) * tempos[i].us / 1e6 / div; return s }
  if (!meters.length || meters[0].t > 0) meters.unshift({ t: 0, n: 4, d: 4 })
  const bars = []
  meters.forEach((m, i) => { const step = div * 4 * m.n / m.d, to = meters[i + 1]?.t ?? endTick; for (let t = m.t; t < to - 1; t += step) bars.push(sec(t)) })
  const tracks = [...groups.values()].map(g => ({ name: g.name, notes: g.notes.map(n => ({ p: n.p, s: sec(n.t0), e: sec(n.t1), q: (n.t1 - n.t0) / div })) }))
  const meter = meters[0].n * 4 / meters[0].d
  return { tracks, bars, meter, bpm: Math.round(60e6 / tempos[0].us), beat: tempos[0].us / 1e6 * 4 / meters[0].d, end: sec(endTick) }
}

// ---- MusicXML (auch .mxl) ----
async function unzip(buf) {
  const v = new DataView(buf), files = {}
  let e = buf.byteLength - 22
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--
  if (e < 0) throw new Error('Die .mxl-Datei ist beschädigt.')
  let o = v.getUint32(e + 16, true)
  for (let i = v.getUint16(e + 10, true); i--;) {
    const method = v.getUint16(o + 10, true), size = v.getUint32(o + 20, true), nl = v.getUint16(o + 28, true), xl = v.getUint16(o + 30, true), cl = v.getUint16(o + 32, true), at = v.getUint32(o + 42, true)
    const name = new TextDecoder().decode(new Uint8Array(buf, o + 46, nl))
    const data = new Uint8Array(buf, at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), size)
    if (/\.(xml|musicxml)$/i.test(name)) files[name] = method ? await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : new TextDecoder().decode(data)
    o += 46 + nl + xl + cl
  }
  const main = /full-path="([^"]+)"/.exec(files['META-INF/container.xml'] || '')?.[1]
  return files[main] || Object.entries(files).find(([k]) => !k.startsWith('META'))?.[1]
}

export function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, 'text/xml')
  if (doc.querySelector('parsererror') || !doc.querySelector('score-partwise')) throw new Error('Diese MusicXML-Datei kann ich nicht lesen.')
  const num = (e, q, d) => { const x = e.querySelector(q); return x ? +x.textContent : d }
  const tracks = [], tempo = [], barLen = [], reps = []
  let meter = 4
  const parts = [...doc.querySelectorAll('score-partwise > part')]
  parts.forEach((part, pi) => {
    let div = 1, t = 0
    const by = {}, tied = {}
    ;[...part.children].filter(m => m.tagName === 'measure').forEach((m, mi) => {
      const st = t
      let cur = t, last = t, max = t
      for (const e of m.children) {
        if (e.tagName === 'attributes') { div = num(e, 'divisions', div); if (e.querySelector('time')) { const b = num(e, 'beats', 4) * 4 / num(e, 'beat-type', 4); if (mi === 0) meter = b } }
        const d = num(e, 'duration', 0) / div
        if (e.tagName === 'backup') cur -= d
        else if (e.tagName === 'forward') cur += d
        else if (e.tagName === 'direction' || e.tagName === 'sound') { const s = e.matches('sound[tempo]') ? e : e.querySelector('sound[tempo]'); if (s && pi === 0) tempo.push({ m: mi, o: cur - st, bpm: +s.getAttribute('tempo') }) }
        else if (e.tagName === 'barline' && pi === 0) {
          const r = e.querySelector('repeat')?.getAttribute('direction'), en = e.querySelector('ending')
          const q = (reps[mi] ||= {})
          if (r) q[r] = true
          if (en && en.getAttribute('type') === 'start') q.end = en.getAttribute('number').split(/[ ,]+/).map(Number)
          if (en && en.getAttribute('type') !== 'start') q.stop = true
        } else if (e.tagName === 'note') {
          if (e.querySelector('grace')) continue
          if (!e.querySelector('chord')) last = cur
          const pc = e.querySelector('pitch')
          if (pc) {
            const p = STEP[pc.querySelector('step').textContent.toLowerCase()] + num(pc, 'alter', 0) + 12 * (num(pc, 'octave', 4) + 1)
            const staff = num(e, 'staff', 1), k = staff + ':' + p, ties = [...e.querySelectorAll('tie')].map(x => x.getAttribute('type'))
            if (ties.includes('stop') && tied[k]) tied[k].d += d
            else { const n = { p, m: mi, o: last - st, d }, w = e.querySelector('arpeggiate'); if (w) n.arp = { down: w.getAttribute('direction') === 'down', k: w.getAttribute('number') ? pi + '/' + w.getAttribute('number') : pi + '.' + staff }; const f = num(e, 'fingering', 0); if (f >= 1 && f <= 5) n.lock = f; (by[staff] ||= []).push(n); tied[k] = n }
            if (!ties.includes('start')) delete tied[k]
          }
          if (!e.querySelector('chord')) cur += d
        }
        max = Math.max(max, cur)
      }
      barLen[mi] = Math.max(barLen[mi] || 0, max - st)
      t = max
    })
    const nm = doc.querySelector(`score-part[id="${part.id || part.getAttribute('id')}"] part-name`)?.textContent || 'Stimme'
    for (const s of Object.keys(by).sort()) tracks.push({ name: Object.keys(by).length > 1 ? `${nm}, System ${s}` : nm, raw: by[s] })
  })
  if (!tracks.length) throw new Error('In der Datei stecken keine Noten.')
  // Wiederholungen ausschreiben
  const order = []
  let start = 0, pass = 1, inEnd = null
  for (let i = 0, guard = 0; i < barLen.length && guard < 5000; guard++) {
    const r = reps[i] || {}
    if (r.forward && start !== i) { start = i; pass = 1 }
    if (r.end) inEnd = r.end
    if (!inEnd || inEnd.includes(pass)) order.push(i)
    const skip = inEnd && !inEnd.includes(pass)
    if (r.stop) inEnd = null
    if (r.backward && !skip && pass === 1) { pass = 2; i = start; inEnd = null; continue }
    if (r.backward && !skip) { pass = 1; start = i + 1 }
    i++
  }
  let bpm = tempo.find(x => x.m === 0)?.bpm || 100, t = 0
  const bpm0 = bpm, bars = [], notes = tracks.map(() => [])
  for (const m of order) {
    const tm = tempo.filter(x => x.m === m)
    if (tm.length) bpm = tm[0].bpm
    const s = 60 / bpm
    bars.push(t)
    const late = arpeggios(tracks.flatMap(tr => tr.raw.filter(n => n.m === m && n.arp)), s)
    tracks.forEach((tr, i) => { for (const n of tr.raw) if (n.m === m) notes[i].push({ p: n.p, s: t + n.o * s + (late.get(n) || 0), e: t + (n.o + n.d) * s - 0.01, q: n.d, ...(n.lock ? { lock: n.lock } : {}) }) })
    t += barLen[m] * s
  }
  const title = doc.querySelector('work-title, movement-title')?.textContent || ''
  return { title, by: doc.querySelector('creator[type="composer"]')?.textContent || '', tracks: tracks.map((x, i) => ({ name: x.name, notes: notes[i] })), bars, meter, bpm: Math.round(bpm0), beat: 60 / bpm0, end: t, pick: barLen[0] < meter - 0.01 ? 1 : 0 }
}

// ---- Gerollte Akkorde: die Schlange vor dem Akkord ----
/** Wie viel später als der Akkord jeder Ton mit Schlange kommt. Nur eine gemeinsame Nummer verbindet beide Systeme zu einer langen Schlange. s = Sekunden je Viertel. */
function arpeggios(ns, s) {
  const by = new Map(), late = new Map()
  for (const n of ns) { const k = n.arp.k + '@' + n.o.toFixed(3); by.set(k, [...(by.get(k) || []), n]) }
  for (const c of by.values()) {
    const step = Math.min(ROLL, Math.min(...c.map(n => n.d)) * s / 2 / c.length)
    c.sort((a, b) => (a.p - b.p) * (c[0].arp.down ? -1 : 1)).forEach((n, i) => late.set(n, i * step))
  }
  return late
}
/** Findet gerollte Akkorde an den Zeiten: dicht nacheinander, nur aufwärts oder nur abwärts, und alle Töne bleiben noch zusammen liegen.
 *  Ein Lauf ist das nicht, da endet jeder Ton mit dem nächsten. notes nach Beginn sortiert, bpm in Vierteln.
 *  Jeder Ton eines Akkords bekommt dasselbe roll: s = Beginn, z = letzter Anschlag, up = aufwärts. */
export function findRolls(notes, bpm) {
  const gap = Math.max(0.07, Math.min(0.12, 0.2 * 60 / bpm)) // Sechzehntel sind immer weiter auseinander
  const stay = ns => { const z = ns.at(-1).s, es = ns.map(n => n.e - z); return Math.min(...es) > Math.min(0.25, Math.max(...es) / 2) }
  const mark = (ns, up) => { const roll = { s: ns[0].s, z: ns.at(-1).s, up }; for (const n of ns) n.roll = roll; return ns }
  const chain = (hs, i, d) => {
    const c = [hs[i]]
    for (let j = i + 1; j < hs.length && hs[j].s - c.at(-1).s <= gap; j++) { const n = hs[j], l = c.at(-1); if (!n.roll && n.s - l.s > 0.005 && (n.p - l.p) * d > 0 && stay([...c, n])) c.push(n) }
    return c
  }
  const found = []
  for (const h of new Set(notes.map(n => n.h))) {
    const hs = notes.filter(n => n.h === h)
    hs.forEach((n, i) => {
      // Beginnen mehrere Töne zusammen, gehört der mit der längsten Kette zur Schlange
      let best = []
      for (let j = i; j < hs.length && hs[j].s - n.s <= 0.005; j++) if (!hs[j].roll) for (const d of [1, -1]) {
        const c = chain(hs, j, d)
        if (c.length > best.length) best = Object.assign(c, { up: d > 0 })
      }
      if (best.length > 1 && best.at(-1).s - best[0].s > 0.031) found.push(mark(best, best.up))
    })
  }
  // Geht die Schlange durch beide Systeme, rollt die zweite Hand dort weiter, wo die erste aufhört
  found.sort((a, b) => a[0].s - b[0].s)
  for (const a of found) for (const b of found) {
    const d = b[0].s - a.at(-1).s
    if (a[0].h !== b[0].h && a.up === b.up && a[0].roll !== b[0].roll && d > 0.031 && d <= gap && (b[0].p - a.at(-1).p) * (a.up ? 1 : -1) > 0 && stay([...a, ...b])) mark([...a, ...b], a.up)
  }
  // MIDI verkürzt jeden Ton um seine Verspätung. In den Noten ist er so lang wie der erste.
  for (const n of notes) if (n.roll && n.q) {
    const q = n.q + (n.s - n.roll.s) * bpm / 60, f = notes.find(m => m.roll === n.roll && m.s < n.s && Math.abs(m.q - q) < 0.05)
    if (f) n.q = f.q
  }
  return notes
}
/** Beim Import: anderes Tempo für ein Rohstück. Die Töne einer Schlange folgen danach so schnell aufeinander wie vorher. */
export function retime(o, bpm) {
  const k = o.bpm / bpm, q = x => Math.round(x * 1000) / 1000, notes = findRolls(o.notes.map(n => ({ ...n })).sort((a, b) => a.s - b.s || a.p - b.p), o.bpm)
  return { ...o, bpm, bars: o.bars.map(x => q(x * k)), end: q(o.end * k), beat: q(o.beat * k), notes: notes.map(({ roll, ...n }) => ({ ...n, s: q(roll ? roll.s * k + (n.s - roll.s) * Math.min(1, k) : n.s * k), e: q(n.e * k), q: Math.round(n.q * 100) / 100 })) }
}

/** Spielt MuseScore Akkordsymbole mit, landen sie als eigene Stimme in der MIDI-Datei: der Grundton tief im Bass, der Rest über eine Oktave höher. */
function isSymbols(notes) {
  const at = new Map()
  for (const n of notes) at.set(n.s, [...(at.get(n.s) || []), n])
  return [...at.values()].every(c => { const [a, b] = c.map(n => n.p).sort((x, y) => x - y); return c.length > 2 && b - a > 12 && c.every(n => n.e === c[0].e) })
}

export async function readFile(file) {
  const buf = await file.arrayBuffer(), n = file.name.toLowerCase(), h = new Uint8Array(buf, 0, Math.min(4, buf.byteLength))
  if (!h.length) throw new Error('Die Datei ist leer.')
  const raw = h[0] === 0x4d && h[1] === 0x54 ? parseMidi(buf) : h[0] === 0x50 && h[1] === 0x4b ? parseXml(await unzip(buf)) : /\.(xml|musicxml)$/.test(n) ? parseXml(new TextDecoder().decode(buf)) : null
  if (!raw) throw new Error('Unbekanntes Format. Ich lese .mid, .musicxml und .mxl.')
  raw.title ||= file.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ')
  // Vorschlag für die Hände
  const mean = t => t.notes.reduce((a, n) => a + n.p, 0) / t.notes.length
  if (raw.tracks.length > 1) for (const t of raw.tracks) t.symbols = isSymbols(t.notes)
  const real = raw.tracks.filter(t => !t.symbols), from = real.length ? real : raw.tracks
  if (from.length === 1) raw.tracks.forEach(t => { t.hand = t === from[0] ? 'auto' : 'aus' })
  else {
    const o = [...from].sort((a, b) => b.notes.length - a.notes.length).slice(0, 2).sort((a, b) => mean(b) - mean(a))
    raw.tracks.forEach(t => { t.hand = t === o[0] ? 'R' : t === o[1] ? 'L' : 'aus' })
  }
  return raw
}

/** Dieselben Töne, gerollte Akkorde aber auf einen Schlag. */
const grips = (notes, bpm) => { const c = notes.map(n => ({ ...n })); findRolls([...c].sort((a, b) => a.s - b.s || a.p - b.p), bpm); return c.map(n => ({ ...n, s: n.roll?.s ?? n.s })) }

/** Aus Import und Handzuordnung ein speicherbares Rohstück machen. */
export function assemble(raw) {
  const notes = []
  for (const t of raw.tracks) {
    if (t.hand === 'aus') continue
    const hs = t.hand === 'auto' ? splitHands(grips(t.notes, raw.bpm)) : null
    t.notes.forEach((n, i) => notes.push({ ...n, h: hs ? hs[i] : t.hand }))
  }
  return { title: raw.title, by: raw.by || '', bpm: raw.bpm, meter: raw.meter, beat: raw.beat, bars: raw.bars, end: raw.end, pick: raw.pick || 0, notes }
}

// ---- Aufbereitung: Fingersatz, Lagen, Abschnitte ----
export function prepare(raw, { size = 'M', user = {} } = {}) {
  const song = { ...raw, notes: raw.notes.map(n => ({ ...n })).sort((a, b) => a.s - b.s || a.p - b.p) }
  if (!song.bars?.length) song.bars = [0]
  song.end = Math.max(song.end || 0, ...song.notes.map(n => n.e))
  song.hands = ['R', 'L'].filter(h => song.notes.some(n => n.h === h))
  spell(song.notes)
  findRolls(song.notes, song.bpm)
  // Ein gerollter Akkord ist ein Griff, wenn die Hand ihn umfassen kann. g = Beginn des Griffs. Ist er weiter, öffnet sie sich beim Rollen, bleibt aber in einer Lage.
  for (const r of new Set(song.notes.map(n => n.roll).filter(Boolean))) {
    for (const h of song.hands) { 
      const c = song.notes.filter(n => n.roll === r && n.h === h).sort((a, b) => a.p - b.p), one = canGrip(c.map(n => n.p), h, size)
      for (const n of c) if (one) n.g = r.s; else if (c.length < 6) n.wide = r
      if (c[0]?.wide) { c[0].edge = h === 'L' ? 5 : 1; c.at(-1).edge = h === 'L' ? 1 : 5 } // außen kleiner Finger und Daumen, weiter reicht keine Hand
    }
  }
  song.pos = {}
  song.notes.forEach((n, i) => { n.i = i; n.printed = n.lock || 0; if (user[i]) { n.lock = user[i]; n.mine = true } })
  for (const h of song.hands) {
    const ns = song.notes.filter(n => n.h === h).map(n => (n.g == null ? n : { ...n, s: n.g }))
    const f = fingerHand(ns, h, { size }), alt = fingerHand(ns.map(n => ({ ...n, lock: 0 })), h, { size, model: 'tempo' }), sc = schoolThumbs(ns, h)
    ns.forEach((n, i) => Object.assign(song.notes[n.i], { f: f[i], f2: alt[i], school: sc[i] || 0 }))
    song.pos[h] = positions(ns.map(n => (n.wide ? { ...n, s: n.wide.s } : n)), f, h, size).map(p => ({ ...p, h, notes: p.idx.map(i => ns[i].i) }))
    song.pos[h].forEach((p, k) => p.notes.forEach(i => { song.notes[i].pos = k }))
    // Anker: erste Scheibe jeder Lage
    song.pos[h].forEach(p => { for (const i of p.notes) song.notes[i].head = Math.abs((song.notes[i].g ?? song.notes[i].wide?.s ?? song.notes[i].s) - p.s) < 0.031 })
  }
  song.sections = sections(song)
  const ps = song.notes.map(n => n.p)
  song.lo = Math.min(...ps); song.hi = Math.max(...ps)
  return song
}

// Abschnitte von etwa acht Sekunden, immer ganze Takte, höchstens vier.
function sections(song) {
  const b = [...song.bars, song.end], out = []
  const n = b.length - 1, dur = song.end / n
  const step = Math.max(1, Math.min(4, Math.round(8 / dur)))
  let i = 0
  while (i < n) {
    let j = Math.min(n, i + step + (i === 0 && song.pick ? 1 : 0))
    if (n - j < step / 2) j = n
    if (song.notes.some(x => x.s >= b[i] - 0.01 && x.s < b[j] - 0.01)) out.push({ a: b[i], b: b[j], from: i, to: j - 1 })
    i = j
  }
  return out
}
export const barNo = (song, i) => i + (song.pick ? 0 : 1)
export const barName = (song, i) => (barNo(song, i) ? `Takt ${barNo(song, i)}` : 'Auftakt')
/** "1–4" für die Takte i bis j. Ein Auftakt zählt zum ersten Takt. */
export const barSpan = (song, i, j, to = '–') => { const a = Math.max(1, barNo(song, i)), b = Math.max(1, barNo(song, j)); return a < b ? a + to + b : `${a}` }
export const barAt = (song, t) => { let i = 0; while (i + 1 < song.bars.length && song.bars[i + 1] <= t + 0.02) i++; return i }

const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`
export const MOVE = { under: 'Daumen unter', over: 'drüber', shift: 'Hand rückt', stretch: 'Strecken', close: 'Zusammenziehen', jump: 'Hand versetzen', swap: 'Fingerwechsel' }
export const moveLabel = m => !m ? '' : m.type === 'over' ? `${m.f} drüber` : m.hold ? `${MOVE[m.type]}, ${m.hold} bleibt` : MOVE[m.type]

/** Ein bis zwei Sätze, warum diese Note diesen Finger hat. */
export function why(song, i, names) {
  const n = song.notes[i], P = song.pos[n.h][n.pos], nm = noteName(n.p, names, n.acc), out = []
  if (n.mine) out.push(`Finger ${n.f} hast du selbst festgelegt.`)
  else if (n.printed) out.push(`Finger ${n.f} steht so in den Noten.`)
  if (n.roll) out.push(`Gerollter Akkord: Die Töne kommen schnell nacheinander, von ${n.roll.up ? 'unten nach oben' : 'oben nach unten'}${n.wide ? '. Er ist weiter als deine Hand. Lass die ersten Töne los, wenn du sie brauchst, und halte den Klang mit dem Pedal.' : ', und alle Tasten bleiben liegen.'}`)
  const mv = P.move
  if (n.head && mv) {
    const rest = P.notes.length, dir = mv.dir > 0 ? 'nach rechts' : 'nach links'
    if (mv.type === 'under') out.push(`Der Daumen geht unter Finger ${mv.from} durch. So bekommt die Hand fünf frische Finger, ohne abzusetzen.`)
    else if (mv.type === 'over') out.push(`Finger ${mv.f} greift über den Daumen hinweg. Der Daumen war der letzte freie Finger in dieser Richtung.`)
    else if (mv.type === 'swap') out.push(`Dieselbe Taste, anderer Finger. Damit liegt die Hand schon richtig für ${plural(rest, 'den nächsten Ton', 'die nächsten Töne')}.`)
    else if (mv.type === 'stretch') out.push(`Finger ${mv.hold} bleibt auf seiner Taste liegen, die Hand öffnet sich ${dir}.`)
    else if (mv.type === 'close') out.push(`Finger ${mv.hold} bleibt auf seiner Taste liegen, die anderen rücken heran.${P.pose ? ' Danach öffnet sich die Hand in die neue Lage.' : ''}`)
    else if (mv.type === 'shift') out.push(`Die Hand rückt ${dir} nach und liegt danach wieder entspannt.`)
    else out.push(`Neue Lage: Die Hand wandert ${dir}.${mv.rest > 0.15 ? ` Zeit dafür ist da, vorher liegt eine Pause von ${mv.rest.toFixed(1).replace('.', ',')} s.` : ' Der letzte Ton davor darf dafür etwas kürzer sein.'}`)
    if (n.school === 1) out.push('Das entspricht dem Schulfingersatz dieser Tonleiter.')
  } else if (!n.mine && !n.printed) out.push(P.notes.length > 1 ? `Finger ${n.f} liegt schon auf ${nm}. Die Hand bleibt für ${P.notes.length} Töne in dieser Lage.` : `Finger ${n.f} erreicht ${nm} hier am bequemsten.`)
  if (isBlack(n.p) && n.f > 1 && n.f < 5) out.push('Schwarze Taste, langer Finger: das passt zur Form der Hand.')
  if (isBlack(n.p) && n.f === 1) out.push('Der Daumen auf einer schwarzen Taste ist sonst zu vermeiden. Hier wäre jede andere Lösung unbequemer.')
  return out.join(' ')
}
