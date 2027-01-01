// Fingersatz-Rechner.
//
// Modell "ergo": Regeln von Parncutt u. a. (1997) in der mehrstimmigen Fassung von
// Balliauw u. a. (2017). Die Spannweiten-Tabellen stammen aus diesem Paper, übernommen aus
// @ac-kit/media-piano-fingering (BSD-3-Clause). Suche: Viterbi mit Strahlbegrenzung über
// Akkordscheiben, Gedächtnis zwei Scheiben plus gehaltene Tasten.
//
// Modell "tempo": Geschwindigkeitsmodell aus PianoPlayer von Marco Musy (MIT). Dort sucht ein
// 9-Noten-Fenster; die Kosten hängen nur vom Fingerpaar ab, deshalb genügt hier Viterbi.

const POS = [0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12]
export const keyPos = p => 14 * Math.floor(p / 12) + POS[p % 12]
const pitchAt = x => 12 * Math.floor(x / 14) + POS.indexOf(x % 14)
export const isBlack = p => [1, 3, 6, 8, 10].includes(p % 12)

// [minPrac, minComf, minRel, maxRel, maxComf, maxPrac] je Fingerpaar, 14 Einheiten = Oktave
const REST = { 23: [1, 1, 1, 2, 5, 7], 24: [1, 1, 3, 4, 6, 8], 25: [2, 2, 5, 6, 10, 12], 34: [1, 1, 1, 2, 2, 4], 35: [1, 1, 3, 4, 6, 8], 45: [1, 1, 1, 2, 4, 6] }
const SPAN = {
  S: { 12: [-7, -5, 1, 3, 8, 10], 13: [-6, -4, 3, 6, 10, 12], 14: [-4, -2, 5, 8, 11, 13], 15: [-2, 0, 7, 10, 12, 14], ...REST, 23: [1, 1, 1, 2, 4, 6], 25: [2, 2, 5, 6, 8, 10] },
  M: { 12: [-8, -6, 1, 5, 8, 10], 13: [-7, -5, 3, 9, 12, 14], 14: [-5, -3, 5, 11, 13, 15], 15: [-2, 0, 7, 12, 14, 16], ...REST },
  L: { 12: [-10, -8, 1, 6, 9, 11], 13: [-8, -6, 3, 9, 13, 15], 14: [-6, -4, 5, 11, 14, 16], 15: [-2, 0, 7, 12, 16, 18], ...REST },
}

// Punkte je Regel. Ausgangswerte: Balliauw 2017, Tabelle 2. Danach mit tests/tune.mjs auf der Hälfte
// der Tonleitern und Lehrbuchstellen abgestimmt, gemessen auf der anderen Hälfte. * = eigene Terme.
export const WEIGHTS = {
  stretch: 1.86, small: 1.17, large: 1, weak: 0.5, threeFour: 0.27, fourBlack: 0.64,
  thumbBlack: 2.08, thumbBlackNext: 1.31, fiveBlackNext: 0.94,
  pass: 1.57, passBlack: 2, repeatOther: 1, shift: 14.3,
  posChange: 1.86, posFull: 0.96, posSize: 0.22, sameOuter: 0.95,
  move: 1.9, // * Grundpreis, wenn die Hand springt
  far: 2, // * weiter als so viele Einheiten wird ein Sprung nicht teurer: Die Hand hebt ohnehin ab
  natural: 0.44, // * je Einheit Abweichung von der entspannten Ablage (Finger auf Nachbartasten)
  pass2: 1.7, // * Untersatz direkt nach Finger 2 statt nach 3 oder 4
  pattern: 1.5, // * wiederholte Stelle weicht von ihrem Fingersatz ab
  octave: 10, // * Oktave ohne den kleinen Finger
  chord: 4, // * derselbe Akkord mit anderem Griff als sonst im Stück
  figure: 50, // * Figur, die sich direkt wiederholt, wechselt mittendrin den Fingersatz
  school: 8, // * Daumen steht in einem Tonleiterlauf anders als im Schulfingersatz
}

const NAT = { 12: 2, 13: 4, 14: 6, 15: 8, 23: 2, 24: 4, 25: 6, 34: 2, 35: 4, 45: 2 }
const sgn = hand => (hand === 'R' ? 1 : -1)

function reach(hand, a, b) {
  const [lo, hi] = a.f < b.f ? [a, b] : [b, a]
  const d = (hi.x - lo.x) * sgn(hand)
  return { k: lo.f * 10 + hi.f, d: Math.abs(d) === 3 && Math.abs(pitchAt(hi.x) - pitchAt(lo.x)) === 2 ? 2 * Math.sign(d) : d }
}

function spanCost(s, d, W, add) {
  if (d > s[4]) add('stretch', W.stretch * (d - s[4]))
  else if (d < s[1]) add('stretch', W.stretch * (s[1] - d))
  if (d < s[2]) add('small', W.small * (s[2] - d))
  else if (d > s[3]) add('large', W.large * (d - s[3]))
}

const urgency = gap => (gap <= 0.05 ? 1 : Math.max(0.05, 0.05 / gap))

function keyCost(n, W, add) {
  if (n.f === 4) add('weak', W.weak)
  if (n.f === 1 && n.b) add('thumbBlack', W.thumbBlack)
}

function pairCost(hand, S, W, a, b, gap, add) {
  if (a.f === b.f) {
    if (a.x !== b.x) add('shift', (W.move + W.shift * Math.min(W.far, Math.abs(a.x - b.x))) * urgency(gap))
    return
  }
  const { k, d } = reach(hand, a, b), s = S[k]
  const over = Math.max(s[0] - d, d - s[5], 0)
  if (over > 0) { add('shift', (W.move + W.shift * Math.min(W.far, over)) * urgency(gap)); return }
  spanCost(s, d, W, add)
  if (d > 0) add('natural', W.natural * Math.abs(d - NAT[k]))
  if (a.x === b.x) add('repeatOther', W.repeatOther)
  if (a.f === 3 && b.f === 4) add('threeFour', W.threeFour)
  const [t, v] = a.f === 3 ? [a, b] : [b, a]
  if (t.f === 3 && v.f === 4 && !t.b && v.b) add('fourBlack', W.fourBlack)
  for (const [n, m] of [[a, b], [b, a]]) if (n.b && !m.b) {
    if (n.f === 1) add('thumbBlackNext', W.thumbBlackNext)
    else if (n.f === 5) add('fiveBlackNext', W.fiveBlackNext)
  }
  if (d < 0 && (a.f === 1 || b.f === 1)) {
    const th = a.f === 1 ? a : b, fi = a.f === 1 ? b : a
    if (th.b === fi.b) add('pass', W.pass)
    else if (th.b) add('pass', W.passBlack)
    if (fi.f === 2) add('pass', W.pass2)
    if (fi.f === 5) add('pass', 3 * W.pass2)
  }
}

function tripleCost(hand, S, W, a, m, c, gap, add) {
  const u = urgency(gap)
  if (a.x === c.x) { if (a.f !== c.f) add('posChange', W.posChange); return }
  const mid = (m.x - a.x) * (c.x - m.x) > 0
  if (a.f === c.f) { if (mid) add('sameOuter', W.sameOuter); add('posSize', W.posSize * Math.abs(a.x - c.x) * u); return }
  const { k, d } = reach(hand, a, c), s = S[k]
  if (d < s[1] || d > s[4]) {
    add('posChange', W.posChange)
    if (mid && m.f === 1 && (d < s[0] || d > s[5])) add('posChange', W.posFull)
    add('posSize', W.posSize * (d < s[1] ? s[1] - d : d - s[4]) * u)
  }
}

// ---- Scheiben: Töne, die praktisch gleichzeitig beginnen ----
export function slices(notes) {
  const idx = notes.map((_, i) => i).sort((a, b) => notes[a].s - notes[b].s || notes[a].p - notes[b].p)
  const out = []
  for (const i of idx) {
    const n = notes[i], last = out[out.length - 1]
    if (last && n.s - last.s <= 0.03) {
      if (last.idx.some(j => notes[j].p === n.p)) { last.dup.push(i); continue }
      last.idx.push(i)
    } else out.push({ s: n.s, idx: [i], dup: [] })
  }
  for (const o of out) {
    o.idx.sort((a, b) => notes[a].p - notes[b].p)
    while (o.idx.length > 5) o.dup.push(...o.idx.splice(2, 1)) // mehr als fünf Tasten: mittlere fallen weg
  }
  return out
}

const COMBOS = [[], [], [], [], [], []]
for (let m = 1; m < 32; m++) { const c = [1, 2, 3, 4, 5].filter(f => m & (1 << (f - 1))); COMBOS[c.length].push(c) }

/** Liegen diese Tasten zusammen unter einer Hand? Sonst muss sie beim Rollen springen. */
export const canGrip = (ps, hand, size = 'M') => (COMBOS[ps.length] || []).some(c => {
  const fs = hand === 'R' ? c : [...c].reverse(), ks = [...ps].sort((a, b) => a - b).map((p, j) => ({ x: keyPos(p), f: fs[j] }))
  return ks.every((a, i) => ks.slice(i + 1).every(b => { const { k, d } = reach(hand, a, b), s = SPAN[size][k]; return d >= Math.max(0, s[0]) && d <= s[5] }))
})

/**
 * Fingersatz für eine Hand.
 * notes: [{p, s, e, lock?}], s/e in Sekunden bei Zieltempo. lock = fest vorgegebener Finger.
 * Ergebnis: Finger je Note, gleiche Reihenfolge.
 */
export function fingerHand(notes, hand, opt = {}) {
  if (!notes.length) return []
  const W = opt.weights || WEIGHTS
  if (opt.model !== 'tempo' && opt.school !== false) opt = { ...opt, thumbs: schoolThumbs(notes, hand) }
  const first = search(notes, hand, opt, null)
  if (opt.model === 'tempo' || !W.pattern) return first
  const hint = patternHints(notes, first, W)
  return hint.some(Boolean) ? search(notes, hand, opt, hint) : first
}

// Schulfingersätze der Tonleitern: Daumenplätze je Stufe ab Grundton (0 bis 6).
const T = { // Grundton 0 = C ... 11 = H
  R: { maj: [[0, 3], [2, 6], [0, 3], [1, 5], [0, 3], [0, 4], [3, 6], [0, 3], [2, 5], [0, 3], [1, 4], [0, 3]], min: [[0, 3], [2, 5], [0, 3], [1, 5], [0, 3], [0, 4], [2, 5], [0, 3], [2, 5], [0, 3], [1, 4], [0, 3]] },
  L: { maj: [[0, 4], [2, 6], [0, 4], [2, 6], [0, 4], [0, 4], [3, 6], [0, 4], [2, 6], [0, 4], [2, 6], [0, 3]], min: [[0, 4], [2, 6], [0, 4], [1, 5], [0, 4], [0, 4], [3, 6], [0, 4], [2, 5], [0, 4], [1, 4], [0, 3]] },
}
const STEPS = { maj: [[0, 2, 4, 5, 7, 9, 11]], min: [[0, 2, 3, 5, 7, 8, 10], [0, 2, 3, 5, 7, 8, 11], [0, 2, 3, 5, 7, 9, 11]] }

// Erkennt Läufe ab sieben Tönen in Schritten und merkt sich, wo der Daumen im Schulfingersatz steht.
// Anfang und Ende bleiben frei, dort hängt der Finger vom Zusammenhang ab.
export function schoolThumbs(notes, hand) {
  const sl = slices(notes), out = {}
  const p = sl.map(o => (o.idx.length === 1 ? notes[o.idx[0]].p : null))
  for (let i = 0; i < p.length - 1;) {
    let j = i + 1
    const dir = Math.sign(p[j] - p[i])
    const ok = k => p[k] != null && p[k - 1] != null && Math.sign(p[k] - p[k - 1]) === dir && Math.abs(p[k] - p[k - 1]) <= 3 && sl[k].s - sl[k - 1].s < 0.8
    if (!dir || !ok(j)) { i++; continue }
    while (j + 1 < p.length && ok(j + 1)) j++
    if (j - i >= 6) {
      const run = p.slice(i, j + 1), ends = [run[0] % 12, run[run.length - 1] % 12]
      let best = null
      for (const mode of ['maj', 'min']) for (const st of STEPS[mode]) for (let t = 0; t < 12; t++) {
        if (!run.every(q => st.includes((q - t + 120) % 12))) continue
        const v = (ends[0] === t ? 2 : 0) + (ends[1] === t ? 2 : 0) + (mode === 'maj' ? 0.5 : 0)
        if (!best || v > best.v) best = { v, t, mode, st }
      }
      if (best) for (let k = i + 1; k < j; k++) {
        const deg = best.st.indexOf((p[k] - best.t + 120) % 12)
        out[sl[k].idx[0]] = T[hand][best.mode][best.t].includes(deg) ? 1 : -1
      }
    }
    i = j
  }
  return out
}

// Kehrt eine Stelle wieder, soll sie denselben Fingersatz bekommen: das Muster prägt sich ein.
// Ergebnis je Note: {f, w} = Finger und was ein anderer kostet.
function patternHints(notes, f, W) {
  const sl = slices(notes), key = sl.map(o => o.idx.map(k => notes[k].p).join('.')), hint = notes.map(() => null), size = sl.map(() => 0)
  // at = Stellen, an denen dieselben Tasten dasselbe tun. Es gilt der Finger, den die meisten schon haben.
  const agree = (at, w) => sl[at[0]].idx.forEach((_, k) => {
    const c = {}
    for (const i of at) { const v = f[sl[i].idx[k]]; c[v] = (c[v] || 0) + 1 }
    const best = +Object.keys(c).sort((a, b) => c[b] - c[a])[0]
    for (const i of at) hint[sl[i].idx[k]] = { f: best, w }
  })
  const group = (m, k, i) => m.set(k, [...(m.get(k) || []), i])
  // Erst Stellen aus fünf Griffen. Ein kurzes Motiv aus vier überstimmt sie nur, wenn es deutlich häufiger vorkommt.
  for (const n of [5, 4]) {
    const same = new Map()
    for (let i = 0; i + n <= sl.length; i++) group(same, key.slice(i, i + n).join('|'), i)
    for (const at of same.values()) {
      if (at.length < 2 || n === 4 && at.some(i => at.length < 1.5 * Math.max(...size.slice(i, i + n)))) continue
      for (let j = 0; j < n; j++) { agree(at.map(i => i + j), W.pattern); if (n === 5) for (const i of at) size[i + j] = Math.max(size[i + j], at.length) }
    }
  }
  // Derselbe Akkord bekommt im ganzen Stück möglichst denselben Griff
  const chords = new Map()
  sl.forEach((o, i) => { if (o.idx.length > 1) group(chords, key[i], i) })
  for (const at of chords.values()) if (W.chord && at.length > 1) agree(at, W.chord)
  // Eine Figur aus zwei bis sechs Griffen, mindestens dreimal direkt hintereinander, läuft bis zum Schluss gleich durch, und überall im Stück gleich.
  // Ohne das rückt die Hand schon mitten in der Figur Ton für Ton zum nächsten Griff. Sie soll erst danach springen.
  const figures = new Map()
  if (W.figure) for (let i = 0; i < sl.length;) {
    let k = 2, len = 0
    for (; k <= 6; k++) { len = k; while (i + len < sl.length && key[i + len] === key[i + len - k]) len++; if (len >= 3 * k && new Set(key.slice(i, i + k)).size > 1) break }
    if (k > 6) { i++; continue }
    len -= len % k // Der angefangene Rest gehört schon zum Nächsten
    // Derselbe Kreis von Griffen heißt gleich, egal wo er beginnt
    const turn = j => [...key.slice(i + j, i + k), ...key.slice(i, i + j)].join('|')
    for (let j = 0; j < len; j++) group(figures, turn(j % k), i + j)
    i += len
  }
  for (const at of figures.values()) agree(at, W.figure)
  return hint
}

function search(notes, hand, opt, hint) {
  const S = SPAN[opt.size || 'M'], W = opt.weights || WEIGHTS, tempo = opt.model === 'tempo'
  const sl = slices(notes), res = notes.map(() => 0)
  let layer = [{ cost: 0, cur: [], p2: null, held: [], prev: null }]
  const BEAM = 60
  sl.forEach((sc, si) => {
    const keys = sc.idx.map(i => ({ i, x: keyPos(notes[i].p), b: isBlack(notes[i].p), e: notes[i].e, lock: notes[i].lock || 0, wide: notes[i].wide, edge: notes[i].edge }))
    const inner = []
    for (const strict of [true, false]) {
      for (const c of COMBOS[keys.length]) {
        const fs = hand === 'R' ? c : [...c].reverse()
        if (strict && keys.some((k, j) => k.lock && k.lock !== fs[j])) continue
        const cur = keys.map((k, j) => ({ ...k, f: fs[j] }))
        let cost = strict ? 0 : 500, ok = true
        const add = (_, v) => { cost += v }
        if (!strict) for (const n of cur) if (n.lock && n.lock !== n.f) cost += 300
        for (const n of cur) if (n.edge && n.edge !== n.f) cost += 30
        if (hint) for (const n of cur) if (hint[n.i] && hint[n.i].f !== n.f) cost += hint[n.i].w
        if (opt.thumbs) for (const n of cur) { const t = opt.thumbs[n.i]; if (t && (t === 1) !== (n.f === 1)) cost += W.school }
        for (let a = 0; a < cur.length && ok; a++) for (let b = a + 1; b < cur.length; b++) {
          const { k, d } = reach(hand, cur[a], cur[b]), s = S[k]
          const over = Math.max(s[0] - d, d - s[5], 0)
          if (over > 0 || d < 0) { if (strict) { ok = false; break } cost += 50 * (over + 1); continue }
          // Oktaven greifen 1 und 5. Die 4 nimmt nur schwarze Tasten.
          const top = cur[a].f > cur[b].f ? cur[a] : cur[b]
          if (d >= 14 && (top.f < 4 || top.f === 4 && !top.b)) cost += W.octave
          if (b === a + 1) { spanCost(s, d, W, add); if (!tempo) cost += W.natural * Math.abs(d - NAT[k]) }
        }
        if (ok) inner.push({ cur, cost })
      }
      if (inner.length) break
    }
    const next = new Map()
    for (const st of layer) {
      const held = st.held.concat(st.cur).filter(n => n.e > sc.s + 0.06)
      const lastEnd = st.cur.length ? Math.max(...st.cur.map(n => n.e)) : 0
      const start = si ? sl[si - 1].s : 0
      const gap = Math.max(0.02, sc.s - Math.max(lastEnd, start), (sc.s - start) * 0.25)
      for (const c of inner) {
        let cost = st.cost + c.cost
        const add = (_, v) => { cost += v }
        for (const h of held) for (const n of c.cur) {
          // Auch ein weiter gerollter Akkord wird der Reihe nach gespielt, nie mit demselben Finger zweimal
          if (h.wide && h.wide === n.wide && (n.f - h.f) * (n.x - h.x) * sgn(hand) <= 0) add('', 200)
          if (h.f === n.f && h.x !== n.x) add('', 25 * Math.min(1, h.e - sc.s))
          else if (h.f !== n.f && h.x !== n.x) {
            const { k, d } = reach(hand, h, n), s = S[k], over = Math.max((h.f === 1 || n.f === 1 ? s[0] : 0) - d, d - s[5], 0)
            if (over) add('', 8 * over * Math.min(1, h.e - sc.s))
          }
        }
        // Liegt der Finger schon auf der Taste, kostet er nicht noch einmal.
        if (!tempo) for (const n of c.cur) if (!st.cur.some(m => m.f === n.f && m.x === n.x)) keyCost(n, W, add)
        if (st.cur.length) {
          if (tempo) cost += tempoCost(hand, st.cur, c.cur, sc.s - start, opt.size)
          else {
            const w = 1 / (st.cur.length * c.cur.length)
            const addW = (_, v) => { cost += v * w }
            for (const a of st.cur) for (const b of c.cur) pairCost(hand, S, W, a, b, gap, addW)
            if (st.p2 && st.p2.length === 1 && st.cur.length === 1 && c.cur.length === 1) tripleCost(hand, S, W, st.p2[0], st.cur[0], c.cur[0], gap, add)
          }
        }
        const p2 = st.cur.length ? st.cur : null
        const nh = held.filter(h => !c.cur.some(n => n.f === h.f))
        const key = c.cur.map(n => n.f).join('') + '/' + (tempo ? '' : (p2 || []).map(n => n.f).join('')) + '/' + nh.map(n => n.i + ':' + n.f).join()
        const o = next.get(key)
        if (!o || cost < o.cost) next.set(key, { cost, cur: c.cur, p2, held: nh, prev: st })
      }
    }
    layer = [...next.values()].sort((a, b) => a.cost - b.cost).slice(0, BEAM)
  })
  let st = layer[0]
  if (opt.info) opt.info.cost = st.cost
  while (st && st.cur.length) { for (const n of st.cur) res[n.i] = n.f; st = st.prev }
  for (const sc of sl) for (const d of sc.dup) {
    const near = sc.idx.reduce((a, b) => (Math.abs(notes[b].p - notes[d].p) < Math.abs(notes[a].p - notes[d].p) ? b : a))
    res[d] = res[near]
  }
  return res
}

// PianoPlayer: mittlere Fingergeschwindigkeit. Handform in cm, Fingerkraft, Eignung für schwarze Tasten.
const PP = { rest: [0, -7, -2.8, 0, 2.8, 5.6], str: [0, 1.1, 1, 1.1, 0.9, 0.8], blk: [0, 0.3, 1, 1.1, 0.8, 0.7], hf: { S: 0.64, M: 0.82, L: 1 } }
function tempoCost(hand, prev, cur, dt, size = 'M') {
  const cm = 16.5 / 14, hf = PP.hf[size], g = sgn(hand)
  let c = 0
  const a0 = prev[prev.length - 1]
  for (const b of cur) {
    const want = a0.x * cm * g + (PP.rest[b.f] - PP.rest[a0.f]) * hf
    c += Math.abs(b.x * cm * g - want) / (dt + 0.1) / PP.str[b.f] / (b.b ? PP.blk[b.f] : 1)
    if (prev.length === 1 && cur.length === 1) {
      const up = (b.x - a0.x) * g
      if (a0.f === b.f && up) c += 200
      else if (a0.f > 1 && b.f > 1 && (b.f - a0.f) * up < 0) c += 200
      else if (a0.f > 1 && b.f === 1 && b.b && up > 0) c += 200
    }
  }
  return c / cur.length
}

/** Aufschlüsselung: welche Regeln kosten an Note i Punkte? Für einstimmige Umgebung. */
export function explain(notes, fingers, i, hand, size = 'M') {
  const sl = slices(notes), si = sl.findIndex(o => o.idx.includes(i))
  if (si < 0) return {}
  const at = o => o.idx.map(j => ({ x: keyPos(notes[j].p), b: isBlack(notes[j].p), f: fingers[j], e: notes[j].e }))
  const cur = at(sl[si]), out = {}, S = SPAN[size]
  const add = (k, v) => { out[k] = (out[k] || 0) + v }
  const me = cur[sl[si].idx.indexOf(i)]
  keyCost(me, WEIGHTS, add)
  if (si) {
    const pr = at(sl[si - 1]), gap = Math.max(0.02, sl[si].s - Math.max(...pr.map(n => n.e)), (sl[si].s - sl[si - 1].s) * 0.25)
    for (const a of pr) pairCost(hand, S, WEIGHTS, a, me, gap, add)
  }
  return out
}

/** Gesamtkosten, wenn Note i den Finger f bekommt, im Umfeld von ±7 Scheiben. */
export function alternatives(notes, fingers, i, hand, size = 'M') {
  const sl = slices(notes), si = sl.findIndex(o => o.idx.includes(i))
  if (si < 0) return []
  const lo = Math.max(0, si - 7), hi = Math.min(sl.length - 1, si + 7), ids = []
  for (let k = lo; k <= hi; k++) ids.push(...sl[k].idx)
  const edge = new Set([...sl[lo].idx, ...sl[hi].idx])
  const out = []
  for (let f = 1; f <= 5; f++) {
    const sub = ids.map(j => ({ ...notes[j], lock: j === i ? f : (notes[j].lock || (edge.has(j) ? fingers[j] : 0)) }))
    const info = {}
    const r = search(sub, hand, { size, info }, null)
    out.push({ f, cost: info.cost, path: ids.map((j, q) => [j, r[q]]) })
  }
  const min = Math.min(...out.map(o => o.cost))
  return out.map(o => ({ ...o, extra: o.cost - min })).sort((a, b) => a.cost - b.cost)
}

// ---- Handlagen ----
const OFF = [0, 0, 2, 4, 6, 8] // entspannte Fingerabstände in Tasteneinheiten

/**
 * Fasst Noten zu Handlagen zusammen. Eine Lage = jeder Finger hat genau eine Taste.
 * Ergebnis: [{s, e, keys:{finger: pitch}, hold, full, pose, move, idx}]
 * move beschreibt den Weg in diese Lage, hold die Taste, auf der ein Finger dabei liegen bleibt.
 * pose gilt nur für den ersten Ton: die Hand ist kurz enger, bevor sie sich neu öffnet.
 */
export function positions(notes, fingers, hand, size = 'M') {
  const sl = slices(notes), S = SPAN[size], out = []
  let seg = null
  const pair = (g, p, n) => {
    const x = keyPos(p), y = keyPos(n.p)
    if (g === n.f) return x === y
    if (x === y) return false
    const { k, d } = reach(hand, { x, f: g }, { x: y, f: n.f }), s = S[k]
    return d >= Math.max(1, s[1]) && (d <= s[4] || Math.abs(p - n.p) === 2) // Ein Ganzton passt immer, auch E-Fis zwischen 3 und 4
  }
  const fits = (keys, ns) => ns.every(n => Object.entries(keys).every(([g, p]) => pair(+g, p, n)))
  sl.forEach((o, si) => {
    const ns = o.idx.map(i => ({ i, p: notes[i].p, f: fingers[i], s: notes[i].s, e: notes[i].e }))
    const all = o.idx.concat(o.dup), end = Math.max(...all.map(i => notes[i].e))
    if (seg && fits(seg.keys, ns)) {
      let keep = true
      if (!fits(seg.hold, ns)) {
        // Der liegende Finger wird woanders gebraucht. Lag er lange, ist das ein eigener Wechsel.
        const own = ns.some(n => seg.hold[n.f])
        if (own && Object.keys(seg.keys).length >= 3) keep = false
        else { if (!own) { seg.lost = seg.hold; seg.till = o.s; seg.early = { ...seg.keys } } seg.hold = {} } // geht er selbst gleich weiter, wandert die ganze Hand
      }
      if (keep) { ns.forEach(n => { seg.keys[n.f] = n.p }); seg.e = Math.max(seg.e, end); seg.idx.push(...all); return }
    }
    const prev = seg, a = prev ? sl[si - 1].idx.map(i => ({ p: notes[i].p, f: fingers[i], e: notes[i].e })) : []
    seg = { s: o.s, e: end, keys: {}, hold: {}, idx: [...all], move: null, a, b: ns }
    ns.forEach(n => { seg.keys[n.f] = n.p })
    // Als Anker liegen bleiben kann ein Finger von Ton zu Ton. Für einen ganzen Akkord wird die Hand neu aufgelegt.
    if (a.length === 1 && ns.length === 1 && o.s - a[0].e < 0.25 && !seg.keys[a[0].f] && fits({ [a[0].f]: a[0].p }, ns)) seg.hold = { [a[0].f]: a[0].p }
    out.push(seg)
  })
  out.forEach((q, i) => {
    q.full = fillKeys({ ...q.hold, ...q.keys }, hand)
    if (i) q.move = moveType(hand, out[i - 1], q)
    if (q.move?.type === 'close' && q.lost) q.pose = { till: q.till, full: { ...q.lost, ...q.early } }
  })
  for (const q of out) { delete q.a; delete q.b; delete q.lost; delete q.till; delete q.early }
  return out
}

/**
 * under/over/swap: Griff am Daumen oder Fingerwechsel.
 * stretch/close: ein Finger (hold) bleibt liegen, die Hand wird weiter oder enger.
 * shift/jump: die ganze Hand wandert, ein Stück oder weit.
 */
function moveType(hand, prev, q) {
  const g = sgn(hand), { a, b } = q, rest = q.s - Math.max(...a.map(n => n.e)), x = a[0], y = b[0], base = { f: y.f, from: x.f }
  const both = [1, 2, 3, 4, 5].filter(f => prev.full[f] && q.full[f]), way = both.reduce((c, f) => c + keyPos(q.full[f]) - keyPos(prev.full[f]), 0) / Math.max(1, both.length)
  const wander = type => ({ type, ...base, dir: Math.sign(way) || 1, rest })
  if (rest >= 0.25) return wander('jump')
  if (a.length === 1 && b.length === 1) {
    const d = (keyPos(y.p) - keyPos(x.p)) * g
    if (x.f > 1 && y.f === 1 && d > 0 && d <= 8) return { type: 'under', f: 1, from: x.f }
    if (x.f === 1 && y.f > 1 && d < 0 && d >= -8) return { type: 'over', f: y.f, from: 1 }
    if (x.p === y.p) return { type: 'swap', ...base }
  }
  const old = { ...prev.hold, ...prev.keys }, now = { ...q.hold, ...q.keys }, wide = o => { const k = Object.values(o).map(keyPos); return Math.max(...k) - Math.min(...k) }
  const stay = [a.find(n => now[n.f] === n.p)?.f, ...Object.keys(now).map(Number).filter(f => old[f] === now[f])].find(Boolean)
  if (stay) {
    const p = now[stay], m = b.find(n => n.f !== stay) || y, far = Math.abs(keyPos(m.p) - keyPos(p)) - Math.abs(keyPos(prev.full[m.f] ?? m.p) - keyPos(p))
    return { type: (wide(q.full) - wide(prev.full) || far) > 0 ? 'stretch' : 'close', ...base, hold: stay, dir: Math.sign(keyPos(m.p) - keyPos(p)) || 1 }
  }
  const l = q.lost && +Object.keys(q.lost)[0]
  if (l && Math.abs(keyPos(y.p) - keyPos(q.lost[l])) < Math.abs(keyPos(prev.full[y.f] ?? y.p) - keyPos(q.lost[l]))) return { type: 'close', ...base, hold: l, dir: Math.sign(way) || 1 }
  return wander(Math.abs(way) <= 4.5 ? 'shift' : 'jump')
}

// Nicht benutzte Finger liegen auf den nächsten freien weißen Tasten.
export function fillKeys(keys, hand) {
  const g = sgn(hand), full = { ...keys }, have = Object.keys(keys).map(Number).sort()
  const step = (p, d) => { do p += d; while (isBlack(p)); return p }
  for (let f = 1; f <= 5; f++) if (!full[f]) {
    const lo = have.filter(q => q < f).pop(), hi = have.find(q => q > f)
    if (lo && hi) {
      const x = keyPos(keys[lo]) + (keyPos(keys[hi]) - keyPos(keys[lo])) * (f - lo) / (hi - lo)
      let best = null
      for (let p = Math.min(keys[lo], keys[hi]) + 1; p < Math.max(keys[lo], keys[hi]); p++) {
        if (Object.values(full).includes(p)) continue
        const c = Math.abs(keyPos(p) - x) + (isBlack(p) ? 1.2 : 0)
        if (!best || c < best.c) best = { p, c }
      }
      if (best) full[f] = best.p
    } else {
      let q = lo || hi, p = keys[q]
      while (q !== f) { const d = f > q ? 1 : -1; p = step(p, d * g); q += d }
      full[f] = p
    }
  }
  return full
}

// ---- Handtrennung für Dateien mit nur einer Spur ----
export function splitHands(notes) {
  const sl = slices(notes), nk = o => o.idx.length
  let layer = [{ c: 0, L: 50, R: 69, tl: -9, tr: -9, prev: null, k: 0 }]
  sl.forEach(o => {
    const ps = o.idx.map(i => notes[i].p), nx = new Map()
    for (const st of layer) for (let k = 0; k <= nk(o); k++) {
      const l = ps.slice(0, k), r = ps.slice(k)
      let c = st.c
      const cost = (a, m, t) => {
        if (!a.length) return m
        const mid = (a[0] + a[a.length - 1]) / 2, w = a[a.length - 1] - a[0]
        c += Math.max(0, w - 12) * 6 + w * 0.15 + Math.abs(mid - m) * 0.45 / (1 + Math.max(0, o.s - t))
        return m * 0.35 + mid * 0.65
      }
      const L = cost(l, st.L, st.tl), R = cost(r, st.R, st.tr)
      if (l.length) c += Math.max(0, l[l.length - 1] - 62) * 0.5
      if (r.length) c += Math.max(0, 57 - r[0]) * 0.5
      if (L > R - 4) c += (L - R + 4) * 0.8
      const key = `${Math.round(L)}|${Math.round(R)}`, q = nx.get(key)
      if (!q || c < q.c) nx.set(key, { c, L, R, tl: l.length ? o.s : st.tl, tr: r.length ? o.s : st.tr, prev: st, k })
    }
    layer = [...nx.values()].sort((a, b) => a.c - b.c).slice(0, 60)
  })
  const hands = notes.map(() => 'R')
  let st = layer[0]
  for (let i = sl.length - 1; i >= 0; i--, st = st.prev) {
    const lim = st.k ? notes[sl[i].idx[st.k - 1]].p : -1
    for (const j of sl[i].idx.concat(sl[i].dup)) hands[j] = notes[j].p <= lim ? 'L' : 'R'
  }
  return hands
}
