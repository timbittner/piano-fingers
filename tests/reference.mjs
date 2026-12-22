// Lehrbuch-Fingersätze, gegen die der Rechner gemessen wird.
// Tonleitern: Standard-Konservatoriumsfingersätze (ABRSM-Konvention), eine Oktave aufwärts.
// Bewertet werden zwei Oktaven auf und ab, weil erst dann der Untersatz am Oktavton nötig ist.
const MAJ = [0, 2, 4, 5, 7, 9, 11], MIN = [0, 2, 3, 5, 7, 8, 11]
// zyklisches Muster je Tonleiterstufe, dazu Startfinger und Schlussfinger
const cyc = (pat, start, end) => ({ pat, start, end })
const RH = {
  C: cyc('1231234', 1, 5), G: cyc('1231234', 1, 5), D: cyc('1231234', 1, 5), A: cyc('1231234', 1, 5), E: cyc('1231234', 1, 5), B: cyc('1231234', 1, 5),
  F: cyc('1234123', 1, 4), Bb: cyc('4123123', 2, 4), Eb: cyc('3123412', 3, 3), Ab: cyc('3412312', 3, 3), Db: cyc('2312341', 2, 2), Gb: cyc('2341231', 2, 2),
}
const LH = {
  C: cyc('1432132', 5, 1), G: cyc('1432132', 5, 1), D: cyc('1432132', 5, 1), A: cyc('1432132', 5, 1), E: cyc('1432132', 5, 1), F: cyc('1432132', 5, 1),
  B: cyc('1321432', 4, 1), Bb: cyc('3214321', 3, 3), Eb: cyc('3214321', 3, 3), Ab: cyc('3214321', 3, 3), Db: cyc('3214321', 3, 3), Gb: cyc('4321321', 4, 4),
}
const RHm = { a: 'C', e: 'C', b: 'C', d: 'C', g: 'C', c: 'C', f: 'F' }
const LHm = { a: 'C', e: 'C', b: 'B', d: 'C', g: 'C', c: 'C', f: 'C' }
const PC = { C: 0, Db: 1, D: 2, Eb: 3, E: 4, F: 5, Gb: 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11, a: 9, e: 4, b: 11, d: 2, g: 7, c: 0, f: 5 }

const line = (ps, dt = 0.25) => ps.map((p, i) => ({ p, s: i * dt, e: (i + 1) * dt }))
function scale(name, steps, r, hand) {
  const base = PC[name] + (hand === 'R' ? 60 : 36), ps = [], fs = []
  for (let i = 0; i <= 14; i++) { ps.push(base + 12 * Math.floor(i / 7) + steps[i % 7]); fs.push(+r.pat[i % 7]) }
  fs[0] = r.start; fs[14] = r.end
  return { name, hand, notes: line([...ps, ...ps.slice(0, -1).reverse()]), f: [...fs, ...fs.slice(0, -1).reverse()] }
}
export const scales = [
  ...Object.keys(RH).map(k => scale(k, MAJ, RH[k], 'R')), ...Object.keys(LH).map(k => scale(k, MAJ, LH[k], 'L')),
  ...Object.keys(RHm).map(k => scale(k, MIN, RH[RHm[k]], 'R')), ...Object.keys(LHm).map(k => scale(k, MIN, LH[LHm[k]], 'L')),
]
const N = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
const pitch = t => { const m = /^([a-g])(#|b)?(\d)$/.exec(t); return N[m[1]] + (m[2] === '#' ? 1 : m[2] ? -1 : 0) + 12 * (+m[3] + 1) }
const ex = (name, hand, s, dt) => { const t = s.split(' ').map(x => x.split('/')); return { name, hand, notes: line(t.map(x => pitch(x[0])), dt), f: t.map(x => +x[1]) } }
export const passages = [
  ex('Fünf Töne C', 'R', 'c4/1 d4/2 e4/3 f4/4 g4/5 f4/4 e4/3 d4/2 c4/1'),
  ex('Fünf Töne C', 'L', 'c3/5 d3/4 e3/3 f3/2 g3/1 f3/2 e3/3 d3/4 c3/5'),
  ex('Fünf Töne D', 'R', 'd4/1 e4/2 f#4/3 g4/4 a4/5 g4/4 f#4/3 e4/2 d4/1'),
  ex('Arpeggio C', 'R', 'c4/1 e4/2 g4/3 c5/1 e5/2 g5/3 c6/5 g5/3 e5/2 c5/1 g4/3 e4/2 c4/1'),
  ex('Arpeggio C', 'L', 'c3/5 e3/4 g3/2 c4/1 e4/4 g4/2 c5/1 g4/2 e4/4 c4/1 g3/2 e3/4 c3/5'),
  ex('Arpeggio G', 'R', 'g3/1 b3/2 d4/3 g4/1 b4/2 d5/3 g5/5 d5/3 b4/2 g4/1 d4/3 b3/2 g3/1'),
  ex('Alberti C', 'L', 'c3/5 g3/1 e3/3 g3/1 c3/5 g3/1 e3/3 g3/1'),
  ex('Alberti G', 'L', 'b2/5 g3/1 d3/3 g3/1 b2/5 g3/1 d3/3 g3/1'),
  ex('Dreiklang gebrochen', 'R', 'c4/1 e4/3 g4/5 e4/3 c4/1 e4/3 g4/5 e4/3 c4/1'),
  ex('Menuett G', 'R', 'd5/5 g4/1 a4/2 b4/3 c5/4 d5/5 g4/1 g4/1'),
  ex('Ode', 'R', 'e4/3 e4/3 f4/4 g4/5 g4/5 f4/4 e4/3 d4/2 c4/1 c4/1 d4/2 e4/3 e4/3 d4/2 d4/2', 0.5),
  ex('Oktavbruch', 'R', 'c4/1 c5/5 d4/1 d5/5 e4/1 e5/5'),
]
