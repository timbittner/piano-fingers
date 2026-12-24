// Der Spieler: Fallnoten, Klaviatur mit Hand, Handlagen, Übemodi, Auswertung.
import { isBlack } from './fingering.js'
import { noteName, moveLabel, barAt, barNo } from './music.js'
import { db, save, tone, click, audio, midi, addTime } from './io.js'
import { icon, esc } from './ui.js'

export const COL = {
  stage: '#21474e', lane: '#1c3e45', line: '#36626a', text: '#dcebea', felt: '#b5343f',
  R: '#a3d4f7', Rb: '#6db3e6', L: '#ffc27a', Lb: '#f09d4a', ink: '#12292d', wrong: '#ff7b74', off: '#ffe45c', white: '#fbfaf6', black: '#2a2d30',
}
const WIN = 0.22 // so viele Sekunden darf ein Ton im Tempo neben dem Puls liegen
const WHITE = [0, 2, 4, 5, 7, 9, 11]
const whites = p => Math.floor(p / 12) * 7 + WHITE.filter(q => q <= p % 12).length - 1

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

  root.innerHTML = `<section class="player" aria-label="Spieler">
    <header>
      <button class="ib" data-p="exit" aria-label="Zurück">${icon('back')}</button>
      <div class="ttl"><b>${esc(o.title || song.title)}</b><span id="pl-sub"></span></div>
      <div class="seg" role="group" aria-label="Modus">${[['hoeren', 'Vorspielen'], ['warten', 'Warten'], ['tempo', 'Im Tempo']].map(([k, n]) => `<button data-mode="${k}">${n}</button>`).join('')}</div>
      <div class="seg" role="group" aria-label="Hände">${song.hands.length > 1 ? [['L', 'Links'], ['B', 'Beide'], ['R', 'Rechts']].map(([k, n]) => `<button data-hand="${k}" class="h${k}">${n}</button>`).join('') : `<span class="one">${song.hands[0] === 'R' ? 'Rechte Hand' : 'Linke Hand'}</span>`}</div>
      <div class="tempo"><button class="ib" data-rate="-1" aria-label="Langsamer">${icon('minus')}</button><output id="pl-rate"></output><button class="ib" data-rate="1" aria-label="Schneller">${icon('plus')}</button></div>
      <button class="tb" data-p="aid" id="pl-aid"></button>
      <button class="tb" data-p="staff" id="pl-staff">Noten</button>
      <div class="run"><button class="ib" data-p="redo" id="pl-redo" aria-label="Von vorn" title="Von vorn (R)">${icon('redo')}</button><button class="go" data-p="play" id="pl-play"></button></div>
    </header>
    <nav class="secs" aria-label="Abschnitte" id="pl-secs"></nav>
    <canvas id="pl-notes" height="0"></canvas>
    <div class="stage"><canvas id="pl-stage" aria-label="Fallende Noten über der Klaviatur"></canvas><p class="hint" id="pl-hint" aria-live="polite"></p><div class="pick" id="pl-pick" role="group" aria-label="Finger wählen" hidden></div></div>
    <div id="pl-res"></div>
  </section>`
  const $ = i => root.querySelector('#' + i)
  const cv = $('pl-stage'), cx = cv.getContext('2d'), nv = $('pl-notes'), nx = nv.getContext('2d')
  const mine = n => st.hand === 'B' || n.h === st.hand
  const inLoop = n => n.s >= st.a - 0.02 && n.s < st.b - 0.02

  function layout() {
    const box = cv.parentElement.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1)
    W = box.width; H = box.height
    cv.width = W * d; cv.height = H * d; cv.style.width = W + 'px'; cv.style.height = H + 'px'
    cx.setTransform(d, 0, 0, d, 0, 0)
    const [lo, hi] = range(song.lo - 1, song.hi + 1, W < 600 ? 10 : 22)
    G = geometry(lo, hi, W)
    kh = Math.min(H * 0.34, Math.max(90, G.ww * 3.6), 190)
    const nh = S.staff ? (innerHeight < 560 ? 120 : 150) : 0
    nv.style.display = nh ? 'block' : 'none'
    if (nh) { nv.width = W * d; nv.height = nh * d; nv.style.height = nh + 'px'; nx.setTransform(d, 0, 0, d, 0, 0) }
    draw()
  }

  // ---- Ablauf ----
  function reset() {
    closePick()
    const act = song.notes.filter(n => mine(n) && inLoop(n))
    groups = []
    for (const n of act) { const g = groups[groups.length - 1]; if (g && n.s - g.s <= 0.031) g.notes.push(n); else groups.push({ s: n.s, notes: [n], got: new Set(), err: 0, at: 0, lat: 0 }) }
    gi = 0; ev = song.notes.findIndex(inLoop); if (ev < 0) ev = song.notes.length
    const bars = [...song.bars, song.end]
    clicks = []
    for (let i = 0; i < bars.length - 1; i++) for (let x = bars[i], k = 0; x < bars[i + 1] - 0.05; x += song.beat, k++) if (x >= st.a - 0.01 && x < st.b - 0.02) clicks.push([x, k === 0])
    const lead = st.mode === 'tempo' ? Math.max(3, Math.round(song.meter * 60 / song.bpm / song.beat)) : 0
    for (let k = 1; k <= lead; k++) clicks.unshift([st.a - k * song.beat, k === lead])
    ci = 0
    t = st.mode === 'tempo' ? st.a - lead * song.beat - 0.15 * st.rate : st.a - 0.5
    // Warten endet erst, wenn der letzte Ton ausgeklungen ist. In der Schleife zählt das Abschnittsende.
    const out = Math.max(st.a, ...song.notes.filter(inLoop).map(n => n.e))
    tail = st.repeat ? Math.min(out, st.b) : out + 0.3
    run = { hit: new Map(), extra: [], miss: new Set(), why: new Map(), t0: 0 }
    for (const g of groups) g.at = 0
    flash = []; tags = []; down.clear()
    refreshNeed()
  }
  function refreshNeed() { need = new Set(st.mode === 'warten' && groups[gi] ? groups[gi].notes.filter(n => !groups[gi].got.has(n.p)).map(n => n.p) : []) }
  function start() {
    if (st.play) return
    audio(); $('pl-res').innerHTML = ''
    if (!run || run.done) reset()
    st.play = run.on = true; last = 0; ui()
  }
  function pause() { st.play = false; ui() }
  function again() { run = null; pause(); reset(); tv = t; start() }
  function redo() { if (run?.on) again() } // auch mitten im Durchlauf, der angefangene zählt nicht

  function step(dt) {
    used += dt
    const prev = t
    let nt = t + dt * st.rate
    if (st.mode === 'warten') {
      const g = groups[gi]
      if (g && nt >= g.s) { nt = Math.max(t, g.s); if (!g.at) g.at = performance.now() }
    }
    t = nt
    while (ci < clicks.length && clicks[ci][0] <= t + 0.03 * st.rate) {
      if ((st.mode === 'tempo' && (S.met || clicks[ci][0] < st.a)) && clicks[ci][0] >= prev - 0.1) click(clicks[ci][1], Math.max(0, (clicks[ci][0] - t) / st.rate))
      ci++
    }
    while (ev < song.notes.length && song.notes[ev].s <= t + 0.03 * st.rate) {
      const n = song.notes[ev++]
      if (n.s >= st.b - 0.02) { ev = song.notes.length; break }
      if (st.mode === 'hoeren' || (!mine(n) && song.hands.length > 1)) tone(n.p, Math.max(0.08, (n.e - n.s) / st.rate), st.mode === 'hoeren' ? 0.7 : 0.4, Math.max(0, (n.s - t) / st.rate))
    }
    if (st.mode === 'tempo') for (const g of groups) { if (g.s > t - 0.25 * st.rate) break; for (const n of g.notes) if (!run.hit.has(n.i) && !run.miss.has(n.i)) run.miss.add(n.i) }
    const over = st.mode === 'warten' ? gi >= groups.length && t >= tail : t >= st.b + 0.3
    if (over) finish()
  }

  function press(p, vel = 0.7) {
    if (dead) return
    closePick()
    down.set(p, performance.now())
    if (S.remote && p === S.remote) {
      // Einmal drücken: Start und Pause. Zweimal schnell: von vorn.
      const now = performance.now(), twice = now - tap < 400
      down.delete(p); tap = twice ? 0 : now
      if (twice) redo(); else if (st.play) pause(); else if (run?.done) again(); else start()
      return
    }
    if (!st.play || st.mode === 'hoeren') return
    if (st.mode === 'warten') {
      const g = groups[gi]
      if (!g) return
      if (need.has(p)) {
        g.got.add(p); flash.push({ p, ok: true, at: performance.now() })
        if (g.notes.every(n => g.got.has(n.p))) {
          g.lat = g.at ? performance.now() - g.at : 0
          for (const n of g.notes) run.hit.set(n.i, 0)
          t = Math.max(t, g.s); gi++
        }
        refreshNeed()
      } else if (!g.got.has(p)) { g.err++; run.extra.push({ p, t: g.s }); flash.push({ p, ok: false, at: performance.now() }) }
      return
    }
    let best = null
    const win = WIN * st.rate
    for (const g of groups) { if (g.s > t + win) break; if (g.s < t - win) continue; for (const n of g.notes) if (n.p === p && !run.hit.has(n.i) && (!best || Math.abs(n.s - t) < Math.abs(best.s - t))) best = n }
    if (best) { run.hit.set(best.i, (t - best.s) / st.rate); run.miss.delete(best.i); run.why.delete(best.i); flash.push({ p, ok: true, at: performance.now() }) } else if (t > st.a - 0.3) {
      const [k, d] = blame(p), at = performance.now()
      run.extra.push({ p, t, k }); flash.push({ p, ok: false, off: k === 'off', at })
      tags.push({ p, at, off: k === 'off', l: k === 'off' ? offBy(d) : k === 'twice' ? 'doppelt' : 'falsche Taste' })
    }
  }
  /** Warum zählt dieser Anschlag nicht? Richtige Taste zur falschen Zeit, doppelt oder falsche Taste. */
  function blame(p) {
    let near = null
    for (const g of groups) for (const n of g.notes) {
      if (n.p !== p) continue
      const d = (t - n.s) / st.rate
      if (run.hit.has(n.i)) { if (Math.abs(d) <= WIN) return ['twice'] } else if (!run.why.has(n.i) && Math.abs(d) < 0.6 && (!near || Math.abs(d) < Math.abs(near.d))) near = { i: n.i, d }
    }
    if (!near) return ['wrong']
    run.why.set(near.i, near.d)
    return ['off', near.d]
  }
  const offBy = d => `${Math.round(Math.abs(d) * 1000)} ms zu ${d > 0 ? 'spät' : 'früh'}`
  /** Alle Fehler eines Durchlaufs im Tempo als Sätze: erst die Ursache, dann Takt für Takt. */
  function reasons() {
    const list = [], name = p => noteName(p, S.names), left = run.extra.filter(e => e.k === 'wrong')
    for (const i of [...run.miss].sort((a, b) => a - b)) {
      const n = song.notes[i], d = run.why.get(i)
      if (d != null) { list.push([n.s, `${name(n.p)} ${offBy(d)}`]); continue }
      const k = left.reduce((b, e, j) => Math.abs(e.t - n.s) < 0.4 * st.rate && (b < 0 || Math.abs(e.t - n.s) < Math.abs(left[b].t - n.s)) ? j : b, -1)
      list.push([n.s, k < 0 ? `${name(n.p)} nicht gespielt` : `${name(left.splice(k, 1)[0].p)} statt ${name(n.p)}`])
    }
    for (const e of left) list.push([e.t, `${name(e.p)} zu viel`])
    for (const e of run.extra) if (e.k === 'twice') list.push([e.t, `${name(e.p)} doppelt`])
    const out = [], ds = [...run.why].filter(([i]) => run.miss.has(i)).map(x => x[1])
    for (const [w, a] of [['spät', ds.filter(d => d > 0)], ['früh', ds.filter(d => d < 0)]]) if (a.length) out.push(`${a.length === 1 ? 'Ein Ton war richtig, kam aber' : a.length + ' Töne waren richtig, kamen aber'} zu ${w}. Erlaubt sind ${WIN * 1000} ms neben dem Puls.`)
    const bars = new Map()
    for (const [s, l] of list.sort((a, b) => a[0] - b[0])) { const b = barAt(song, Math.max(st.a, s)); bars.set(b, [...(bars.get(b) || []), l]) }
    const top = [...bars].sort((a, b) => b[1].length - a[1].length).slice(0, 3).sort((a, b) => a[0] - b[0])
    for (const [b, l] of top) out.push(`Takt ${barNo(song, b)}: ${l.slice(0, 4).join(', ')}${l.length > 4 ? ` und ${l.length - 4} weitere` : ''}.`)
    if (bars.size > 3) out.push(`Dazu Fehler in ${bars.size - 3} weiteren ${bars.size === 4 ? 'Takt' : 'Takten'}.`)
    return out
  }
  const release = p => down.delete(p)

  // ---- Auswertung ----
  function finish() {
    st.play = false; run.done = true
    if (used > 1) { addTime(used); used = 0 }
    if (st.mode === 'hoeren') { ui(); if (st.repeat) again(); return }
    const total = groups.reduce((a, g) => a + g.notes.length, 0)
    const acc = st.mode === 'warten' ? groups.filter(g => !g.err).length / Math.max(1, groups.length) : run.hit.size / Math.max(1, total + run.extra.length * 0.5)
    // Fehler und Zögern je Takt
    const byBar = {}, add = (s, v) => { const b = barAt(song, s); byBar[b] = (byBar[b] || 0) + v }
    if (st.mode === 'warten') groups.forEach(g => { if (g.err) add(g.s, g.err) })
    else { for (const i of run.miss) add(song.notes[i].s, 1); for (const e of run.extra) add(Math.max(st.a, e.t), 0.5) }
    const worst = Object.entries(byBar).sort((a, b) => b[1] - a[1])[0]
    // Wie viel später kommen die Töne, an denen die Hand umgreift?
    const val = g => (st.mode === 'warten' ? g.lat / 1000 : Math.max(...g.notes.map(n => run.hit.get(n.i) ?? NaN)))
    const heads = [], rest = []
    groups.slice(1).forEach(g => { const v = val(g); if (Number.isFinite(v) && v < 6) (g.notes.some(n => n.head && n.pos > 0) ? heads : rest).push(v) })
    const mean = a => a.reduce((x, y) => x + y, 0) / a.length
    const lag = heads.length >= 2 && rest.length >= 3 ? mean(heads) - mean(rest) : 0
    const off = st.mode === 'tempo' && run.hit.size ? mean([...run.hit.values()]) : 0
    const res = { acc, mode: st.mode, hand: st.hand, rate: st.rate, a: st.a, b: st.b, whole: st.a <= (o.a ?? 0) + 0.01 && st.b >= (o.b ?? song.end) - 0.01 }
    const { note = '', ok = false, next = false, go = null } = o.onResult?.(res) || {}
    if (st.repeat && acc >= 0.9 && st.mode === 'tempo' && st.rate < 1) { st.rate = Math.min(1, +(st.rate + 0.05).toFixed(2)); toast(`${pct(acc)} getroffen. Weiter mit ${Math.round(st.rate * 100)} %.`); again(); return }
    if (st.repeat) { toast(`${pct(acc)} getroffen.`); again(); return }
    const say = []
    if (lag > (st.mode === 'warten' ? 0.35 : 0.05)) say.push(`An den Lagenwechseln kommst du im Schnitt ${Math.round(lag * 1000)} ms später als sonst. Übe dort den Griff, nicht das ganze Stück.`)
    if (Math.abs(off) > 0.05) say.push(off > 0 ? `Du bist insgesamt etwa ${Math.round(off * 1000)} ms hinter dem Puls.` : `Du bist insgesamt etwa ${Math.round(-off * 1000)} ms zu früh.`)
    if (st.mode === 'tempo') say.push(...reasons())
    else if (worst) say.push(`Die meisten Fehler liegen in Takt ${barNo(song, +worst[0])}.`)
    if (!say.length && acc >= 0.95) say.push(st.mode === 'warten' ? 'Sauber. Jetzt im Tempo.' : st.rate < 1 ? 'Sauber. Du kannst schneller werden.' : 'Sauber gespielt.')
    // Der erste Knopf ist der empfohlene Schritt
    follow = go
    const acts = [go && ['next', go[0]], ok && !go && ['exit', 'Fertig'], next && ['tempo', 'Jetzt im Tempo'], worst && ['spot', 'Stelle üben'], ['again', 'Nochmal'], (go || !ok) && ['exit', 'Fertig']].filter(Boolean)
    $('pl-res').innerHTML = `<div class="result" role="dialog" aria-label="Ergebnis"><div class="big">${pct(acc)}</div><div><b>${st.mode === 'warten' ? 'ohne Fehlgriff' : 'getroffen'}</b>${say.map(x => `<p>${x}</p>`).join('')}${note ? `<p class="won">${note}</p>` : ''}</div>
      <div class="acts">${acts.map(([k, n], i) => `<button class="${i ? 'tb' : 'go'}" data-p="${k}" data-bar="${worst?.[0] ?? ''}">${n}</button>`).join('')}</div></div>`
    ui()
  }
  const pct = x => Math.round(x * 100) + ' %'
  let tt
  function toast(m) { $('pl-hint').textContent = m; clearTimeout(tt); tt = setTimeout(() => { if (!dead) ui() }, 2600) }

  // ---- Bedienung ----
  function ui() {
    root.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === st.mode))
    root.querySelectorAll('[data-hand]').forEach(b => b.setAttribute('aria-pressed', b.dataset.hand === st.hand))
    $('pl-rate').textContent = Math.round(st.rate * 100) + ' %'
    $('pl-aid').textContent = 'Hilfe: ' + { voll: 'Hand', lage: 'Lagen', aus: 'aus' }[st.aid]
    $('pl-staff').setAttribute('aria-pressed', !!S.staff)
    $('pl-play').innerHTML = st.play ? icon('pause') + '<span>Pause</span>' : icon('play') + '<span>Start</span>'
    $('pl-redo').style.visibility = run?.on ? '' : 'hidden' // Platz bleibt frei, damit nichts springt
    const barsOf = `Takt ${barNo(song, barAt(song, st.a))} bis ${barNo(song, barAt(song, st.b - 0.05))}`
    $('pl-sub').textContent = song.bars.length > 1 ? barsOf : song.by || ''
    $('pl-secs').innerHTML = song.sections.length < 2 ? '' : `<button data-sec="all" aria-pressed="${st.a < 0.01 && st.b > song.end - 0.01}">Ganz</button>` + song.sections.map((s, i) => `<button data-sec="${i}" style="flex-grow:${s.to - s.from + 1}" aria-pressed="${Math.abs(st.a - s.a) < 0.01 && Math.abs(st.b - s.b) < 0.01}">${barNo(song, s.from)}${s.to > s.from ? '–' + barNo(song, s.to) : ''}</button>`).join('') + `<button data-p="repeat" aria-pressed="${st.repeat}">${icon('loop')} Schleife</button>`
    $('pl-hint').textContent = st.play ? '' : midi.state === 'bereit' ? '' : 'Kein Klavier verbunden. Du kannst die Tasten unten antippen.'
    if (!st.play && midi.state === 'bereit' && o.onFinger && !S.dragged) $('pl-hint').textContent = 'Tipp: Zieh einen Balken nach links oder rechts, um den Finger zu ändern.'
  }
  function setLoop(a, b) { st.a = a; st.b = b; pause(); $('pl-res').innerHTML = ''; run = null; reset(); tv = t; ui() }
  const onClick = e => {
    const b = e.target.closest('button')
    if (!b) return
    const d = b.dataset
    if (d.pf) { const i = pick?.i; closePick(); if (i != null) setFinger(i, +d.pf); return }
    closePick()
    if (d.mode) { st.mode = d.mode; setLoop(st.a, st.b) }
    if (d.hand) { st.hand = d.hand; setLoop(st.a, st.b) }
    if (d.rate) { st.rate = Math.max(0.3, Math.min(1.5, +(st.rate + d.rate * 0.05).toFixed(2))); if (st.mode === 'tempo' && st.play) { again(); return } ui() }
    if (d.sec) { if (d.sec === 'all') setLoop(0, song.end); else { const s = song.sections[d.sec]; setLoop(s.a, s.b) } }
    if (d.p === 'play') { if (st.play) pause(); else if (run?.done) again(); else start() }
    if (d.p === 'again') again()
    if (d.p === 'redo') redo()
    if (d.p === 'tempo') { st.mode = 'tempo'; st.rate = 1; setLoop(st.a, st.b); start() }
    if (d.p === 'exit') { close(); o.onExit?.() }
    if (d.p === 'next') { close(); o.onExit?.(); follow[1]() }
    if (d.p === 'repeat') { st.repeat = !st.repeat; ui() }
    if (d.p === 'aid') { st.aid = { voll: 'lage', lage: 'aus', aus: 'voll' }[st.aid]; if (!o.aid) { S.aid = st.aid; save() } ui() }
    if (d.p === 'staff') { S.staff = !S.staff; save(); layout(); ui() }
    if (d.p === 'spot') {
      const i = +d.bar, bars = [...song.bars, song.end]
      st.mode = 'warten'; st.rate = Math.min(st.rate, 0.75)
      setLoop(bars[Math.max(0, i - 1)], bars[Math.min(bars.length - 1, i + 2)]); start()
    }
  }
  const KEYS = 'awsedftgyhujkolpö'
  const onKey = e => {
    if (e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return
    if (e.type === 'keydown') {
      if (e.repeat) return
      if (e.code === 'Space') { e.preventDefault(); if (st.play) pause(); else if (run?.done) again(); else start(); return }
      if (e.key.toLowerCase() === 'r') { redo(); return }
      if (e.key === 'Escape' && pick) { closePick(); return }
      if (e.key === 'Escape') { close(); o.onExit?.(); return }
    }
    const i = KEYS.indexOf(e.key.toLowerCase())
    if (i < 0) return
    const base = st.hand === 'L' || song.hi < 62 ? 48 : 60, p = base + i
    if (e.type === 'keydown') { tone(p, 0.5); press(p) } else release(p)
  }
  function hitKey(e) {
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, top = H - kh
    if (y < top) return 0
    const all = Object.values(G.keys)
    return (y < top + kh * 0.62 && all.find(k => k.b && x >= k.x && x <= k.x + k.w) || all.find(k => !k.b && x >= k.x && x <= k.x + k.w))?.p || 0
  }
  const pDown = e => { const p = hitKey(e); if (!p) { grab(e); return } e.preventDefault(); pointers.set(e.pointerId, p); tone(p, 0.6); press(p) }
  const pUp = e => { if (pick?.id === e.pointerId) { drop(e); return } const p = pointers.get(e.pointerId); if (p) { release(p); pointers.delete(e.pointerId) } }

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
    if (pick?.drag) return
    closePick()
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, n = noteAt(x, y)
    if (!n) return
    e.preventDefault()
    if (!o.onFinger) { toast('In den Lektionen ist der Fingersatz fest. In deinen Stücken kannst du ihn ändern.'); return }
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

  // ---- Zeichnen ----
  const look = 3.4 // Sekunden Vorschau bei vollem Tempo
  const segAt = h => {
    const ps = song.pos[h]
    if (!ps?.length) return null
    if (st.mode === 'warten' && mine({ h })) { for (let k = gi; k < groups.length; k++) { const n = groups[k].notes.find(q => q.h === h); if (n) return n.pos } return ps.length - 1 }
    let i = 0
    while (i + 1 < ps.length && ps[i + 1].s - Math.min(0.4, Math.max(0.03, (ps[i + 1].s - ps[i].e) * 0.6 + 0.08)) <= tv) i++
    return i
  }
  // Lage eines Balkens auf der Bühne, null wenn er nicht zu sehen ist
  function bar(n) {
    const top = H - kh, pps = top / look, ys = top - (n.s - tv) * pps, y1 = Math.min(top, ys), y0 = top - (n.e - tv) * pps + 3
    if (y1 < 0 || y0 > top || n.e < tv) return null
    const k = G.keys[n.p], w = k.b ? k.w : Math.min(k.w * 0.78, 46), h = Math.max(14, y1 - y0)
    return { x: k.c - w / 2, y: y1 - h, w, h, y1, ys }
  }
  const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, Math.min(r, w / 2, Math.abs(h) / 2)) }
  function tipY(p, f) { const top = H - kh; return isBlack(p) ? top + kh * 0.42 : top + kh * (f === 1 ? 0.8 : f === 5 ? 0.72 : 0.66) }

  function draw() {
    if (!G) return
    const top = H - kh, pps = top / look, y = s => top - (s - tv) * pps, now = performance.now()
    cx.fillStyle = COL.stage; cx.fillRect(0, 0, W, H)
    for (const k of Object.values(G.keys)) if (k.b) { cx.fillStyle = COL.lane; cx.fillRect(k.x, 0, k.w, top) } else if ([0, 5].includes(k.p % 12)) { cx.fillStyle = COL.line; cx.fillRect(k.x, 0, 1, top) }
    // Taktstriche
    cx.font = '600 13px Figtree, sans-serif'; cx.textBaseline = 'alphabetic'; cx.textAlign = 'left'
    song.bars.forEach((b, i) => { const q = y(b); if (q > 0 && q < top) { cx.fillStyle = COL.line; cx.fillRect(0, q, W, 1); cx.fillStyle = '#8db4b6'; if (barNo(song, i) > 0) cx.fillText(barNo(song, i), 6, q - 5) } })
    // Handlagen als Felder
    const chips = []
    if (st.aid !== 'aus') for (const h of song.hands) if (mine({ h }) || st.mode === 'hoeren') song.pos[h].forEach((p, i, ps) => {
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
      if (p.move && y1 < top + 4) chips.push({ h, y: y1, x0, x1, l: moveLabel(p.move) })
    })
    // Noten
    cx.textAlign = 'center'; cx.textBaseline = 'middle'
    for (const n of song.notes) {
      if (y(n.s) < 0) break
      const q = bar(n)
      if (!q) continue
      const { x, w, h, y1 } = q, k = G.keys[n.p], act = mine(n) || st.mode === 'hoeren', held = pick?.i === n.i
      cx.globalAlpha = act ? (inLoop(n) ? 1 : 0.35) : 0.28
      cx.fillStyle = COL[n.h + (k.b ? 'b' : '')]
      rr(cx, x, y1 - h, w, h, 7); cx.fill()
      if (run?.hit.has(n.i) && st.mode === 'tempo') { cx.lineWidth = 3; cx.strokeStyle = '#fff'; cx.stroke() }
      if (run?.miss.has(n.i)) { cx.lineWidth = 3; cx.strokeStyle = run.why.has(n.i) ? COL.off : COL.wrong; cx.stroke() }
      if (held) { cx.globalAlpha = 1; cx.lineWidth = 3; cx.strokeStyle = '#fff'; cx.stroke() }
      if (held || act && y(n.s) < top + 30 && (st.aid === 'voll' || (st.aid === 'lage' && n.head))) {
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
    if (st.play || st.mode === 'warten') for (const n of song.notes) { if (n.s > tv + 0.05) break; const a = st.mode === 'hoeren' || !mine(n) ? n.e > tv && st.play : st.mode === 'tempo' && n.e > tv; if (a && inLoop(n)) lit[n.p] = { h: n.h, a: mine(n) || st.mode === 'hoeren' ? 1 : 0.45 } }
    if (st.mode === 'warten' && groups[gi]) for (const n of groups[gi].notes) if (need.has(n.p)) lit[n.p] = { h: n.h, a: 1 }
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
    if (st.aid === 'voll') for (const h of song.hands) if (mine({ h }) || st.mode === 'hoeren') hand(h, lit)
  }

  function hand(h, lit) {
    const i = segAt(h)
    if (i == null) return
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

  // Notenzeile: zeitgenau gesetzt, ohne Balken. Vorzeichen stehen direkt vor der Note.
  const flats = song.notes.filter(n => [3, 10].includes(n.p % 12)).length > song.notes.filter(n => [1, 6].includes(n.p % 12)).length
  const SH = [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [3, 0], [3, 1], [4, 0], [4, 1], [5, 0], [5, 1], [6, 0]], FL = [[0, 0], [1, -1], [1, 0], [2, -1], [2, 0], [3, 0], [4, -1], [4, 0], [5, -1], [5, 0], [6, -1], [6, 0]]
  function staff() {
    const c = nx, h = parseFloat(nv.style.height), sp = h / 19, x0 = 92, pps = 150
    const lineY = d => h / 2 - (d - 35) * sp / 2 // d = Stammtonnummer, C4 = 35
    c.fillStyle = '#fbfaf6'; c.fillRect(0, 0, W, h); c.fillStyle = c.strokeStyle = '#1b2a2d'
    for (const d of [37, 39, 41, 43, 45, 33, 31, 29, 27, 25]) c.fillRect(0, lineY(d) - 0.5, W, 1)
    c.font = `${sp * 4}px Noten`; c.textAlign = 'left'; c.textBaseline = 'alphabetic'
    const X = s => x0 + 50 + (s - tv) * pps
    for (const b of song.bars) { const x = X(b) - 14; if (x > x0 && x < W) c.fillRect(x, lineY(45), 1, lineY(25) - lineY(45)) }
    for (const n of song.notes) {
      const x = X(n.s)
      if (x > W + 20) break
      if (x < x0 - 6) continue
      const [st7, acc] = (flats ? FL : SH)[n.p % 12], d = (Math.floor(n.p / 12) - 1) * 7 + st7 + 7, y = lineY(d), q = n.q || (n.e - n.s) / song.beat, act = mine(n) || st.mode === 'hoeren'
      c.globalAlpha = act ? 1 : 0.35; c.fillStyle = c.strokeStyle = run?.miss.has(n.i) ? COL.felt : x < x0 + 46 ? '#8a9698' : n.h === 'R' ? '#1b5f92' : '#9a560f'
      const w = sp * 1.18
      for (let l = 35; l <= 35 && d === 35; l++) c.fillRect(x - w * 0.4, lineY(35) - 0.5, w * 1.8, 1)
      for (let l = 47; l <= d; l += 2) c.fillRect(x - w * 0.4, lineY(l) - 0.5, w * 1.8, 1)
      for (let l = 23; l >= d; l -= 2) c.fillRect(x - w * 0.4, lineY(l) - 0.5, w * 1.8, 1)
      c.fillText(q >= 3.6 ? '\uE0A2' : q >= 1.7 ? '\uE0A3' : '\uE0A4', x, y)
      if (acc) c.fillText(acc > 0 ? '\uE262' : '\uE260', x - sp * 1.3, y)
      if (Math.abs(q - 1.5) < 0.15 || Math.abs(q - 3) < 0.2 || Math.abs(q - 0.75) < 0.05) c.fillText('\uE1E7', x + w * 1.25, d % 2 ? y - sp / 2 : y)
      if (q < 3.6) {
        const up = d < 41 && d >= 35 || d < 29, sx = up ? x + w - 1 : x, ey = y + (up ? -1 : 1) * sp * 3.4
        c.fillRect(sx, Math.min(y, ey), 1.4, Math.abs(ey - y))
        if (q < 0.7) c.fillText(q < 0.35 ? (up ? '\uE242' : '\uE243') : up ? '\uE240' : '\uE241', sx, ey)
      }
      c.globalAlpha = 1
    }
    c.fillStyle = '#fbfaf6'; c.fillRect(0, 0, x0, h); c.fillStyle = '#1b2a2d'
    for (const d of [37, 39, 41, 43, 45, 33, 31, 29, 27, 25]) c.fillRect(0, lineY(d) - 0.5, x0, 1)
    c.fillText('\uE050', 12, lineY(39)); c.fillText('\uE062', 12, lineY(31))
    c.fillStyle = COL.felt; c.fillRect(x0 + 50 + sp * 0.55, 4, 2, h - 8)
  }

  function frame(now) {
    if (dead) return
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
    last = now
    if (st.play && !pick) step(dt)
    tv = Math.abs(t - tv) > 4 || st.mode !== 'warten' ? t : tv + (t - tv) * Math.min(1, dt * 16)
    draw()
    raf = requestAnimationFrame(frame)
  }
  function close() {
    if (dead) return
    dead = true; cancelAnimationFrame(raf); if (used > 1) addTime(used)
    ro.disconnect(); removeEventListener('keydown', onKey); removeEventListener('keyup', onKey)
    root.removeEventListener('click', onClick); midi.on = null; root.innerHTML = ''
  }
  root.addEventListener('click', onClick)
  addEventListener('keydown', onKey); addEventListener('keyup', onKey)
  cv.addEventListener('pointerdown', pDown); cv.addEventListener('pointermove', drag); for (const x of ['pointerup', 'pointercancel', 'pointerleave']) cv.addEventListener(x, pUp)
  midi.on = (p, on, v) => (on ? press(p, v) : release(p))
  const ro = new ResizeObserver(layout); ro.observe(cv.parentElement)
  reset(); tv = t; ui(); layout(); raf = requestAnimationFrame(frame)
  document.fonts?.load('20px Noten')
  return { close, st, ui, bar, get song() { return song }, get state() { return { t, gi, run, groups, st } }, press }
}
