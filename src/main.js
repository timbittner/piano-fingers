// Ansichten und Navigation.
import { UNITS, LESSONS, SOURCES } from './path.js'
import { SONGS, LEVEL } from './songs.js'
import { fromShort, prepare, readFile, assemble, noteName, why, barSpan, barAt, moveLabel, parsePitch } from './music.js'
import { alternatives, isBlack } from './fingering.js'
import { db, save, persistent, backup, restore, record, passed, due, day, midi, connect, tone, last, saveLast } from './io.js'
import { openPlayer, COL } from './player.js'
import { createStream } from './stream.js'
import { esc, icon, keyboardSvg, figure, ladder } from './ui.js'

const app = document.getElementById('app'), stage = document.getElementById('play')
const V = { tab: 'heute', arg: null, fs: { id: 'ode', hand: 'R', page: 0, note: null } }
let player = null, pending = null
const S = () => db().set
const handName = h => (h === 'R' ? 'Rechts' : 'Links')

// ---- Stücke ----
const cache = new Map()
const raws = () => [...SONGS.map(d => ({ ...fromShort(d), builtin: true })), ...Object.entries(db().songs).map(([id, s]) => ({ ...s, id }))]
const rawOf = id => { const d = SONGS.find(s => s.id === id); return d ? { ...fromShort(d), builtin: true } : db().songs[id] && { ...db().songs[id], id } }
function song(id) {
  const k = S().size + JSON.stringify(db().fing[id] || {})
  if (cache.get(id)?.k !== k) { const r = rawOf(id); if (!r) return null; cache.set(id, { k, s: prepare(r, { size: S().size, user: db().fing[id] }) }) }
  return cache.get(id).s
}
/** Eigenen Finger merken, f = 0 löscht ihn. Gibt das neu berechnete Stück zurück. */
function setFinger(id, i, f) {
  const m = (db().fing[id] ||= {})
  if (f) m[i] = f; else delete m[i]
  if (!Object.keys(m).length) delete db().fing[id]
  save()
  return song(id)
}
const drill = (l, i) => prepare({ ...fromShort({ ...l.d[i], id: l.id + i }), title: l.d[i].t, by: l.title }, { size: S().size })

// Übeweg eines Stücks: Abschnitt mal Schritt
const STEPS = [['R', 'Rechts', { hand: 'R', mode: 'warten' }], ['L', 'Links', { hand: 'L', mode: 'warten' }], ['B', 'Zusammen', { hand: 'B', mode: 'warten' }], ['T6', 'Tempo 60 %', { hand: 'B', mode: 'tempo', rate: 0.6 }], ['T9', 'Tempo 90 %', { hand: 'B', mode: 'tempo', rate: 0.9 }]]
const stepsOf = s => (s.hands.length > 1 ? STEPS : STEPS.filter(x => x[0] === s.hands[0] || x[0][0] === 'T').map(x => (x[0][0] === 'T' ? [x[0], x[1], { ...x[2], hand: s.hands[0] }] : x)))
const cell = (id, i, k) => `s:${id}:${i}:${k}`
function nextCell(s, id) { for (let i = 0; i < s.sections.length; i++) for (const st of stepsOf(s)) if (!passed(cell(id, i, st[0]))) return [i, st[0]]; return null }

// ---- Lektionen ----
const lessonDone = l => (l.d || []).every((_, i) => passed(`d:${l.id}:${i}`)) && (l.z || []).every((_, i) => passed(`z:${l.id}:${i}`))
const nextLesson = () => LESSONS.find(l => !lessonDone(l))

// Tagesziel in Minuten, dieselbe Zahl wie im Wochenbild
const GOAL = 15
const minutes = (d = new Date()) => Math.round((db().days[day(d)] || 0) / 60)
function goal() {
  const m = minutes(), ok = m >= GOAL
  return `<div class="goal${ok ? ' ok' : ''}" role="img" aria-label="Heute ${m} von ${GOAL} Minuten gespielt${ok ? ', Ziel erreicht' : ''}"><span>${ok ? icon('check') : ''}<b>${m}</b> / ${GOAL} min</span><i><i style="width:${Math.min(100, m / GOAL * 100)}%"></i></i></div>`
}

/** Klavier-Knopf in der Kopfzeile */
function chip() {
  const t = { bereit: midi.names[0], leer: 'Klavier anschließen', fehlt: 'Kein MIDI im Browser', verweigert: 'MIDI nicht erlaubt', rahmen: 'Vorschau ohne MIDI', fragt: 'Verbinde …', aus: 'Klavier verbinden' }[midi.state]
  return `<button class="midi ${midi.state}" data-a="midi"><i></i>${esc(t)}</button>`
}
function render() {
  app.innerHTML = `<header class="top"><nav aria-label="Bereiche">${[['heute', 'Heute'], ['pfad', 'Lernpfad'], ['stuecke', 'Stücke'], ['fingersatz', 'Fingersatz']].map(([k, n]) => `<a href="#${k}" ${V.tab === k ? 'aria-current="page"' : ''}>${n}</a>`).join('')}</nav>${goal()}
    ${chip()}<button class="ib" data-a="settings" aria-label="Einstellungen">${icon('gear')}</button></header><main>${({ heute, pfad, stuecke, fingersatz }[V.tab] || heute)()}</main>`
}

// ---- Heute ----
const SHOW = 5 // so viele stehen auf einmal da, Geschafftes macht Platz für das nächste
/** Vorübungen gehen in einer großen Übung auf. Hat die eine Auffrischung überstanden, fallen sie weg. Misslingt sie später, steht n wieder auf 0, und sie kommen zurück. */
const absorbed = l => !!l.into && (db().items['d:' + l.into]?.n ?? -1) >= 1
function dueList() {
  const out = [], songs = {}
  for (const k of due()) {
    const [t, id, i, st] = k.split(':')
    if (t === 'd') { const l = LESSONS.find(q => q.id === id); if (l?.d?.[i] && !absorbed(l)) out.push({ k, n: l.d[i].t, s: l.title, a: `data-a="drill" data-l="${id}" data-i="${i}" data-m="tempo"` }) }
    // je Abschnitt nur der weiteste Schritt
    if (t === 's') { const key = id + i, o = STEPS.findIndex(x => x[0] === st); if (!songs[key] || songs[key].o < o) songs[key] = { o, k, id, i, st } }
  }
  for (const q of Object.values(songs)) { const s = song(q.id); if (s?.sections[q.i]) out.push({ k: q.k, n: s.title, s: secName(s, +q.i) + ', ' + STEPS[q.o][1], a: `data-a="cell" data-id="${esc(q.id)}" data-i="${q.i}" data-k="${q.st}"` }) }
  // Übungen in der Reihenfolge des Lernpfads, die frühesten und damit leichtesten zuerst. Danach Stücke, am längsten fällige zuerst.
  const at = k => { const [t, id, i] = k.split(':'); return t === 'd' ? LESSONS.findIndex(l => l.id === id) * 100 + +i : Infinity }, since = k => db().items[k].due
  return out.sort((a, b) => (at(a.k) === at(b.k) ? since(a.k).localeCompare(since(b.k)) : at(a.k) - at(b.k)))
}
/** Was davon dasteht: vorn die leichtesten Übungen, dann die schwerste, zuletzt ein Stück. Fehlt eine Sorte, füllt die andere auf. */
function pickDue(d) {
  const dr = d.filter(x => x.k[0] === 'd'), so = d.filter(x => x.k[0] === 's'), ns = Math.min(so.length, Math.max(1, SHOW - dr.length)), nd = SHOW - ns
  return [...(dr.length > nd ? [...dr.slice(0, nd - 1), dr.at(-1)] : dr), ...so.slice(0, ns)]
}
const secName = (s, i) => `Takt ${barSpan(s, s.sections[i].from, s.sections[i].to, ' bis ')}`
function currentSong() {
  const id = db().set.lastSong || 'ode', s = song(id)
  return s ? { id, s, n: nextCell(s, id) } : { id: 'ode', s: song('ode'), n: nextCell(song('ode'), 'ode') }
}
function heute() {
  const l = nextLesson(), d = dueList(), c = currentSong(), week = [...Array(7)].map((_, i) => { const x = new Date(); x.setDate(x.getDate() - 6 + i); return [x.toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', ''), minutes(x)] }), max = Math.max(GOAL, ...week.map(x => x[1]))
  return `<section class="hero"><div><p class="kick">${l ? esc(l.unit.title) : 'Lernpfad geschafft'}</p><h1>${l ? esc(l.title) : 'Zeit für eigene Stücke'}</h1><p>${l ? esc(l.text[0]) : 'Öffne ein Stück aus MuseScore und geh den Fingersatz selbst durch.'}</p>
    <button class="go big" ${l ? `data-a="lesson" data-l="${l.id}"` : 'data-a="tab" data-t="stuecke"'}>${icon('play')}<span>${l ? 'Lektion öffnen' : 'Zu den Stücken'}</span></button></div>${l ? figure(l.fig, S().names) : ''}</section>
  <section class="wrap two"><div><h2>Heute üben</h2><p class="mut">Etwa ${GOAL} Minuten. Erst auffrischen, dann Neues, dann ein Stück.</p><ol class="plan">
    <li><div><b>Auffrischen</b>${d.length ? `<small class="cnt">${d.length > SHOW ? `${SHOW} von ${d.length}` : d.length} fällig</small>` : '<p class="mut">Heute ist nichts fällig. Geübtes kommt nach 1, 3, 7, 16 und 35 Tagen wieder.</p>'}</div>${pickDue(d).map(x => `<button class="row" ${x.a}><span><b>${esc(x.n)}</b><small>${esc(x.s)}</small></span>${icon('play')}</button>`).join('')}</li>
    ${l ? `<li><div><b>Neue Lektion</b></div><button class="row" data-a="lesson" data-l="${l.id}"><span><b>${esc(l.title)}</b><small>${l.d?.length || 0} Übungen${l.z ? `, ${l.z.length} ${l.z.length > 1 ? 'Fragen' : 'Frage'}` : ''}</small></span>${icon('play')}</button></li>` : ''}
    <li><div><b>Stück</b></div><button class="row" ${c.n ? `data-a="cell" data-id="${esc(c.id)}" data-i="${c.n[0]}" data-k="${c.n[1]}"` : `data-a="song" data-id="${esc(c.id)}"`}><span><b>${esc(c.s.title)}</b><small>${c.n ? `${secName(c.s, c.n[0])}, ${stepsOf(c.s).find(x => x[0] === c.n[1])[1]}` : 'Ganz durchspielen'}</small></span>${icon('play')}</button></li>
    <li><div><b>Zum Weiterspielen</b></div><button class="row" data-a="endlos"><span><b>Endlos</b><small>Akkordfolgen ohne Schluss. Hände, Töne und Warten stellst du oben ein.</small></span>${icon('play')}</button></li></ol></div>
  <aside><h2>Letzte 7 Tage</h2><div class="week" role="img" aria-label="Übeminuten: ${week.map(x => x.join(' ')).join(', ')}">${week.map(([n, m]) => `<div><em>${m || ''}</em><i class="${m < GOAL ? 'low' : ''}" style="height:${m ? Math.max(6, m / max * 96) : 0}px"></i><span>${n}</span></div>`).join('')}</div><p class="mut">Gespielte Minuten je Tag, blass unter ${GOAL}. Kurz und täglich schlägt lang und selten.</p>
    ${persistent ? '' : '<p class="warn">Dieser Browser speichert nichts. Sichere deinen Stand in den Einstellungen.</p>'}</aside></section>
  <footer class="wrap ver">Version __VERSION__</footer>`
}

// ---- Lernpfad ----
function pfad() {
  if (V.arg === 'quellen') return sources()
  if (V.arg) return lesson(LESSONS.find(l => l.id === V.arg) || LESSONS[0])
  const nx = nextLesson()
  return `<section class="wrap"><h1>Lernpfad</h1><p class="lead">Du kannst einfache Melodien in einer Lage. Hier lernst du, wie die Hand von einer Lage in die nächste kommt.</p></section>
  ${UNITS.map(u => `<section class="unit"><div class="wrap"><h2>${esc(u.title)}</h2><p>${esc(u.sub)}</p><div class="keys">${u.lessons.map(l => { const L = { ...l }, ok = lessonDone(L); return `<button data-a="lesson" data-l="${l.id}" class="${ok ? 'ok' : ''}${nx?.id === l.id ? ' now' : ''}">${figure(l.fig, S().names)}<b>${esc(l.title)}</b><small>${ok ? icon('check') + 'Geschafft' : nx?.id === l.id ? 'Hier geht es weiter' : `${(l.d || []).filter((_, i) => passed(`d:${l.id}:${i}`)).length} von ${(l.d || []).length} Übungen`}</small></button>` }).join('')}</div></div></section>`).join('')}
  <section class="wrap foot"><a href="#quellen">Worauf dieser Pfad beruht</a></section>`
}
function sources() {
  return `<section class="wrap text"><a class="up" href="#pfad">${icon('back')} Lernpfad</a><h1>Worauf dieser Pfad beruht</h1><p class="lead">Was die Forschung hergibt, und wo sie dünn ist. Gelesen habe ich Zusammenfassungen und Kurzfassungen, nicht jeden Volltext.</p>
  ${SOURCES.map(([t, p, q, w]) => `<article><h2>${esc(t)}</h2><p>${esc(p)}</p><p class="mut">${esc(q)}. Beleglage: ${w}.</p></article>`).join('')}
  <h2>Der Fingersatz-Rechner</h2><p>Grundlage sind die Ergonomie-Regeln von Parncutt und anderen (1997) in der Fassung von Balliauw und anderen (2017): Spannweiten je Fingerpaar, Daumenuntersatz, schwache Finger, Daumen auf Schwarz. Die Tabellen stammen aus dem Paket media-piano-fingering (BSD-3-Clause). Als zweite Meinung läuft das Geschwindigkeitsmodell aus PianoPlayer von Marco Musy (MIT). Läufe erkennt der Rechner und nimmt dort den Schulfingersatz.</p>
  <p>Gemessen auf Tonleitern, an denen er nicht abgestimmt wurde, trifft er 96 % der Finger des Schulfingersatzes, ohne die Tonleiter-Erkennung 80 %. In Mozarts Fantasie d-Moll stimmt er bei 43 von 69 gedruckten Fingerzahlen überein, das PianoPlayer-Modell bei 26. Auf 30 klassischen Ausschnitten mit gut 10.000 Noten deckt er sich zu 70 % mit dem trainierten Modell von Nakamura und anderen (2020). Das ist ein Vergleich mit einem anderen Rechner, nicht mit Pianisten. Dichte, virtuose Stücke liegen ihm also weniger als Anfängerstücke. Zwei Profis stimmen untereinander bei etwa 70 % der Noten überein, es gibt oft mehrere gute Lösungen.</p>
  <p><b>Eine Grenze:</b> MIDI überträgt, welche Taste du drückst, aber nicht mit welchem Finger. Die App kann deinen Fingersatz also nicht prüfen. Sie misst stattdessen, ob du an Lagenwechseln zögerst. Schau ab und zu selbst auf deine Hand.</p></section>`
}
function lesson(l) {
  V.from = l.id
  const n = LESSONS.findIndex(x => x.id === l.id), nx = LESSONS[n + 1], ok = lessonDone(l), nd = (l.d || []).findIndex((_, i) => !passed(`d:${l.id}:${i}`))
  return `<section class="wrap les"><a class="up" href="#pfad">${icon('back')} ${esc(l.unit.title)}</a><h1>${esc(l.title)}</h1>
  <div class="two"><div class="fig">${l.steps ? ladder(l.steps, S().names) + '<p class="mut">Von oben nach unten: ein Griff nach dem anderen. Der Pfeil zeigt, wer dieselbe Taste übernimmt. Gelb ist die neue Taste.</p>' : figure(l.fig, S().names)}${l.fig.to ? '<p class="mut">Ausgefüllt: jetzige Lage. Gestrichelt: die nächste.</p>' : ''}</div><div>${l.text.map(t => `<p>${esc(t)}</p>`).join('')}${l.tip ? `<p class="tip">${esc(l.tip)}</p>` : ''}</div></div>
  ${(l.z || []).map((q, i) => quiz(l, q, i)).join('')}
  ${l.d ? `<h2>Übungen</h2><div class="drills">${l.d.map((d, i) => { const k = `d:${l.id}:${i}`, it = db().items[k]; return `<div class="dr ${passed(k) ? 'ok' : ''}"><i class="st"${passed(k) ? ' role="img" aria-label="Geschafft"' : ''}>${passed(k) ? icon('check') : ''}</i><div><b>${esc(d.t)}</b><small>${d.r && d.l ? 'Beide Hände' : d.r ? 'Rechte Hand' : 'Linke Hand'}, ${d.bpm} Schläge${it?.best ? `, bestes Ergebnis ${Math.round(it.best * 100)} %` : ''}</small></div><button class="tb" data-a="drill" data-l="${l.id}" data-i="${i}" data-m="hoeren">Vorspielen</button><button class="tb" data-a="drill" data-l="${l.id}" data-i="${i}" data-m="warten">Langsam</button><button class="${i === nd ? 'go' : 'tb'}" data-a="drill" data-l="${l.id}" data-i="${i}" data-m="tempo">Im Tempo</button></div>` }).join('')}</div><p class="mut">Geschafft ist eine Übung ab 85 % im Tempo.</p>` : ''}
  ${l.song ? `<h2>Dazu passt</h2><button class="row" data-a="song" data-id="${l.song}"><span><b>${esc(rawOf(l.song).title)}</b><small>${esc(rawOf(l.song).by)}</small></span>${icon('play')}</button>` : ''}
  ${nx ? `<p class="next"><button class="${ok ? 'go' : 'tb'}" data-a="lesson" data-l="${nx.id}">Weiter: ${esc(nx.title)}</button></p>` : ''}</section>`
}
function quiz(l, q, i) {
  const seq = q.seq.split(' ').map(x => { const [k, f] = x.split('/'); return { p: parsePitch(k), f } }), ask = seq.find(x => x.f === '?'), ps = seq.map(x => x.p), a = V.quiz?.[l.id + i], right = a === q.a
  const keys = {}
  seq.slice(0, seq.indexOf(ask)).forEach(x => { if (x.f && x.f !== '?') { for (const k of Object.keys(keys)) if (keys[k] === x.p) delete keys[k]; keys[x.f] = x.p } })
  if (right) keys[q.a] = ask.p
  const old = passed(`z:${l.id}:${i}`)
  return `<details class="quiz${old ? '' : ' todo'}" ${old && !a ? '' : 'open'}><summary>${old ? icon('check') : ''}<h2>${esc(q.q)}</h2></summary><div class="qz"><div><p class="seq">${seq.map(x => `<span class="${x === ask ? 'ask' : ''}">${noteName(x.p, S().names)}<b>${x === ask ? (right ? q.a : '?') : x.f || '&nbsp;'}</b></span>`).join('')}</p>
  <div class="fing">${[1, 2, 3, 4, 5].map(f => `<button data-a="quiz" data-l="${l.id}" data-i="${i}" data-f="${f}" class="${a === f ? (right ? 'yes' : 'no') : ''}" aria-label="Finger ${f}">${f}</button>`).join('')}</div>
  <p class="ans" aria-live="polite">${a ? (right ? `<b>Genau.</b> ${esc(q.w)}` : 'Nicht ganz. Wohin geht es nach diesem Ton weiter?') : `${q.hand === 'R' ? 'Rechte' : 'Linke'} Hand. Tippe den Finger an.`}</p></div>${keyboardSvg({ lo: Math.min(...ps) - 1, hi: Math.max(...ps) + 1, groups: [{ hand: q.hand, keys }], mark: ask.p, names: S().names, label: 'Klaviatur zur Frage' })}</div></details>`
}

// ---- Stücke ----
function stuecke() {
  if (V.arg && song(V.arg)) return songPage(V.arg)
  const own = raws().filter(s => !s.builtin), tile = s => { const n = s.builtin ? LEVEL[s.level] : `${s.notes.length} Noten`; return `<button class="row" data-a="song" data-id="${esc(s.id)}"><span><b>${esc(s.title)}</b><small>${esc([s.by, n].filter(Boolean).join(', '))}</small></span>${icon('play')}</button>` }
  return `<section class="wrap"><h1>Stücke</h1><label class="drop" id="drop">${icon('file')}<span><b>Stück aus MuseScore öffnen</b><small>Datei, Exportieren, dann MIDI oder MusicXML. MusicXML ist besser: Darin stecken auch gedruckte Fingersätze.</small></span><input type="file" id="file" accept=".mid,.midi,.musicxml,.xml,.mxl,audio/midi,audio/x-midi"></label><div id="imp"></div>
  ${own.length ? `<h2>Deine Stücke</h2><div class="list">${own.map(tile).join('')}</div>` : ''}<h2>Zum Üben dabei</h2><div class="list">${raws().filter(s => s.builtin).map(tile).join('')}</div></section>`
}
function songPage(id) {
  const s = song(id), st = stepsOf(s), nc = nextCell(s, id), mv = h => s.pos[h].length - 1
  return `<section class="wrap"><a class="up" href="#stuecke">${icon('back')} Stücke</a><h1>${esc(s.title)}</h1><p class="lead">${esc(s.by || '')}</p>
  <p>${s.bars.length - (s.pick || 0)} Takte, ${s.bpm} Schläge pro Minute. ${s.hands.map(h => `${handName(h)} ${mv(h)} ${mv(h) === 1 ? 'Lagenwechsel' : 'Lagenwechsel'}`).join(', ')}.</p>
  <div class="acts"><button class="go big" ${nc ? `data-a="cell" data-id="${esc(id)}" data-i="${nc[0]}" data-k="${nc[1]}"` : `data-a="whole" data-id="${esc(id)}" data-m="tempo"`}>${icon('play')}<span>${nc ? `Weiter: ${secName(s, nc[0])}, ${st.find(x => x[0] === nc[1])[1]}` : 'Ganz im Tempo'}</span></button><button class="tb" data-a="whole" data-id="${esc(id)}" data-m="hoeren">Vorspielen</button><button class="tb" data-a="whole" data-id="${esc(id)}" data-m="warten">Ganz durchgehen</button><button class="tb" data-a="fs" data-id="${esc(id)}">Fingersatz ändern</button></div>
  <h2>Übeweg</h2><p class="mut">Ein Abschnitt nach dem anderen, von links nach rechts. Du kannst jedes Feld direkt antippen. Andere Takte wählst du beim Spielen in der Leiste oben. Auch dann zählt jeder Abschnitt, den du ganz spielst.</p>
  <div class="scroll"><table class="way"><thead><tr><th scope="col">Abschnitt</th>${st.map(x => `<th scope="col">${x[1]}</th>`).join('')}</tr></thead><tbody>${s.sections.map((q, i) => `<tr><th scope="row">${secName(s, i)}</th>${st.map(x => { const ok = passed(cell(id, i, x[0])), nw = nc && nc[0] === i && nc[1] === x[0], b = db().items[cell(id, i, x[0])]?.best; return `<td><button data-a="cell" data-id="${esc(id)}" data-i="${i}" data-k="${x[0]}" class="${ok ? 'ok' : nw ? 'now' : ''}" aria-label="${secName(s, i)}, ${x[1]}${ok ? ', geschafft' : ''}">${ok ? icon('check') : b ? Math.round(b * 100) + ' %' : nw ? icon('play') : ''}</button></td>` }).join('')}</tr>`).join('')}</tbody></table></div>
  ${s.builtin ? '' : `<p class="foot"><button class="tb${V.del === id ? ' del' : ''}" data-a="del" data-id="${esc(id)}">${V.del === id ? 'Wirklich löschen?' : 'Stück löschen'}</button></p>`}</section>`
}
function importForm() {
  const r = pending, key = p => noteName(p, S().names) + (Math.floor(p / 12) - 1)
  document.getElementById('imp').innerHTML = `<form class="imp" id="impf"><label>Titel<input id="imp-title" value="${esc(r.title)}" maxlength="80"></label><label>Tempo in Schlägen pro Minute<input id="imp-bpm" type="number" min="20" max="300" value="${r.bpm}"></label>
  <fieldset><legend>Welche Spur spielt welche Hand?</legend>${r.tracks.map((t, i) => `<div class="tr"><span><b>${esc(t.name || `Spur ${i + 1}`)}</b><small>${t.notes.length} Noten, ${key(Math.min(...t.notes.map(n => n.p)))} bis ${key(Math.max(...t.notes.map(n => n.p)))}</small>${t.symbols ? '<small>Sieht nach Akkordsymbolen aus, die MuseScore mitspielt. So greift das keine Hand.</small>' : ''}</span><select id="imp-t${i}" data-t="${i}" aria-label="Hand für ${esc(t.name || `Spur ${i + 1}`)}">${[['R', 'Rechte Hand'], ['L', 'Linke Hand'], ['auto', 'Automatisch teilen'], ['aus', 'Weglassen']].map(([k, n]) => `<option value="${k}" ${t.hand === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div>`).join('')}</fieldset>
  <div class="acts"><button class="go" type="submit">Fingersatz berechnen und speichern</button><button class="tb" type="button" data-a="impx">Abbrechen</button></div><p class="warn" id="imp-err" hidden></p></form>`
}
async function takeFile(f) {
  const box = document.getElementById('imp')
  try { pending = await readFile(f); importForm(); box.scrollIntoView({ block: 'nearest' }) } catch (e) { box.innerHTML = `<p class="warn">${esc(e.message || 'Die Datei lässt sich nicht lesen.')}</p>` }
}
function saveImport() {
  const r = pending, bpm = +document.getElementById('imp-bpm').value || r.bpm, k = r.bpm / bpm
  document.querySelectorAll('#impf select').forEach(s => { r.tracks[s.dataset.t].hand = s.value })
  const o = assemble({ ...r, title: document.getElementById('imp-title').value.trim() || 'Ohne Titel' }), err = m => { const e = document.getElementById('imp-err'); e.hidden = false; e.textContent = m }
  if (!o.notes.length) return err('Ordne mindestens einer Spur eine Hand zu.')
  const q = x => Math.round(x * k * 1000) / 1000
  o.notes = o.notes.map(n => ({ ...n, s: q(n.s), e: q(n.e), q: Math.round(n.q * 100) / 100 })); o.bars = o.bars.map(q); o.end = q(o.end); o.beat = q(o.beat); o.bpm = bpm
  const id = 'e' + Date.now().toString(36)
  db().songs[id] = o
  if (!save()) { delete db().songs[id]; return err('Der Speicher ist voll. Lösche ein Stück und versuch es noch einmal.') }
  pending = null; go('stuecke', id)
}

// ---- Fingersatz-Werkstatt ----
const PAGE = 1
function fingersatz() {
  const F = V.fs
  if (!song(F.id)) F.id = 'ode'
  const s = song(F.id)
  if (!s.hands.includes(F.hand)) F.hand = s.hands[0]
  F.page = Math.max(0, Math.min(F.page, s.sections.length - PAGE))
  const q = s.sections[F.page], ns = s.notes.filter(n => n.h === F.hand && n.s >= q.a - 0.01 && n.s < q.b - 0.01)
  if (!ns.some(n => n.i === F.note)) F.note = ns[0]?.i ?? null
  const mine = Object.keys(db().fing[F.id] || {}).length
  return `<section class="wrap"><h1>Fingersatz</h1><p class="lead">Jedes Feld ist eine Handlage. Tippe eine Note an, um zu sehen, warum sie diesen Finger hat, oder wähle einen anderen. Beim Spielen geht es auch: Zieh einen fallenden Balken nach links oder rechts.</p>
  <div class="bar"><label>Stück<select id="fs-song">${raws().map(r => `<option value="${esc(r.id)}" ${r.id === F.id ? 'selected' : ''}>${esc(r.title)}</option>`).join('')}</select></label>
  ${s.hands.length > 1 ? `<div class="seg" role="group" aria-label="Hand">${['L', 'R'].map(h => `<button data-a="fshand" data-h="${h}" class="h${h}" aria-pressed="${F.hand === h}">${handName(h)}</button>`).join('')}</div>` : ''}
  <label>Handgröße<select id="fs-size">${[['S', 'Klein, Oktave knapp'], ['M', 'Mittel'], ['L', 'Groß, None bequem']].map(([k, n]) => `<option value="${k}" ${S().size === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
  <div class="pager"><button class="ib" data-a="fspage" data-d="-1" ${F.page ? '' : 'disabled'} aria-label="Vorige Takte">${icon('back')}</button><b>${secName(s, F.page)}</b><button class="ib flip" data-a="fspage" data-d="1" ${F.page < s.sections.length - 1 ? '' : 'disabled'} aria-label="Nächste Takte">${icon('back')}</button><button class="tb" data-a="fsplay">${icon('play')}<span>Hier üben</span></button>${mine ? `<button class="tb" data-a="fsreset">${mine} eigene ${mine > 1 ? 'Finger' : 'Finger'} zurücksetzen</button>` : ''}</div>
  <div class="scroll roll">${ns.length ? roll(s, q, ns) : '<p class="mut">In diesen Takten hat diese Hand Pause.</p>'}</div>
  ${F.note != null ? detail(s, F.note) : ''}</section>`
}
function roll(s, q, ns) {
  const lo = Math.min(...ns.map(n => n.p)) - 2, hi = Math.max(...ns.map(n => n.p)) + 2, W = Math.max(1130, ns.length * 44), rh = Math.max(14, Math.min(24, 250 / (hi - lo + 1))), top = 34, H = top + (hi - lo + 1) * rh, X = t => 46 + (t - q.a) / (q.b - q.a) * (W - 56), Y = p => top + (hi - p) * rh
  let g = ''
  for (let p = lo; p <= hi; p++) g += `<rect x="0" y="${Y(p)}" width="${W}" height="${rh}" class="${isBlack(p) ? 'rb' : 'rw'}"/>${!isBlack(p) && rh > 12 ? `<text x="8" y="${Y(p) + rh / 2 + 4.5}" class="rn">${noteName(p, S().names)}</text>` : ''}`
  for (let i = q.from; i <= q.to; i++) g += `<line x1="${X(s.bars[i]) - 2}" x2="${X(s.bars[i]) - 2}" y1="${top}" y2="${H}" class="rl"/>`
  const segs = [...new Set(ns.map(n => n.pos))].map(k => s.pos[ns[0].h][k])
  let lastX = -99
  segs.forEach(p => {
    const mineN = p.notes.map(i => s.notes[i]).filter(n => ns.includes(n)), a = Math.min(...mineN.map(n => n.s)), b = Math.max(...mineN.map(n => n.e)), ks = Object.values(p.full), y0 = Y(Math.min(hi, Math.max(...ks))), y1 = Y(Math.max(lo, Math.min(...ks))) + rh, x = X(a) - 3
    g += `<rect x="${x}" y="${y0}" width="${Math.max(12, X(b) - x)}" height="${Math.max(rh, y1 - y0)}" rx="8" class="lage ${p.h}"/>`
    const t = moveLabel(p.move), w = t.length * 7.6 + 8
    if (t && Math.abs(a - p.s) < 0.04) { const lx = Math.min(W - w, Math.max(x, lastX)); if (lx - x < 60) { g += `<text x="${lx}" y="${top - 12}" class="rm">${t}</text><line x1="${x + 1}" x2="${x + 1}" y1="${top - 6}" y2="${y0}" class="rt"/>`; lastX = lx + w } }
  })
  for (const n of ns) { const x = X(n.s), w = Math.max(20, X(n.e) - x - 2), h = Math.max(20, rh), y = Y(n.p) + rh / 2 - h / 2; g += `<g class="nt ${n.h}${n.i === V.fs.note ? ' sel' : ''}${n.f !== n.f2 && !n.printed ? ' two' : ''}" data-a="note" data-n="${n.i}" tabindex="0" role="button" aria-label="${noteName(n.p, S().names, n.acc)}, Finger ${n.f}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6"/><text x="${x + 10.5}" y="${y + h / 2 + 5.5}">${n.f}</text></g>` }
  return `<svg viewBox="0 0 ${W} ${H + 4}" style="min-width:${Math.min(W, 1400) * 0.7}px" class="rollsvg">${g}</svg>`
}
function detail(s, i) {
  const n = s.notes[i], ns = s.notes.filter(x => x.h === n.h), P = s.pos[n.h][n.pos], nx = s.pos[n.h][n.pos + 1], k = ns.indexOf(n)
  const alt = alternatives(ns.map(x => ({ ...x, lock: x.i === i ? 0 : x.lock })), ns.map(x => x.f), k, n.h, S().size), ks = Object.values(P.full)
  const word = e => (e < 0.4 ? 'gleich gut' : e < 4 ? 'geht auch' : e < 12 ? 'umständlich' : 'kaum spielbar')
  return `<div class="detail two"><div><h2>${noteName(n.p, S().names, n.acc)} mit Finger ${n.f}</h2><p>${esc(why(s, i, S().names))}</p>${n.f2 !== n.f && !n.printed && !n.mine ? `<p class="mut">Das zweite Rechenmodell nähme hier Finger ${n.f2}. Beides kann richtig sein, nimm das Bequemere.</p>` : ''}
  <div class="fing alt" role="group" aria-label="Finger festlegen">${[1, 2, 3, 4, 5].map(f => { const a = alt.find(x => x.f === f); return `<button data-a="setf" data-n="${i}" data-f="${f}" aria-pressed="${n.f === f}"><b>${f}</b><small>${n.f === f ? (n.mine ? 'deine Wahl' : 'gewählt') : word(a.extra)}</small></button>` }).join('')}</div>${n.mine ? `<button class="tb" data-a="setf" data-n="${i}" data-f="0">Wieder automatisch</button>` : ''}</div>
  <div>${keyboardSvg({ lo: Math.min(...ks) - 2, hi: Math.max(...ks) + 2, groups: [{ hand: n.h, keys: P.keys }], mark: n.p, names: S().names, label: 'Handlage' })}<p class="mut">${P.notes.length} ${P.notes.length > 1 ? 'Töne' : 'Ton'} in dieser Lage.${nx ? ` Danach: ${moveLabel(nx.move)}.` : ''}</p></div></div>`
}

// ---- Einstellungen ----
function settings() {
  const d = document.getElementById('dlg'), s = S(), sel = (id, v, o) => `<select id="${id}">${o.map(([k, n]) => `<option value="${esc(k)}" ${String(v) === String(k) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`
  const help = { bereit: `Verbunden: ${midi.names.join(', ')}.`, leer: 'MIDI ist erlaubt, aber es ist kein Klavier zu sehen. Schalte es ein und stecke das Kabel neu.', fehlt: 'Dieser Browser kann kein Web-MIDI. Auf dem iPad geht es mit MIDIWeb, am Laptop mit Chrome oder Edge.', verweigert: 'Du hast MIDI abgelehnt. Erlaube es in den Website-Einstellungen des Browsers und lade die Seite neu.', rahmen: 'In dieser eingebetteten Vorschau ist MIDI gesperrt. Öffne die Seite direkt über ihre eigene Adresse.', fragt: 'Warte auf deine Erlaubnis.', aus: 'Noch nicht verbunden.' }[midi.state]
  d.innerHTML = `<form method="dialog"><h2>Einstellungen</h2><p class="${midi.state === 'bereit' ? 'mut' : 'warn'}">${esc(help)}</p>${midi.state === 'bereit' ? '' : '<button class="tb" type="button" data-a="midi">MIDI verbinden</button>'}
  <label>Begleitung und Vorspielen klingt aus${sel('se-out', s.out, [['', 'diesem Gerät'], ...midi.outs.map(o => [o.name, o.name])])}</label>
  <label class="ck"><input type="checkbox" id="se-echo" ${s.echo ? 'checked' : ''}>Mein Spiel auch über dieses Gerät hören. Nur nötig, wenn dein Klavier stumm ist.</label>
  <label class="ck"><input type="checkbox" id="se-met" ${s.met ? 'checked' : ''}>Metronom im Modus Im Tempo</label>
  <label>Lautstärke<input type="range" id="se-vol" min="0" max="1" step="0.05" value="${s.vol}"></label>
  <label>Tonnamen${sel('se-names', s.names, [['de', 'Deutsch: H und B'], ['en', 'International: B und B♭']])}</label>
  <label>Handgröße${sel('se-size', s.size, [['S', 'Klein, Oktave knapp'], ['M', 'Mittel'], ['L', 'Groß, None bequem']])}</label>
  <div class="line"><span>Klaviertaste als Start und Pause<small>${s.remote ? `Gerade: ${noteName(s.remote, s.names)}${Math.floor(s.remote / 12) - 1}. Zweimal schnell drücken: von vorn.` : 'Praktisch: die tiefste Taste, dann musst du nicht zum iPad greifen.'}</small></span><button class="tb" type="button" data-a="learn">${V.learn ? 'Taste drücken …' : s.remote ? 'Ausschalten' : 'Festlegen'}</button></div>
  <h2>Sicherung</h2><p class="mut">Fortschritt und Stücke liegen nur in diesem Browser. So bringst du sie vom iPad auf den Laptop.</p>
  <div class="acts"><button class="tb" type="button" data-a="bkcopy">Kopieren</button><button class="tb" type="button" data-a="bksave">Als Datei</button><button class="tb" type="button" data-a="bkload">Einfügen und laden</button></div><textarea id="se-bk" rows="3" placeholder="Sicherung hier einfügen" aria-label="Sicherung"></textarea><p id="se-msg" aria-live="polite"></p>
  <div class="acts"><button class="go" value="ok">Schließen</button></div></form>`
  if (!d.open) d.showModal()
}
const msg = t => { const e = document.getElementById('se-msg'); if (e) e.textContent = t }

// ---- Spieler öffnen ----
function play(s, o) {
  const y = scrollY
  stage.hidden = false; app.hidden = true; document.body.classList.add('playing')
  player = openPlayer(stage, s, { ...o, onExit() { stage.hidden = true; app.hidden = false; document.body.classList.remove('playing'); player = null; V.quiz = {}; render(); resume(y) } })
  window.__player = player
}
/** Was nach einer geschafften Übung kommt: nächste Übung, offene Frage oder nächste Lektion. */
function afterDrill(l) {
  const i = l.d.findIndex((_, k) => !passed(`d:${l.id}:${k}`)), nx = LESSONS[LESSONS.findIndex(x => x.id === l.id) + 1]
  if (i >= 0) return ['Nächste Übung', () => playDrill(l, i, 'warten')]
  if (!lessonDone(l)) return ['Zur Frage', () => {}]
  return nx ? ['Nächste Lektion', () => go('pfad', nx.id)] : null
}
function playDrill(l, i, mode) {
  const s = drill(l, i), k = `d:${l.id}:${i}`
  play(s, { mode, rate: mode === 'tempo' ? 1 : 0.75, aid: l.d[i].noaid ? 'aus' : undefined, onResult(r) {
    if (r.mode !== 'tempo' || !r.whole || r.rate < 0.99) return r.mode === 'warten' && r.acc >= 0.85 ? { next: true } : {}
    const was = passed(k), ok = r.acc >= 0.85
    record(k, ok, r.acc)
    return ok ? { ok, go: V.tab === 'heute' && was ? null : afterDrill(l), note: was ? 'Sitzt noch.' : lessonDone(l) ? 'Lektion geschafft. Morgen kommt sie zum Auffrischen.' : 'Übung geschafft.' } : {}
  } })
}
/** Liegt Abschnitt q ganz in dem, was ein Durchlauf umfasst? */
const inside = (q, r) => q.a > r.a - 0.01 && q.b < r.b + 0.01
/** Passt ein Durchlauf zu einem Schritt des Übewegs? */
const fits = (r, x) => !r.cut && r.hand === x.hand && r.mode === x.mode && r.rate > (x.rate || 0) - 0.01
/** Was ein Durchlauf für den Übeweg hergibt: Jeder Abschnitt, der ganz in der Auswahl liegt, zählt für sich, ab 90 %. Weggenommen wird hier nichts. Gibt die Zahl der neu geschafften Felder zurück. */
function credit(s, id, r) {
  let n = 0
  for (const [k, , x] of stepsOf(s)) if (fits(r, x)) s.sections.forEach((q, i) => {
    const c = cell(id, i, k), acc = inside(q, r) ? r.part(q.a, q.b) : 0
    if (acc >= 0.9) { n += !passed(c); record(c, true, acc, false) }
  })
  save()
  return n
}
const fields = n => (n > 1 ? `${n} Felder geschafft.` : 'Feld geschafft.')
/** Stück frei öffnen. Was dabei geschafft wird, steht danach im Übeweg. */
const free = (id, o) => play(song(id), { ...o, onFinger: (n, f) => setFinger(id, n, f), onResult(r) { const n = credit(song(id), id, r); return n ? { note: `Im Übeweg: ${fields(n)}` } : {} } })
/** Feld im Übeweg: Abschnitt i, Schritt k. span = selbst gewählte Takte, die über den Abschnitt hinausgehen. Sie bleiben für die nächsten Schritte gewählt, bis dort alles sitzt. */
function playCell(id, i, k, span) {
  const s = song(id), q = s.sections[i], c = stepsOf(s).find(x => x[0] === k)
  if (!c) return
  S().lastSong = id; save()
  play(s, { ...c[2], a: span?.a ?? q.a, b: span?.b ?? q.b, onFinger: (n, f) => setFinger(id, n, f), onResult(r) {
    const own = fits(r, c[2]) && inside(q, r), was = passed(cell(id, i, k)), acc = r.part(q.a, q.b), ok = acc >= 0.9, n = credit(s, id, r)
    if (!own) return n ? { note: fields(n) } : {}
    if (!ok) record(cell(id, i, k), false, acc)
    const nx = nextCell(s, id), more = r.a < q.a - 0.01 || r.b > q.b + 0.01, on = nx && inside(s.sections[nx[0]], r) ? r : null
    const where = nx && (on ? `Takt ${barSpan(s, barAt(s, r.a), barAt(s, r.b - 0.05), ' bis ')}` : secName(s, nx[0]))
    return { ok, go: ok && nx && !(V.tab === 'heute' && was) ? ['Weiter', () => playCell(id, nx[0], nx[1], on)] : null, note: ok ? `${fields(n)}${nx ? ` Weiter geht es mit ${where}, ${stepsOf(s).find(x => x[0] === nx[1])[1]}.` : ' Alle Abschnitte sitzen.'}` : `${more ? `${secName(s, i)}: ${Math.round(acc * 100)} %. ` : ''}Ab 90 % zählt das Feld.` }
  } })
}

// ---- Ereignisse ----
const go = (tab, arg = null) => { V.tab = tab; V.arg = arg; V.del = null; V.quiz = {}; const h = tab === 'pfad' && arg ? (arg === 'quellen' ? 'quellen' : 'lektion-' + arg) : arg ? 'stueck-' + arg : tab; if (location.hash !== '#' + h) location.hash = h; else { render(); land() } }
history.scrollRestoration = 'manual'
/** Holt ein Element nur dann in die Mitte, wenn es nicht ganz zu sehen ist. */
function reveal(e) { if (!e) return; const r = e.getBoundingClientRect(); if (r.top < 70 || r.bottom > innerHeight - 8) e.scrollIntoView({ block: 'center' }) }
/** Neue Seite: oben anfangen. Der Lernpfad zeigt die Lektion, bei der du gerade bist. */
function land() {
  scrollTo(0, 0)
  if (V.tab !== 'pfad' || V.arg) return
  const from = LESSONS.find(l => l.id === V.from)
  reveal(from && !lessonDone(from) && document.querySelector(`.keys [data-l="${from.id}"]`) || document.querySelector('.keys .now'))
}
/** Zurück aus dem Spieler: gleiche Stelle, und der nächste Schritt ist zu sehen. */
function resume(y) {
  scrollTo(0, y)
  for (const q of ['.drills .go', '.quiz.todo', '.next .go', '.way .now']) { const e = document.querySelector(q); if (e) { reveal(e); return } }
}
function route() {
  const h = location.hash.slice(1), m = /^(lektion|stueck)-(.+)$/.exec(h)
  if (player) { player.close(); player = null; stage.hidden = true; app.hidden = false; document.body.classList.remove('playing') }
  if (h === 'quellen') { V.tab = 'pfad'; V.arg = 'quellen' } else if (m) { V.tab = m[1] === 'lektion' ? 'pfad' : 'stuecke'; V.arg = m[2] } else { V.tab = ['heute', 'pfad', 'stuecke', 'fingersatz'].includes(h) ? h : 'heute'; V.arg = null }
  V.quiz = {}; render(); land()
}
const act = {
  tab: d => go(d.t), midi: () => connect(), settings, lesson: d => go('pfad', d.l), song: d => go('stuecke', d.id),
  drill: d => playDrill(LESSONS.find(l => l.id === d.l), +d.i, d.m), cell: d => playCell(d.id, +d.i, d.k),
  whole: d => { S().lastSong = d.id; save(); free(d.id, { mode: d.m, rate: d.m === 'warten' ? 0.8 : 1 }) },
  endlos: () => {
    const w = { mode: 'tempo', rate: 0.6, ...last.endlos }, s = createStream({ size: S().size, hand: w.hand, kind: w.kind })
    s.top = w.rate
    play(s.song, { flow: s, mode: w.mode, rate: w.rate, onSet(x) { last.endlos = x; saveLast() } })
  },
  quiz: d => { const l = LESSONS.find(x => x.id === d.l), f = +d.f; (V.quiz ||= {})[d.l + d.i] = f; if (f === l.z[d.i].a) record(`z:${d.l}:${d.i}`, true, 1); keep() },
  fs: d => { V.fs = { id: d.id, hand: 'R', page: 0, note: null }; go('fingersatz') },
  fshand: d => { V.fs.hand = d.h; keep() }, fspage: d => { V.fs.page += +d.d; V.fs.note = null; keep() },
  fsplay: () => { const id = V.fs.id, q = song(id).sections[V.fs.page]; free(id, { a: q.a, b: q.b, hand: V.fs.hand, mode: 'warten', rate: 0.75 }) },
  fsreset: () => { delete db().fing[V.fs.id]; save(); keep() },
  note: d => { V.fs.note = +d.n; tone(song(V.fs.id).notes[d.n].p, 0.5); keep() },
  setf: d => { setFinger(V.fs.id, +d.n, +d.f); keep() },
  impx: () => { pending = null; document.getElementById('imp').innerHTML = '' },
  del: d => { if (V.del !== d.id) { V.del = d.id; render(); return } delete db().songs[d.id]; delete db().fing[d.id]; for (const k of Object.keys(db().items)) if (k.startsWith(`s:${d.id}:`)) delete db().items[k]; if (S().lastSong === d.id) S().lastSong = 'ode'; save(); go('stuecke') },
  learn: () => { if (S().remote) { S().remote = 0; save() } else { V.learn = !V.learn; midi.on = V.learn ? (p, on) => { if (on) { S().remote = p; V.learn = false; midi.on = null; save(); settings() } } : null } settings() },
  bkcopy: async () => { const t = backup(); document.getElementById('se-bk').value = t; try { await navigator.clipboard.writeText(t); msg('Kopiert. Füge es auf dem anderen Gerät hier ein.') } catch { document.getElementById('se-bk').select(); msg('Kopieren ging nicht. Der Text steht markiert im Feld.') } },
  bksave: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([backup()], { type: 'application/json' })); a.download = `klavier-${day()}.json`; a.click(); msg('Falls keine Datei erscheint, nimm Kopieren.') },
  bkload: () => { try { restore(document.getElementById('se-bk').value); cache.clear(); render(); msg('Geladen.') } catch (e) { msg(e instanceof SyntaxError ? 'Das ist keine vollständige Sicherung.' : e.message) } },
}
// Seitwärts schieben ist gesperrt (style.css), außer jemand hat die Seite absichtlich vergrößert
window.visualViewport?.addEventListener('resize', () => document.documentElement.classList.toggle('zoomed', visualViewport.scale > 1.1))
// Neu zeichnen, ohne die Seite oder die Notenrolle zu verschieben
function keep() { const y = scrollY, x = document.querySelector('.roll')?.scrollLeft; render(); scrollTo(0, y); const r = document.querySelector('.roll'); if (r && x) r.scrollLeft = x }
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) act[b.dataset.a]?.(b.dataset) })
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('g[data-a]')) { e.preventDefault(); act[e.target.dataset.a](e.target.dataset) } })
document.addEventListener('submit', e => { if (e.target.id === 'impf') { e.preventDefault(); const b = e.target.querySelector('.go'); b.textContent = 'Rechnet …'; setTimeout(saveImport, 30) } })
document.addEventListener('change', e => {
  const t = e.target, s = S(), v = t.type === 'checkbox' ? t.checked : t.value
  if (t.id === 'file' && t.files[0]) { takeFile(t.files[0]); t.value = ''; return }
  if (t.id === 'fs-song') { V.fs = { id: v, hand: 'R', page: 0, note: null }; render(); return }
  const m = { 'fs-size': 'size', 'se-size': 'size', 'se-out': 'out', 'se-echo': 'echo', 'se-met': 'met', 'se-names': 'names', 'se-vol': 'vol' }[t.id]
  if (m) { s[m] = m === 'vol' ? +v : v; save(); if (m === 'vol') tone(60, 0.5); keep() }
})
addEventListener('dragover', e => { if (V.tab === 'stuecke') { e.preventDefault(); document.getElementById('drop')?.classList.add('over') } })
addEventListener('dragleave', e => { if (!e.relatedTarget) document.getElementById('drop')?.classList.remove('over') })
addEventListener('drop', e => { if (V.tab !== 'stuecke') return; e.preventDefault(); document.getElementById('drop')?.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f && document.getElementById('imp')) takeFile(f) })
addEventListener('hashchange', route)
midi.change = () => {
  // Nur den Knopf tauschen, nicht die Seite: Ist gerade der Dateidialog offen, verlöre er sonst sein Feld und die Datei käme nie an.
  document.querySelector('.midi').outerHTML = chip()
  player?.ui()
  if (document.getElementById('dlg').open) settings()
}
route()
connect()
