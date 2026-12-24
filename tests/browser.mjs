// Ende-zu-Ende-Test mit simuliertem MIDI-Klavier. SHOT=ordner legt Bilder ab.
import { createRequire } from 'node:module'
import path from 'node:path'
import fs from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const url = 'file://' + path.resolve('docs/index.html'), shot = process.env.SHOT
const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
let bad = 0
const ok = (c, m, x = '') => { if (!c) bad++; console.log(c ? 'ok    ' : 'FEHLER', m, x) }
const mock = () => {
  const inp = { name: 'Testklavier', id: 'i', state: 'connected', onmidimessage: null }, outp = { name: 'Testklavier', id: 'o', state: 'connected', log: [], send(d) { this.log.push([...d]) } }
  window.__in = inp; window.__out = outp
  navigator.requestMIDIAccess = async () => ({ inputs: new Map([['i', inp]]), outputs: new Map([['o', outp]]), onstatechange: null })
  window.key = (p, on = true) => inp.onmidimessage({ data: [on ? 0x90 : 0x80, p, on ? 80 : 0] })
}
async function page(o = {}, midi = true) {
  const c = await b.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, ...o }), p = await c.newPage()
  p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.on('console', m => m.type() === 'error' && p.errs.push(m.text()))
  if (midi) await p.addInitScript(mock)
  await p.goto(url); await p.evaluate(() => document.fonts.ready)
  p.pic = async n => { if (shot) await p.screenshot({ path: `${shot}/${n}.png` }) }
  return p
}
// Roboter: spielt im Tempo-Modus jede fällige Note
const robot = (p, skip = 0) => p.evaluate(skip => new Promise(res => {
  let n = 0; const seen = new Set()
  const f = () => {
    const s = window.__player?.state
    if (!s || document.querySelector('.result')) return res(n)
    for (const g of s.groups) for (const x of g.notes) if (!seen.has(x.i) && s.t >= x.s - 0.02) { seen.add(x.i); if (!skip || ++n % skip) { key(x.p); setTimeout(() => key(x.p, false), 60) } }
    setTimeout(f, 8)
  }; f()
}), skip)
const wait = p => p.evaluate(() => new Promise(res => {
  const f = () => { const s = window.__player?.state; if (!s || document.querySelector('.result')) return res(); const g = s.groups[s.gi]; if (g) for (const n of g.notes) if (!g.got.has(n.p)) { key(n.p); key(n.p, false) } setTimeout(f, 90) }; f()
}))

async function flows() {
  const p = await page()
  ok(await p.locator('.midi.bereit').count() === 1, 'MIDI-Klavier erkannt')
  ok(/^Version \d\d\.\d\d\.\d{4}, \d\d:\d\d \([0-9a-f]{7}\)$/.test(await p.textContent('.ver')), 'Version steht auf der Startseite', await p.textContent('.ver'))
  await p.pic('heute')
  await p.click('nav >> text=Lernpfad'); await p.pic('pfad')
  await p.click('.keys button >> nth=0'); await p.pic('lektion')
  await p.click('.dr >> nth=0 >> text=Im Tempo'); await p.waitForSelector('.player')
  await p.click('#pl-play'); await robot(p)
  ok(/^(9\d|100) %/.test(await p.textContent('.result .big')), 'Übung im Tempo fehlerfrei gespielt', await p.textContent('.result .big'))
  ok(await p.locator('text=Übung geschafft').count() === 1, 'Übung zählt als geschafft'); await p.pic('ergebnis')
  await p.click('.result >> text=Fertig')
  ok(await p.locator('.dr.ok').count() === 1, 'Fortschritt gespeichert')
  // Warten-Modus mit Fehlgriff
  await p.click('.dr >> nth=1 >> text=Langsam'); await p.click('#pl-play'); await p.waitForTimeout(1200)
  const t0 = await p.evaluate(() => window.__player.state.t); await p.waitForTimeout(400)
  ok(Math.abs(await p.evaluate(() => window.__player.state.t) - t0) < 1e-6, 'Warten-Modus hält an')
  await p.evaluate(() => { key(61); key(61, false) }); await wait(p)
  const r = await p.textContent('.result'); ok(/Takt 1/.test(r) && !/100 %/.test(r), 'Fehlgriff erkannt, Takt genannt')
  await p.click('text=Stelle üben'); ok(await p.locator('.result').count() === 0, 'Stelle üben startet Schleife')
  await p.click('[data-p=exit]')
  // Stück, beide Hände, Bilder während des Spiels
  await p.goto(url + '#stueck-menuett'); await p.waitForSelector('.way'); await p.pic('stueck')
  await p.click('text=Ganz durchgehen'); await p.click('#pl-play'); await p.waitForTimeout(700)
  await p.evaluate(async () => { for (let i = 0; i < 12; i++) { const s = window.__player.state, g = s.groups[s.gi]; for (const n of g.notes) { key(n.p); key(n.p, false) } await new Promise(r => setTimeout(r, 260)) } })
  await p.waitForTimeout(500); await p.pic('spieler')
  await p.click('#pl-staff'); await p.waitForTimeout(300); await p.pic('spieler-noten'); await p.click('#pl-staff')
  await p.click('[data-hand=R]'); await p.click('[data-mode=tempo]'); await p.click('[data-sec="0"]'); await p.click('#pl-play'); await robot(p, 5)
  const acc = parseInt(await p.textContent('.result .big')); ok(acc >= 70 && acc <= 85, 'Jede fünfte Note ausgelassen', acc + ' %')
  await p.click('.result >> text=Fertig')
  // Ausgabe auf dem Klavier und Echo-Filter
  await p.click('[aria-label=Einstellungen]'); await p.selectOption('#se-out', 'Testklavier'); await p.pic('einstellungen'); await p.click('text=Schließen')
  await p.click('text=Vorspielen'); await p.click('#pl-play'); await p.waitForTimeout(1500)
  ok(await p.evaluate(() => window.__out.log.filter(x => x[0] === 0x90).length) >= 3, 'Vorspielen klingt über das Klavier'); await p.click('[data-p=exit]')
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
async function workshop() {
  const p = await page()
  await p.goto(url + '#fingersatz'); await p.waitForSelector('.nt')
  await p.selectOption('#fs-song', 'menuett'); await p.click('.nt >> nth=8'); await p.pic('fingersatz')
  const f = await p.textContent('.nt >> nth=8 >> text'); const want = f === '4' ? 3 : 4
  await p.click(`[data-a=setf][data-f="${want}"]`)
  ok(await p.textContent('.nt >> nth=8 >> text') === String(want), 'Eigener Finger bleibt stehen, Rest neu berechnet')
  await p.reload(); await p.selectOption('#fs-song', 'menuett')
  ok(await p.textContent('.nt >> nth=8 >> text') === String(want), 'Eigener Finger überlebt Neuladen')
  await p.goto(url + '#lektion-d1'); await p.click('.fing button >> nth=2'); ok(await p.locator('text=Nicht ganz').count() === 1, 'Frage: falsche Antwort'); await p.click('.fing button >> nth=0'); ok(await p.locator('text=Genau.').count() === 1, 'Frage: richtige Antwort'); await p.pic('frage')
  // Sicherung hin und zurück
  await p.click('[aria-label=Einstellungen]'); await p.click('text=Kopieren'); const t = await p.inputValue('#se-bk'); await p.evaluate(() => localStorage.clear()); await p.fill('#se-bk', '{"kaputt'); await p.click('text=Einfügen und laden'); ok(/keine vollständige/.test(await p.textContent('#se-msg')), 'Kaputte Sicherung wird abgelehnt')
  await p.fill('#se-bk', t); await p.click('text=Einfügen und laden'); ok(await p.evaluate(() => /menuett/.test(localStorage['klavier.v1'])), 'Sicherung geladen')
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
// Kleine Testdateien: MIDI mit zwei Spuren wie aus MuseScore, dazu MusicXML mit Fingersatz und Wiederholung
const vlq = n => { const o = [n & 127]; while (n >>= 7) o.unshift((n & 127) | 128); return o }
const track = e => { const d = e.flat(); return [77, 84, 114, 107, ...[24, 16, 8, 0].map(s => (d.length >> s) & 255), ...d] }
const mel = (ps, ch) => ps.flatMap(p => [[...vlq(0), 0x90 | ch, p, 80], [...vlq(455), 0x90 | ch, p, 0], [...vlq(25), 0xb0 | ch, 7, 100]])
const mid = (...t) => Buffer.from([77, 84, 104, 100, 0, 0, 0, 6, 0, 1, 0, t.length, 480 >> 8, 480 & 255, ...t.flatMap(track)])
const head = [[0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20], [0, 0xff, 0x58, 4, 3, 2, 24, 8]], eot = [[0, 0xff, 0x2f, 0]]
const xml = `<?xml version="1.0"?><score-partwise><work><work-title>Probe</work-title></work><part-list><score-part id="P1"><part-name>Klavier</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><sound tempo="90"/>${['C', 'D', 'E', 'F'].map((s, i) => `<note><pitch><step>${s}</step><octave>4</octave></pitch><duration>1</duration><staff>1</staff>${i === 3 ? '<notations><technical><fingering>1</fingering></technical></notations>' : ''}</note>`).join('')}<backup><duration>4</duration></backup><note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><staff>2</staff></note><barline location="right"><repeat direction="backward"/></barline></measure></part></score-partwise>`
async function files() {
  const p = await page()
  await p.goto(url + '#stuecke')
  const put = (name, buffer) => p.setInputFiles('#file', { name, mimeType: 'application/octet-stream', buffer })
  await put('Mein_Walzer.mid', mid([...head, ...mel([72, 74, 76, 77, 79, 81], 0), ...eot], [...mel([48, 52, 55, 48, 52, 55], 0), ...eot]))
  await p.waitForSelector('#impf'); ok(await p.inputValue('#imp-title') === 'Mein Walzer', 'MIDI gelesen'); ok((await p.locator('#impf select').evaluateAll(s => s.map(x => x.value))).join() === 'R,L', 'Hände richtig zugeordnet'); await p.pic('import')
  await p.fill('#imp-bpm', '60'); await p.click('text=Fingersatz berechnen'); await p.waitForSelector('.way')
  ok(/2 Takte, 60 Schläge/.test(await p.textContent('main')), 'Dreivierteltakt und neues Tempo übernommen')
  await p.click('text=Stück löschen'); await p.click('text=Wirklich löschen?'); await p.waitForSelector('#file', { state: 'attached' }); ok(await p.locator('text=Mein Walzer').count() === 0, 'Stück gelöscht')
  await put('probe.musicxml', Buffer.from(xml)); await p.waitForSelector('#impf'); await p.click('text=Fingersatz berechnen'); await p.waitForSelector('.way')
  ok(/2 Takte, 90/.test(await p.textContent('main')), 'MusicXML gelesen, Wiederholung ausgeschrieben')
  await p.click('text=Fingersatz ändern'); ok(await p.textContent('.nt >> nth=3 >> text') === '1', 'Gedruckter Fingersatz bleibt erhalten')
  await p.goto(url + '#stuecke'); await put('ein.mid', mid([...head, ...mel([48, 72, 50, 74, 52, 76, 53, 77], 0), ...eot])); await p.waitForSelector('#impf'); ok(await p.inputValue('#imp-t0') === 'auto', 'Eine Spur: automatische Teilung')
  await put('quatsch.mid', Buffer.from('hallo')); await p.waitForSelector('#imp .warn'); ok(true, 'Falsche Datei gibt eine Meldung', await p.textContent('#imp'))
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
async function small() {
  const p = await page({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' }, false)
  for (const h of ['heute', 'pfad', 'lektion-d1', 'stuecke', 'stueck-ode', 'fingersatz', 'quellen']) { await p.goto(url + '#' + h); const w = await p.evaluate(() => document.documentElement.scrollWidth); ok(w <= 390, `Telefon ${h} passt in die Breite`, w) }
  await p.pic('dunkel-telefon'); await p.goto(url + '#lektion-d1'); await p.pic('dunkel-lektion'); await p.click('text=Langsam >> nth=0'); await p.click('#pl-play'); await p.waitForTimeout(900)
  const c = await p.locator('#pl-stage').boundingBox(); await p.pic('telefon-spieler'); ok(c.height > 350, 'Telefon: genug Platz für Fallnoten', Math.round(c.height))
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
// Tagesziel in der Kopfzeile, und die Seite lässt sich nicht seitwärts schieben
async function header() {
  const p = await page({ viewport: { width: 744, height: 1133 } }), txt = () => p.textContent('.goal span')
  const played = async s => { await p.evaluate(s => { const d = new Date(), k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; localStorage['klavier.v1'] = JSON.stringify({ set: {}, items: {}, songs: {}, fing: {}, days: { [k]: s } }) }, s); await p.reload() }
  ok(/^0 \/ 15 min$/.test(await txt()), 'Tagesziel beginnt bei null', await txt())
  await played(360)
  for (const h of ['heute', 'pfad', 'stuecke', 'fingersatz']) { await p.goto(url + '#' + h); ok(await txt() === '6 / 15 min', `Tagesziel in der Kopfzeile: ${h}`); ok(await p.evaluate(() => { const n = document.querySelector('.top nav'); return n.scrollWidth <= n.clientWidth }), `Kopfzeile hat Platz: ${h}`) }
  await p.pic('ziel'); await p.goto(url + '#stueck-ode'); await p.click('.way .now'); await p.waitForSelector('.player'); ok(!await p.locator('.goal').isVisible(), 'Beim Spielen kein Tagesziel'); await p.click('[data-p=exit]')
  await played(960); ok(await p.locator('.goal.ok').count() === 1, 'Ziel erreicht'); await p.pic('ziel-erreicht')
  // Echte Wischgesten auf einer absichtlich zu breiten Seite
  const c = await p.context().newCDPSession(p)
  const swipe = async (x, y, dx, dy) => { await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); for (let i = 1; i <= 10; i++) await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * i / 10, y: y + dy * i / 10 }] }); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.waitForTimeout(300) }
  await p.evaluate(() => { document.body.style.overflowX = 'visible'; document.querySelector('main').insertAdjacentHTML('afterbegin', '<div class="scroll" id="tt" style="width:400px;height:100px"><div style="width:1500px;height:100px"></div></div><div style="width:1500px;height:1500px"></div>') })
  await swipe(500, 700, -300, 0); ok(await p.evaluate(() => scrollX) === 0, 'Seite bleibt beim Wischen zur Seite stehen')
  await swipe(300, 110, -200, 0); ok(await p.evaluate(() => document.getElementById('tt').scrollLeft) > 50, 'Breite Tabellen scrollen weiter')
  await swipe(500, 700, 0, -300); ok(await p.evaluate(() => scrollY) > 50, 'Seite scrollt weiter nach unten')
  await p.evaluate(() => { document.documentElement.classList.add('zoomed') }); await swipe(500, 700, -300, 0); ok(await p.evaluate(() => scrollX) > 50, 'Vergrößert lässt sich die Seite verschieben')
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
// Finger im Spieler ändern, Ende im Warten-Modus, Knopffarben
async function fingers() {
  const p = await page()
  const at = i => p.evaluate(i => { const r = document.getElementById('pl-stage').getBoundingClientRect(), b = window.__player.bar(window.__player.song.notes[i]); return b && { x: r.x + b.x + b.w / 2, y: r.y + b.y + b.h / 2 } }, i)
  const fing = i => p.evaluate(i => window.__player.song.notes[i].f, i)
  const pull = async (i, dx) => { const q = await at(i); await p.mouse.move(q.x, q.y); await p.mouse.down(); await p.mouse.move(q.x + dx / 2, q.y); await p.mouse.move(q.x + dx, q.y); return () => p.mouse.up() }
  await p.goto(url + '#stueck-ode'); await p.click('.way .now'); await p.waitForSelector('.player')
  const vis = async h => p.evaluate(h => window.__player.song.notes.filter(n => n.h === h && window.__player.bar(n)).map(n => n.i), h)
  ok(/Zieh einen Balken/.test(await p.textContent('#pl-hint')), 'Hinweis auf das Ziehen'); await p.click('#pl-play'); await p.waitForTimeout(900)
  const [, i] = await vis('R'), f0 = await fing(i), dir = f0 < 4 ? 1 : -1
  const t0 = await p.evaluate(() => window.__player.state.t)
  let up = await pull(i, dir * 46); await p.waitForTimeout(150); await p.pic('ziehen')
  ok(await p.textContent('.pick .on') === String(f0 + dir), 'Ziehen zeigt den neuen Finger', `${f0} auf ${f0 + dir}`); await up()
  ok(await fing(i) === f0 + dir && await p.locator('#pl-pick').isHidden(), 'Losgelassen: Finger gesetzt')
  ok(await p.evaluate(() => window.__player.state.t) >= t0 && await p.evaluate(() => window.__player.st.play), 'Warten läuft nach dem Ziehen weiter')
  await p.evaluate(() => { const s = window.__player.state, g = s.groups[s.gi]; for (const n of g.notes) { key(n.p); key(n.p, false) } }); ok(await p.evaluate(() => window.__player.state.gi) === 1, 'Spielen geht nach dem Ändern weiter'); await p.waitForTimeout(500); await p.pic('gezogen')
  // Antippen, wieder automatisch
  let q = await at(i); await p.mouse.click(q.x, q.y); ok(await p.locator('#pl-pick').isVisible(), 'Antippen öffnet die Auswahl'); await p.pic('auswahl')
  await p.click('.pick .auto'); ok(await fing(i) === f0, 'Auto stellt den berechneten Finger her')
  q = await at(i); await p.mouse.click(q.x, q.y); await p.click(`.pick [data-pf="${f0 + dir}"]`); ok(await fing(i) === f0 + dir, 'Zahl antippen setzt den Finger')
  await p.click('[data-p=exit]'); await p.reload(); await p.click('.way .now'); ok(await fing(i) === f0 + dir, 'Eigener Finger überlebt Neuladen')
  // Linke Hand: Reihenfolge gespiegelt
  await p.click('[data-mode=hoeren]'); await p.waitForTimeout(200)
  const [l] = await vis('L'), l0 = await fing(l), ld = l0 > 1 ? 1 : -1
  up = await pull(l, ld * 46); ok(await p.textContent('.pick') === '54321', 'Links liegt die 5 außen'); await up(); ok(await fing(l) === l0 - ld, 'Links gezogen', `${l0} auf ${await fing(l)}`)
  // Dasselbe mit dem Finger auf dem Bildschirm
  const cdp = await p.context().newCDPSession(p), tp = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  { const [, , j] = await vis('R'), a = await fing(j), s = a < 4 ? 1 : -1, c = await at(j); await tp('touchStart', c.x, c.y); await tp('touchMove', c.x + s * 25, c.y); await tp('touchMove', c.x + s * 46, c.y + 5); await tp('touchEnd'); await p.waitForTimeout(100); ok(await fing(j) === a + s && await p.locator('#pl-pick').isHidden(), 'Ziehen per Touch', `${a} auf ${await fing(j)}`); await p.pic('touch') }
  // Vorspielen hält beim Greifen an
  await p.click('#pl-play'); await p.waitForTimeout(300); q = await at((await vis('R'))[2]); await p.mouse.click(q.x, q.y); ok(!await p.evaluate(() => window.__player.st.play), 'Vorspielen hält beim Greifen an'); await p.keyboard.press('Escape'); ok(await p.locator('#pl-pick').isHidden() && await p.locator('.player').count() === 1, 'Escape schließt nur die Auswahl')
  // Akkord: derselbe Finger zweimal ist unmöglich, alles bleibt gültig
  const valid = await p.evaluate(() => { const by = {}; return window.__player.song.notes.every(n => { const k = n.h + n.s.toFixed(2) + n.f; return by[k] ? false : (by[k] = true) }) }); ok(valid, 'Kein Finger doppelt im Akkord')
  await p.click('[data-p=exit]')
  // Lektion: Fingersatz fest, Ende wartet auf den letzten Ton
  await p.goto(url + '#lektion-l1'); ok(await p.locator('.dr .go').count() === 1, 'Nur eine Übung ist hervorgehoben')
  await p.click('.dr >> nth=0 >> text=Langsam'); await p.waitForTimeout(150); q = await at(0); await p.mouse.click(q.x, q.y); ok(/ist der Fingersatz fest/.test(await p.textContent('#pl-hint')) && await p.locator('#pl-pick').isHidden(), 'Lektion lässt sich nicht verstellen')
  await p.click('#pl-play'); const end = await p.evaluate(() => new Promise(res => { const f = () => { const s = window.__player.state; if (document.querySelector('.result')) return res([s.t, Math.max(...window.__player.song.notes.map(n => n.e))]); const g = s.groups[s.gi]; if (g) for (const n of g.notes) if (!g.got.has(n.p)) { key(n.p); key(n.p, false) } setTimeout(f, 20) }; f() }))
  ok(end[0] >= end[1], 'Warten endet erst nach dem letzten Ton', end.map(x => x.toFixed(2)).join(' nach ')); await p.pic('ergebnis-warten')
  await p.click('.result .go >> text=Jetzt im Tempo'); await robot(p); ok(await p.locator('text=Übung geschafft').count() === 1, 'Direkt weiter im Tempo'); await p.click('.result >> text=Fertig'); ok(await p.locator('.dr.ok').count() === 1 && await p.locator('.dr:not(.ok) .go').count() === 1, 'Hervorgehoben ist jetzt die nächste Übung'); await p.pic('lektion-halb')
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
// Weiterklicken in iPad-Größe: der nächste Schritt muss ohne Scrollen zu sehen sein
async function onward() {
  for (const [n, viewport] of [['quer', { width: 1180, height: 750 }], ['hoch', { width: 820, height: 1080 }]]) {
    const p = await page({ viewport }), it = { n: 0, best: 1, last: '2026-01-01', due: '2099-01-01' }
    const seen = q => p.evaluate(q => { const e = document.querySelector(q), r = e?.getBoundingClientRect(); return !!r && r.height > 0 && r.top >= 60 && r.bottom <= innerHeight }, q)
    await p.goto(url + '#pfad')
    const all = await p.locator('.keys button').evaluateAll(a => a.map(x => x.dataset.l))
    // Alles bis auf die zwölfte Lektion geschafft
    await p.evaluate(([ids, it]) => { const items = {}; for (const l of ids) for (let i = 0; i < 6; i++) items[`d:${l}:${i}`] = items[`z:${l}:${i}`] = it; localStorage['klavier.v1'] = JSON.stringify({ set: {}, items, songs: {}, fing: {}, days: {} }) }, [all.slice(0, 11), it])
    await p.reload(); ok(await seen('.keys .now'), `${n}: Lernpfad zeigt die aktuelle Lektion`)
    await p.evaluate(() => scrollTo(0, 0)); await p.click('.keys .now'); await p.waitForSelector('.les'); ok(await p.evaluate(() => scrollY) === 0, `${n}: Lektion beginnt oben`)
    const id = all[11], z = await p.locator('.quiz.todo').count()
    for (let i = 0; i < z; i++) for (let f = 0; f < 5 && await p.locator('.quiz.todo').count() === z - i; f++) await p.locator('.quiz.todo').first().locator('.fing button').nth(f).click()
    ok(await p.locator('.quiz.todo').count() === 0, `${n}: Fragen beantwortet`, z)
    // Zurück aus dem Spieler: Stelle bleibt
    const b = p.locator('.dr').last().locator('text=Langsam'); await b.scrollIntoViewIfNeeded(); const y = await p.evaluate(() => scrollY); await b.click(); await p.click('[data-p=exit]')
    ok(await seen('.drills .go'), `${n}: nach dem Spieler ist die nächste Übung zu sehen`, `${y} zu ${await p.evaluate(() => scrollY)}`)
    // Ohne Übersicht durch die ganze Lektion
    await p.click('.drills .go'); const steps = []
    for (let i = 0; i < 12; i++) { await p.click('#pl-play'); await (await p.evaluate(() => window.__player.st.mode) === 'tempo' ? robot(p) : wait(p)); const t = await p.textContent('.result .go'); steps.push(t); if (t === 'Nächste Lektion') break; await p.click('.result .go'); if (t === 'Jetzt im Tempo') { await robot(p); const u = await p.textContent('.result .go'); steps.push(u); if (u === 'Nächste Lektion') break; await p.click('.result .go') } }
    ok(steps.at(-1) === 'Nächste Lektion', `${n}: von Übung zu Übung ohne Umweg`, steps.join(', '))
    await p.click('.result >> text=Fertig'); ok(await seen('.next .go'), `${n}: Weiter zur nächsten Lektion ist zu sehen`)
    await p.click('.next .go'); await p.waitForFunction(i => location.hash === '#lektion-' + i, all[12]); await p.waitForTimeout(60); ok(await p.evaluate(() => scrollY) === 0, `${n}: neue Lektion beginnt oben`); await p.pic('weiter-' + n)
    await p.click('.up'); await p.waitForSelector('.keys'); ok(await seen(`.keys [data-l="${all[12]}"]`), `${n}: zurück im Lernpfad bei derselben Lektion`)
    ok(!p.errs.length, `${n}: keine Skriptfehler`, p.errs.join(' | ')); await p.context().close()
  }
}
// Mitten im Durchlauf von vorn anfangen: Knopf, Taste R, Doppeldruck am Klavier
async function redo() {
  const p = await page(), s = () => p.evaluate(() => { const { t, gi, run, st } = window.__player.state; return { t, gi, extra: run.extra.length, play: st.play, a: st.a, rep: st.repeat } })
  const mess = async () => { await p.waitForTimeout(900); await p.evaluate(async () => { for (let i = 0; i < 3; i++) { const s = window.__player.state; for (const n of s.groups[s.gi].notes) { key(n.p); key(n.p, false) } await new Promise(r => setTimeout(r, 60)) } key(30); key(30, false) }) }
  const fresh = (x, m) => ok(x.play && x.gi === 0 && x.extra === 0 && x.t < x.a, m, JSON.stringify(x))
  await p.goto(url + '#stueck-menuett'); await p.click('text=Ganz durchgehen'); await p.waitForSelector('.player')
  ok(!await p.locator('#pl-redo').isVisible(), 'Von vorn erst nach dem Start sichtbar')
  await p.click('[data-sec="1"]'); await p.click('[data-p=repeat]'); await p.click('#pl-play'); await mess()
  const m = await s(); ok(m.gi === 3 && m.extra === 1, 'Durchlauf läuft mit Fehlgriff', JSON.stringify(m)); await p.pic('von-vorn')
  await p.click('#pl-redo'); const x = await s(); fresh(x, 'Knopf: von vorn'); ok(x.a > 0 && x.rep, 'Schleife und Abschnitt bleiben')
  await mess(); await p.keyboard.press('r'); fresh(await s(), 'Taste R: von vorn')
  await mess(); await p.click('#pl-play'); await p.click('#pl-redo'); fresh(await s(), 'Von vorn aus der Pause')
  await p.click('[data-p=exit]')
  await p.click('[aria-label=Einstellungen]'); await p.click('[data-a=learn]'); await p.evaluate(() => { key(21); key(21, false) }); await p.click('text=Schließen')
  await p.click('text=Ganz durchgehen'); await p.evaluate(() => key(21)); await mess()
  await p.evaluate(() => key(21)); ok(!(await s()).play && (await s()).gi === 3, 'Klaviertaste einmal: Pause')
  await p.waitForTimeout(500); await p.evaluate(() => key(21)); ok((await s()).play && (await s()).gi === 3, 'Klaviertaste später nochmal: weiter')
  await p.waitForTimeout(500); await p.evaluate(() => { key(21); key(21, false); key(21) }); fresh(await s(), 'Klaviertaste zweimal schnell: von vorn')
  for (const [w, h] of [[1180, 820], [1024, 768], [744, 1133], [390, 844]]) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(150); await p.pic('von-vorn-' + w); ok(await p.evaluate(() => { const r = document.querySelector('.run').getBoundingClientRect(), h = document.querySelector('.player header'); return r.left >= 0 && r.right <= innerWidth && h.scrollWidth <= h.clientWidth }), `Knöpfe haben Platz: ${w}`) }
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
// Im Tempo steht dabei, warum ein Ton nicht zählt
async function why() {
  const p = await page(); await p.goto(url + '#lektion-v2')
  // plan: Notennummer -> [Tasten, Versatz in Sekunden]
  const run = async (plan, pic) => {
    await p.click('.dr >> nth=0 >> text=Im Tempo'); await p.click('#pl-play')
    const done = p.evaluate(plan => new Promise(res => {
      const todo = window.__player.song.notes.flatMap(n => { const [ks, d] = plan[n.i] || [[n.p], 0]; return ks.map(k => [n.s + d, k]) }).sort((a, b) => a[0] - b[0])
      const f = () => { if (document.querySelector('.result')) return res(); const t = window.__player.state.t; while (todo.length && t >= todo[0][0]) { const k = todo.shift()[1]; key(k); key(k, false) } setTimeout(f, 4) }; f()
    }), plan)
    if (pic) { await p.waitForFunction(() => window.__player.state.run.why.size === 2); await p.pic(pic) }
    await done; const r = await p.textContent('.result'); if (pic) { await p.pic(pic + '-ergebnis'); await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(150); await p.pic(pic + '-telefon'); await p.setViewportSize({ width: 1180, height: 820 }) }
    await p.click('.result >> text=Fertig'); return r
  }
  const late = await run({ 4: [[67], 0.3], 5: [[69], 0.3], 6: [[67], 0.3] }, 'warum')
  ok(/3 Töne waren richtig, kamen aber zu spät/.test(late) && /Takt 2: G 3\d\d ms zu spät, A 3\d\d ms zu spät, G 3\d\d ms zu spät\./.test(late) && !/Takt [13]:/.test(late), 'Zu spät wird erklärt', late)
  const mix = await run({ 1: [[62], -0.3], 2: [[65], 0], 4: [[], 0], 5: [[69, 69], 0], 9: [[69, 72], 0] })
  ok(/Takt 1: D (2|3)\d\d ms zu früh, F statt E\./.test(mix) && /Takt 2: G nicht gespielt, A doppelt\./.test(mix) && /Takt 3: C zu viel\./.test(mix), 'Früh, falsch, ausgelassen, doppelt, zu viel', mix)
  const clean = await run({}); ok(/^100 %/.test(clean) && !/Takt/.test(clean), 'Ohne Fehler keine Fehlerliste', clean)
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
const all = { why, redo, flows, workshop, files, small, header, fingers, onward }
const want = process.argv.slice(2)
if (want.length) for (const k of Object.keys(all)) if (!want.includes(k)) delete all[k]
const limit = (f, ms) => Promise.race([f(), new Promise((_, no) => setTimeout(() => no(new Error('Zeit überschritten')), ms))])
const res = await Promise.allSettled(Object.values(all).map(f => limit(f, 80000)))
res.forEach((r, i) => { if (r.status === 'rejected') ok(false, Object.keys(all)[i], r.reason.message.split('\n').slice(0, 4).join(' ')) })
await b.close()
console.log(bad ? `${bad} Fehler` : 'Alles in Ordnung'); process.exit(bad ? 1 : 0)
