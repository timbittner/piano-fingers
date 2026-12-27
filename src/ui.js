// Kleine Bausteine: Symbole, Maskierung, Klaviaturbild als SVG.
import { isBlack } from './fingering.js'
import { parsePitch, noteName } from './music.js'

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const P = {
  back: '<path d="M15 5l-7 7 7 7"/>', play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>', pause: '<path d="M8 6v12M16 6v12" stroke-width="3.5"/>',
  plus: '<path d="M12 6v12M6 12h12"/>', minus: '<path d="M6 12h12"/>', loop: '<path d="M17 3l3 3-3 3M20 6H8a4 4 0 0 0-4 4v1M7 21l-3-3 3-3M4 18h12a4 4 0 0 0 4-4v-1"/>',
  redo: '<path d="M4.5 4.5v5h5M5 9.5a8 8 0 1 1-1 4"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5" stroke-width="3"/>', lock: '<path d="M7 11V8a5 5 0 0 1 10 0v3"/><rect x="5" y="11" width="14" height="9" rx="2" fill="currentColor"/>', gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.3"/><circle cx="9" cy="17" r="2.3"/>', file: '<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>',
}
export const icon = n => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`

const W7 = [0, 2, 4, 5, 7, 9, 11], wi = p => Math.floor(p / 12) * 7 + W7.filter(q => q <= p % 12).length - 1

/** Klaviaturbild. groups: [{hand, keys:{finger: pitch}, ghost}], marks: {pitch: 'frage'} */
export function keyboardSvg({ lo, hi, groups = [], move, mark, names = 'de', label = '' }) {
  while (isBlack(lo)) lo--
  while (isBlack(hi)) hi++
  const a = wi(lo), n = wi(hi) - a + 1, w = 40, h = 150, bh = 94, X = p => (wi(p) - a) * w, c = p => isBlack(p) ? X(p) + w : X(p) + w / 2
  let s = '', b = '', t = ''
  for (let p = lo; p <= hi; p++) if (isBlack(p)) b += `<rect x="${X(p) + w - 12}" y="6" width="24" height="${bh}" rx="4" class="kb${mark === p ? ' km' : ''}"/>`
  else s += `<rect x="${X(p) + 0.75}" y="6" width="${w - 1.5}" height="${h - 6}" rx="5" class="kw${mark === p ? ' km' : ''}"/><text x="${c(p)}" y="${h - 9}" class="kn">${noteName(p, names)}</text>`
  const at = (p, f) => [c(p), isBlack(p) ? 62 : f === 1 ? 111 : f === 5 ? 108 : 104]
  for (const g of groups) for (const [f, p] of Object.entries(g.keys)) { const [x, y] = at(p, +f); t += `<g class="tip ${g.hand}${g.ghost ? ' ghost' : ''}"><circle cx="${x}" cy="${y}" r="15"/><text x="${x}" y="${y + 6}">${f}</text></g>` }
  if (move) { const [x, y] = at(move.a, move.fa), [u, v] = at(move.b, move.fb), up = move.low ? 34 : -50, d = Math.sign(u - x); t = `<path class="arc" d="M${x + d * 8} ${y + (move.low ? 12 : -12)}Q${(x + u) / 2} ${(y + v) / 2 + up} ${u - d * 5} ${v + (move.low ? 17 : -17)}" marker-end="url(#ar)"/>` + t }
  return `<svg class="kbd" style="--n:${n}" viewBox="0 0 ${n * w} ${h + 6}" role="img" aria-label="${esc(label)}"><defs><marker id="ar" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="arh"/></marker></defs><rect width="${n * w}" height="${h}" class="kbg"/>${s}${b}<rect width="${n * w}" height="7" class="felt"/>${t}</svg>`
}

/** Handbild einer Lektion: fig = {hand, keys:'c4 d4 - - -', to, move} */
export function figure(fig, names) {
  const read = t => Object.fromEntries((t || '').split(' ').map((x, i) => [i + 1, x]).filter(([, x]) => x && x !== '-').map(([f, x]) => [f, parsePitch(x)]))
  const A = read(fig.keys), B = read(fig.to), all = [...Object.values(A), ...Object.values(B)], groups = [{ hand: fig.hand, keys: A }]
  let move
  if (fig.to) {
    groups.push({ hand: fig.hand, keys: B, ghost: true })
    const g = fig.hand === 'R' ? 1 : -1, near = Object.entries(A).sort((x, y) => (y[1] - x[1]) * g)[0]
    if (fig.move === 'under') move = { a: near[1], fa: +near[0], b: B[1], fb: 1, low: true }
    else if (fig.move === 'over') move = { a: A[1], fa: 1, b: B[3], fb: 3 }
    else move = { a: A[1], fa: 1, b: B[1], fb: 1 }
  }
  return keyboardSvg({ lo: Math.min(...all) - 1, hi: Math.max(...all) + 1, groups, move, names, label: `${fig.hand === 'R' ? 'Rechte' : 'Linke'} Hand: ${Object.entries(A).map(([f, p]) => `Finger ${f} auf ${noteName(p, names)}`).join(', ')}` })
}

/** Griffe untereinander, jeder Finger unter seiner Taste: steps = {hand, grips:['c4/1 e4/3 g4/5', ...]}. Der Pfeil zeigt, welcher Finger die Taste übernimmt. */
export function ladder({ hand, grips }, names) {
  const G = grips.map(g => g.split(' ').map(x => { const [k, f] = x.split('/'); return { p: parsePitch(k), f: +f } })), all = G.flat().map(x => x.p)
  const lo = Math.min(...all), hi = Math.max(...all), a = wi(lo), n = wi(hi) - a + 1, w = 46, h = 92, row = 74, X = p => (wi(p) - a) * w, c = p => X(p) + w / 2, y = i => h + 40 + i * row
  let s = '', b = '', t = ''
  for (let p = lo; p <= hi; p++) if (isBlack(p)) b += `<rect x="${X(p) + w - 13}" y="6" width="26" height="46" rx="4" class="kb"/>`
  else s += `<rect x="${X(p) + 0.75}" y="6" width="${w - 1.5}" height="${h - 6}" rx="5" class="kw"/><text x="${c(p)}" y="${h - 12}" class="kn">${noteName(p, names)}</text>`
  G.forEach((g, i) => {
    t += `<path class="hold" d="M${c(g[0].p)} ${y(i)}H${c(g.at(-1).p)}"/>`
    for (const { p, f } of g) {
      const old = G[i - 1]?.some(x => x.p === p)
      if (old) t += `<path class="arc" d="M${c(p)} ${y(i - 1) + 20}V${y(i) - 23}" marker-end="url(#ar)"/>`
      t += `<g class="tip ${hand}${i && !old ? ' new' : ''}"><circle cx="${c(p)}" cy="${y(i)}" r="16"/><text x="${c(p)}" y="${y(i) + 6}">${f}</text></g>`
    }
  })
  const say = G.map(g => g.map(x => `${noteName(x.p, names)} mit ${x.f}`).join(', ')).join('. Dann ')
  return `<svg class="kbd ladder" viewBox="0 0 ${n * w} ${y(G.length - 1) + 22}" role="img" aria-label="${hand === 'R' ? 'Rechte' : 'Linke'} Hand: ${say}"><defs><marker id="ar" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="arh"/></marker></defs><rect width="${n * w}" height="${h}" class="kbg"/>${s}${b}<rect width="${n * w}" height="7" class="felt"/>${t}</svg>`
}
