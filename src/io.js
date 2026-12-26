// Speicher, Klang, MIDI-Ein- und Ausgabe.

// ---- Speicher ----
const KEY = 'klavier.v1'
const fresh = () => ({ set: { names: 'de', size: 'M', out: '', echo: false, aid: 'voll', staff: false, remote: 0, met: true, vol: 0.8 }, items: {}, songs: {}, fing: {}, days: {} })
let mem = fresh()
export let persistent = true
try {
  const t = localStorage.getItem(KEY)
  if (t) mem = merge(JSON.parse(t))
  localStorage.setItem(KEY + '.t', '1')
} catch { persistent = false }
function merge(o) { const f = fresh(); return { ...f, ...o, set: { ...f.set, ...o.set } } }
export const db = () => mem
export function save() { try { localStorage.setItem(KEY, JSON.stringify(mem)); return true } catch { return false } }
export const backup = () => JSON.stringify(mem)
export function restore(t) {
  const o = JSON.parse(t)
  if (!o || typeof o !== 'object' || !o.items || !o.songs) throw new Error('Das ist keine Sicherung aus dieser App.')
  mem = merge(o); save()
}
export const day = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const plusDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return day(d) }

// Zuletzt gewählte Einstellungen im Spieler. Sie liegen neben dem Lernstand, nicht darin: Gehen sie verloren, fehlt kein Fortschritt.
export const last = (() => { try { return JSON.parse(localStorage.getItem('klavier.zuletzt')) || {} } catch { return {} } })()
export const saveLast = () => { try { localStorage.setItem('klavier.zuletzt', JSON.stringify(last)) } catch { /* dann eben nur bis zum Schließen */ } }

// Wiedervorlage in wachsenden Abständen. Misslingt es, geht es morgen weiter.
const STEPS = [1, 3, 7, 16, 35]
export function record(id, ok, acc, keep = true) {
  const it = (mem.items[id] ||= { n: -1, best: 0 })
  it.best = Math.max(it.best, acc)
  it.last = day()
  if (ok && (it.n < 0 || !it.due || it.due <= day())) { it.n = Math.min(it.n + 1, STEPS.length - 1); it.due = plusDays(STEPS[it.n]) } else if (!ok && it.n >= 0 && it.due <= day()) { it.n = 0; it.due = plusDays(1) }
  if (keep) save()
  return it
}
export const passed = id => (mem.items[id]?.n ?? -1) >= 0
export const due = () => Object.entries(mem.items).filter(([, v]) => v.n >= 0 && v.due <= day()).map(([k]) => k)
export function addTime(s) { const d = day(); mem.days[d] = Math.round((mem.days[d] || 0) + s); save() }

// ---- Klang: gerechnete Klaviersaite, je vier Halbtöne ein Puffer ----
let ctx, bus
const bufs = {}, live = new Map()
export function audio() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' })
    bus = ctx.createGain()
    const c = ctx.createDynamicsCompressor()
    c.threshold.value = -14; c.ratio.value = 4
    bus.connect(c).connect(ctx.destination)
  }
  bus.gain.value = mem.set.vol
  if (ctx.state !== 'running') ctx.resume()
  return ctx
}
function buffer(p) {
  const base = Math.round(p / 4) * 4
  if (!bufs[base]) {
    const sr = 32000, f0 = 440 * 2 ** ((base - 69) / 12), len = Math.floor(sr * Math.min(5, 1.6 + 220 / f0)), b = ctx.createBuffer(1, len, sr), d = b.getChannelData(0)
    const B = 0.0004 * 2 ** ((base - 60) / 18)
    for (let k = 1; k <= 14; k++) {
      const f = k * f0 * Math.sqrt(1 + B * k * k)
      if (f > sr * 0.45) break
      const amp = (Math.sin(k * Math.PI / 7.3) ** 2 + 0.12) / k ** (1.05 + (base - 40) / 90), dec = (0.9 + k * 0.55) * (f0 / 262) ** 0.6
      for (const det of [0.9996, 1.0004]) {
        const w = 2 * Math.PI * f * det / sr, c2 = 2 * Math.cos(w)
        let y1 = Math.sin(-w + k), y2 = Math.sin(-2 * w + k), e = amp * 0.5, e2 = amp * 0.12
        const q = Math.exp(-dec * 1.7 / sr), q2 = Math.exp(-dec * 0.35 / sr)
        for (let i = 0; i < len; i++) { const y = c2 * y1 - y2; y2 = y1; y1 = y; d[i] += y * (e + e2); e *= q; e2 *= q2 }
      }
    }
    for (let i = 0; i < 900; i++) d[i] += (Math.random() - 0.5) * 0.12 * (1 - i / 900) ** 3
    let m = 0
    for (let i = 0; i < len; i++) { if (i < 60) d[i] *= i / 60; if (i > len - 2000) d[i] *= (len - i) / 2000; m = Math.max(m, Math.abs(d[i])) }
    for (let i = 0; i < len; i++) d[i] *= 0.5 / m
    bufs[base] = b
  }
  return [bufs[base], 2 ** ((p - base) / 12)]
}
/** Spielt einen Ton. dur in Sekunden, ohne dur bis stopTone. when = Verzögerung in Sekunden. */
export function tone(p, dur, vel = 0.7, when = 0) {
  if (mem.set.out && outPort()) {
    const o = outPort(), t = performance.now() + when * 1000
    o.send([0x90, p, Math.round(vel * 100)], t)
    sent.push({ p, t })
    if (dur) o.send([0x80, p, 0], t + dur * 1000)
    return
  }
  const c = audio(), [b, r] = buffer(p), s = c.createBufferSource(), g = c.createGain(), t = c.currentTime + when
  s.buffer = b; s.playbackRate.value = r
  g.gain.setValueAtTime(vel, t)
  s.connect(g).connect(bus); s.start(t)
  if (dur) { g.gain.setTargetAtTime(0, t + dur, 0.07); s.stop(t + dur + 0.6) } else { stopTone(p); live.set(p, { s, g }) }
}
export function stopTone(p) {
  if (mem.set.out && outPort()) outPort().send([0x80, p, 0])
  const n = live.get(p)
  if (n) { n.g.gain.setTargetAtTime(0, ctx.currentTime, 0.07); n.s.stop(ctx.currentTime + 0.6); live.delete(p) }
}
export function click(strong, when = 0) {
  const c = audio(), o = c.createOscillator(), g = c.createGain(), t = c.currentTime + when
  o.type = 'triangle'; o.frequency.value = strong ? 1320 : 880
  g.gain.setValueAtTime(strong ? 0.35 : 0.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.06)
  o.connect(g).connect(bus); o.start(t); o.stop(t + 0.08)
}

// ---- MIDI ----
let access = null
const sent = []
export const midi = { state: 'aus', names: [], outs: [], on: null, change: null, pedal: false }
const outPort = () => access && [...access.outputs.values()].find(o => o.id === mem.set.out || o.name === mem.set.out)
export async function connect() {
  if (!navigator.requestMIDIAccess) { midi.state = 'fehlt'; midi.change?.(); return }
  try {
    midi.state = 'fragt'; midi.change?.()
    access = await navigator.requestMIDIAccess({ sysex: false })
    access.onstatechange = scan
    scan()
  } catch { midi.state = window.top !== window ? 'rahmen' : 'verweigert'; midi.change?.() }
}
function scan() {
  const ins = [...access.inputs.values()].filter(i => i.state !== 'disconnected' && !/through/i.test(i.name || ''))
  for (const i of ins) i.onmidimessage = message
  midi.names = ins.map(i => i.name || 'MIDI-Gerät')
  midi.outs = [...access.outputs.values()].filter(o => o.state !== 'disconnected').map(o => ({ id: o.id, name: o.name || 'MIDI-Ausgang' }))
  midi.state = ins.length ? 'bereit' : 'leer'
  midi.change?.()
}
function message(e) {
  const [st, p, v] = e.data, c = st >> 4
  if (c === 9 && v > 0) {
    // Manche Klaviere schicken Töne zurück, die wir ihnen gerade gesendet haben.
    const now = performance.now()
    while (sent.length && sent[0].t < now - 400) sent.shift()
    const k = sent.findIndex(x => x.p === p && Math.abs(x.t - now) < 60)
    if (k >= 0) { sent.splice(k, 1); return }
    if (mem.set.echo) tone(p, 0, v / 127)
    midi.on?.(p, true, v / 127)
  } else if (c === 8 || c === 9) { if (mem.set.echo) stopTone(p); midi.on?.(p, false) } else if (c === 11 && p === 64) midi.pedal = v > 63
}
