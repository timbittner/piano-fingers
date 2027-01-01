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
  const acc = window.__acc = { inputs: new Map([['i', inp]]), outputs: new Map([['o', outp]]), onstatechange: null }
  navigator.requestMIDIAccess = async () => acc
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
// Der Browser schreibt localStorage verzögert. Wer sofort neu lädt, findet unter Last manchmal noch den alten Stand vor.
const reload = async p => { await p.waitForTimeout(300); await p.reload() }
// Lernstand unterschieben: Das Skript läuft erst in der neuen Seite, aber vor der App. So kommt er immer an.
let seeds = 0
const seed = async (p, o) => { await p.addInitScript(([k, t]) => { if (!localStorage[k]) { localStorage[k] = 1; localStorage['klavier.v1'] = t } }, ['test' + ++seeds, JSON.stringify({ set: {}, items: {}, songs: {}, fing: {}, days: {}, ...o })]); await p.reload() }
// Roboter: spielt im Tempo-Modus jede fällige Note
const robot = (p, skip = 0) => p.evaluate(skip => new Promise(res => {
  let n = 0; const seen = new Set()
  const f = () => {
    const s = window.__player?.state
    if (!s || document.querySelector('.result')) return res(n)
    for (const g of s.groups) for (const x of g.notes) if (!seen.has(x.i) && x.s > s.run.from - 0.02 && s.t >= x.s - 0.02) { seen.add(x.i); if (!skip || ++n % skip) { key(x.p); setTimeout(() => key(x.p, false), 60) } }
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
  await reload(p); await p.selectOption('#fs-song', 'menuett')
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
  // Drei Stimmen, zwei davon in einer Spur: Melodie, mitgespielte Akkordsymbole, Bass. So kam „Henceforth“ aus MuseScore.
  const chord = ps => [...ps.map(k => [0, 0x91, k, 80]), ...ps.map((k, i) => [...vlq(i ? 0 : 1919), 0x91, k, 0]), [1, 0xb1, 7, 100]]
  const lead = [...head, ...[[44, 63, 68, 71], [40, 64, 68, 71]].flatMap(chord), ...mel([78, 75, 80, 78, 78, 71, 71, 73], 0), ...eot], bass = [...mel([44, 44, 44, 44, 40, 40], 0), ...eot]
  await put('symbole.mid', mid(lead, bass)); await p.waitForFunction(() => document.querySelectorAll('#impf select').length === 3)
  const got = await p.locator('#impf .tr').evaluateAll(t => t.map(x => [x.querySelector('select').value, /Akkordsymbol/.test(x.textContent), x.querySelector('small').textContent].join(' ')))
  ok(got.join('; ') === 'aus true 8 Noten, E2 bis H4; R false 8 Noten, H4 bis As5; L false 6 Noten, E2 bis As2', 'Akkordsymbole bleiben weg, der Bass kommt in die linke Hand', got.join('; ')); await p.pic('import-symbole')
  // Meldet sich das Klavier, während der Dateidialog offen ist, darf die Datei nicht verloren gehen
  await p.goto(url + '#heute'); await p.goto(url + '#stuecke')
  const [dlg] = await Promise.all([p.waitForEvent('filechooser'), p.click('#drop')])
  await p.evaluate(() => { window.__in.state = 'disconnected'; window.__acc.onstatechange() }); ok(await p.textContent('.midi') === 'Klavier anschließen', 'Ausgestecktes Klavier steht in der Kopfzeile')
  await p.evaluate(() => { window.__in.state = 'connected'; window.__acc.onstatechange() }); ok(await p.locator('.midi.bereit').count() === 1, 'Wieder eingesteckt auch')
  await dlg.setFiles({ name: 'spaet.mid', mimeType: 'audio/midi', buffer: mid([...head, ...mel([60, 62, 64], 0), ...eot]) }); await p.waitForSelector('#impf', { timeout: 3000 }).catch(() => {}); ok(await p.locator('#impf').count() === 1, 'Datei kommt an, auch wenn sich das Klavier bei offenem Dateidialog meldet')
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
  const played = s => { const d = new Date(); return seed(p, { days: { [`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`]: s } }) }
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
// Startseite: Balken der letzten 7 Tage und Reihenfolge beim Auffrischen
async function today() {
  const p = await page({ viewport: { width: 1180, height: 820 } })
  await p.goto(url + '#pfad'); const all = await p.locator('.keys button').evaluateAll(a => a.map(x => x.dataset.l)); await p.goto(url + '#heute')
  const ago = n => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  const it = n => ({ n: 0, best: 1, last: ago(n + 1), due: ago(n) }), mins = [0, 18, 15, 14, 21, 29, 5]
  // Späte Lektionen sind hier am längsten fällig, die frühen stehen trotzdem oben
  const ls = all.slice(0, 7), items = Object.fromEntries([['s:ode:1:R', it(3)], ['s:ode:0:R', it(9)], ...ls.map((l, i) => [`d:${l}:0`, it(i)]).reverse()])
  await seed(p, { items, days: Object.fromEntries(mins.map((m, i) => [ago(6 - i), m * 60])) })
  const bars = await p.locator('.week div').evaluateAll(a => a.map(d => { const [e, i] = d.children, r = document.createRange(); r.selectNodeContents(e); const t = r.getBoundingClientRect(), b = i.getBoundingClientRect(); return { h: b.height, low: i.className === 'low', off: e.textContent ? Math.abs(t.x + t.width / 2 - b.x - b.width / 2) : 0, bg: getComputedStyle(i).backgroundColor } }))
  ok(mins.every((m, i) => Math.abs(bars[i].h - m / 29 * 96) < 1), 'Balken so hoch wie die Minuten', bars.map(b => Math.round(b.h)).join(' '))
  ok(bars.every(b => b.off < 1), 'Minuten stehen mittig über dem Balken')
  ok(mins.every((m, i) => bars[i].low === m < 15) && bars[3].bg !== bars[2].bg, 'Tage unter dem Tagesziel sind blass')
  const plan = p.locator('.plan li').first(), rows = () => plan.locator('.row').evaluateAll(a => a.map(x => x.dataset.l || x.dataset.id + x.dataset.i))
  ok((await rows()).join() === [ls[0], ls[1], ls[2], ls[6], 'ode0'].join(), 'Auffrischen: drei leichte Übungen, die schwerste, ein Stück', (await rows()).join(' '))
  ok(await plan.locator('.cnt').textContent() === '5 von 9 fällig', 'Auffrischen nennt die Gesamtzahl', await plan.locator('.cnt').textContent()); await p.pic('auffrischen')
  await plan.locator('.row').first().click(); await p.click('#pl-play'); await robot(p); await p.click('.result >> text=Fertig')
  ok((await rows()).join() === [ls[1], ls[2], ls[3], ls[6], 'ode0'].join() && await plan.locator('.cnt').textContent() === '5 von 8 fällig', 'Geschafftes macht Platz für die nächste Übung', (await rows()).join(' '))
  await seed(p, { items: Object.fromEntries(Object.entries(items).filter(([k]) => k[0] === 's' || k === `d:${ls[6]}:0`)) })
  ok((await rows()).join() === [ls[6], 'ode0', 'ode1'].join() && await plan.locator('.cnt').textContent() === '3 fällig', 'Wenige Übungen: Stücke füllen auf, am längsten fällige zuerst', (await rows()).join(' '))
  await seed(p, { items: Object.fromEntries(Object.entries(items).filter(([k]) => k[0] === 'd')) })
  ok((await rows()).join() === [...ls.slice(0, 4), ls[6]].join(), 'Ohne Stück: vier leichte Übungen und die schwerste', (await rows()).join(' '))
  // Vorübungen fallen weg, sobald die große Übung derselben Hand eine Auffrischung überstanden hat, und kommen zurück, wenn sie misslingt
  const small = { 'd:ur:0': it(0), 'd:ur:3': it(0), 'd:ul:0': it(0) }, big = n => ({ ...it(0), n })
  await seed(p, { items: { ...small, 'd:a2:0': big(0) } }); ok((await rows()).join() === 'ur,ur,ul,a2', 'Große Übung gerade erst geschafft: Vorübungen kommen noch', (await rows()).join(' '))
  await seed(p, { items: { ...small, 'd:a2:0': big(1) } }); ok((await rows()).join() === 'ul,a2', 'Große Übung sitzt: Vorübungen dieser Hand fallen weg', (await rows()).join(' '))
  await plan.locator('.row').last().click(); await p.click('#pl-play'); await robot(p, 2); await p.click('.result >> text=Fertig')
  ok(await p.evaluate(() => JSON.parse(localStorage['klavier.v1']).items['d:a2:0'].n) === 0 && (await rows()).join() === 'ur,ur,ul', 'Große Übung misslingt: Vorübungen kommen zurück', (await rows()).join(' '))
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
// „Stelle üben“ spielt nur ein paar Takte. Danach geht es zurück zum Ganzen, auch ohne Taktleiste.
async function spot() {
  const st = p => p.evaluate(() => { const { st } = window.__player.state, { song } = window.__player; return { mode: st.mode, rate: st.rate, bars: [st.a, st.b].map(x => [...song.bars, song.end].findIndex(q => Math.abs(q - x) < 0.01)).join('-') } })
  const go = p => p.textContent('.result .go'), acts = p => p.locator('.result button').allTextContents()
  const slip = async p => { await p.evaluate(() => { key(61); key(61, false) }); await wait(p) }
  const drill = async () => {
    const p = await page(); await p.goto(url + '#lektion-v3'); await p.click('.dr >> nth=0 >> text=Im Tempo'); await p.click('#pl-play'); await p.waitForSelector('.result', { timeout: 30000 })
    await p.click('text=Stelle üben'); let x = await st(p); ok(x.bars === '0-2' && x.mode === 'warten', 'Stelle üben: nur die Takte um den Fehler', x.bars); ok(await p.textContent('#pl-hint') === 'Jetzt nur Takt 1 bis 2.', 'Stelle üben sagt, welche Takte kommen')
    await wait(p); ok(await go(p) === 'Wieder ganz' && !(await acts(p)).includes('Jetzt im Tempo'), 'Nach der Stelle geht es zurück zum Ganzen', (await acts(p)).join(', ')); await p.pic('stelle')
    await p.click('.result .go'); x = await st(p); ok(x.bars === '0-4' && x.mode === 'tempo' && x.rate === 1, 'Wieder ganz, im Modus von vorher', JSON.stringify(x))
    await robot(p); ok(await p.locator('text=Übung geschafft').count() === 1, 'Danach zählt die Übung'); ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
  }
  const top = async () => {
    const p = await page(); await p.goto(url + '#lektion-v3'); await p.click('.dr >> nth=0 >> text=Langsam'); await p.click('#pl-play'); await slip(p); await p.click('text=Stelle üben'); await slip(p)
    ok(await go(p) === 'Stelle nochmal' && (await acts(p)).includes('Wieder ganz'), 'Sitzt die Stelle nicht, kommt sie zuerst nochmal', (await acts(p)).join(', '))
    await p.click('.result .go'); ok((await st(p)).bars === '0-2', 'Stelle nochmal bleibt bei der Stelle')
    await p.click('[data-mode=tempo]'); ok((await st(p)).bars === '0-4', 'Moduswechsel holt die ganze Übung zurück'); ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
  }
  const cell = async () => {
    const p = await page(); await p.goto(url + '#stueck-ode'); await p.click('.way .now'); await p.waitForSelector('.player'); const x = await st(p); await p.click('#pl-play'); await slip(p); await p.click('.result >> text=Stelle üben'); await wait(p)
    ok(/^Wieder Takt 1 bis \d$/.test(await go(p)), 'Im Übeweg zurück zum Abschnitt', await go(p)); await p.click('.result .go'); ok((await st(p)).bars === x.bars, 'Der Abschnitt ist wieder gewählt', x.bars); ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
  }
  const past = async () => {
    const p = await page(); await p.goto(url + '#stueck-ode'); await p.click('.way .now'); await p.waitForSelector('.player'); await p.click('[data-mode=tempo]'); await p.click('#pl-play')
    // Der erste Ton nach dem Ausschnitt, pünktlich gespielt
    const [, played] = await Promise.all([robot(p), p.evaluate(() => new Promise(res => { const f = () => { const s = window.__player.state, n = window.__player.song.notes.find(n => n.h === 'R' && n.s > s.st.b - 0.02); if (s.t >= n.s) { key(n.p); key(n.p, false); res(true) } else setTimeout(f, 8) }; f() }))])
    ok(played && await p.textContent('.result .big') === '100 %', 'Weiterspielen über den Ausschnitt hinaus kostet nichts', await p.textContent('.result')); ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
  }
  await Promise.all([drill(), top(), cell(), past()])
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
  await p.click('[data-p=exit]'); await reload(p); await p.click('.way .now'); ok(await fing(i) === f0 + dir, 'Eigener Finger überlebt Neuladen')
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
  await Promise.all([['quer', { width: 1180, height: 750 }], ['hoch', { width: 820, height: 1080 }]].map(async ([n, viewport]) => {
    const p = await page({ viewport }), it = { n: 0, best: 1, last: '2026-01-01', due: '2099-01-01' }
    const seen = q => p.evaluate(q => { const e = document.querySelector(q), r = e?.getBoundingClientRect(); return !!r && r.height > 0 && r.top >= 60 && r.bottom <= innerHeight }, q)
    await p.goto(url + '#pfad')
    const all = await p.locator('.keys button').evaluateAll(a => a.map(x => x.dataset.l))
    // Alles bis auf die zwölfte Lektion geschafft
    await seed(p, { items: Object.fromEntries(all.slice(0, 11).flatMap(l => [0, 1, 2, 3, 4, 5].flatMap(i => [[`d:${l}:${i}`, it], [`z:${l}:${i}`, it]]))) })
    ok(await seen('.keys .now'), `${n}: Lernpfad zeigt die aktuelle Lektion`)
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
  }))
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
  const w = wait(p); await p.waitForFunction(() => /getroffen/.test(document.getElementById('pl-hint').textContent)); await p.waitForTimeout(400); ok(/^\d+ % getroffen\.$/.test(await p.textContent('#pl-hint')), 'Schleife: Nach jedem Durchlauf steht kurz da, wie er lief', await p.textContent('#pl-hint')); await p.click('[data-p=repeat]'); await w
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
// Finger auf dem Bildschirm mit eigener Uhr, damit ein Schnipser auch auf einem lahmen Rechner schnell ist.
// pull zieht und lässt den Finger liegen, flick lässt mit Schwung los.
async function finger(p) {
  const c = await p.context().newCDPSession(p)
  let at = 0
  const send = (type, x, y, ms) => { at = ms ? at + ms : Date.now(); return c.send('Input.dispatchTouchEvent', { type, touchPoints: x == null ? [] : [{ x, y }], timestamp: at / 1000 }) }
  const move = async (x, y, dx, dy) => { for (let i = 1; i <= 6; i++) await send('touchMove', x + dx * i / 6, y + dy * i / 6, 16) }
  const pull = async (x, y, dx, dy) => { await send('touchStart', x, y); await move(x, y, dx, dy); await p.waitForTimeout(120) }
  return { send, move, pull, end: () => send('touchEnd'), flick: async (x, y, dx, dy) => { await send('touchStart', x, y); await move(x, y, dx, dy); await send('touchEnd', null, null, 8) }, tap: async (x, y) => { await send('touchStart', x, y); await send('touchEnd') } }
}
const state = p => p.evaluate(() => { const { t, gi, goal, page, pg, line, run, st, stops, groups, X } = window.__player.state; return { t, gi, goal, page, line, stops, play: st.play, from: run.from, cut: run.cut, hits: run.hit.size, miss: [...run.miss].map(i => window.__player.song.notes[i].s), a: pg.map(x => x.a), last: pg.map(x => x.last), x: window.__player.song.notes.map(n => X(n.s)), n: window.__player.song.notes.map(n => n.s), g: groups.map(g => g.s) } })
const play = (p, n) => p.evaluate(async n => { for (let i = 0; i < n; i++) { const s = window.__player.state; for (const q of s.groups[s.gi].notes) { key(q.p); key(q.p, false) } await new Promise(r => setTimeout(r, 40)) } }, n)
const near = (a, b, d) => Math.abs(a - b) <= d
// Notenseite: Die Noten stehen, der rote Strich wandert, am Ende wird umgeblättert. Wischen, antippen, Strich ziehen.
async function leaves() {
  const p = await page(), f = await finger(p), s = () => state(p), hint = () => p.textContent('#pl-hint')
  await p.goto(url + '#stueck-menuett'); await p.click('.acts >> text=Vorspielen'); await p.waitForSelector('.player'); await p.click('#pl-staff'); await p.waitForTimeout(150)
  const n = await p.locator('#pl-notes').boundingBox(), y = n.y + 70, notes = await p.evaluate(() => window.__player.song.notes.map(n => n.s)), at = i => notes.findIndex(x => near(x, i, 0.01))
  let a = await s(), b; ok(a.a.length === 4 && a.a.join() === (await p.evaluate(() => window.__player.song.sections.map(x => x.a))).join(), 'Jeder Abschnitt ist eine Notenseite', a.a.map(x => x.toFixed(2)).join(' '))
  await p.click('#pl-play'); await p.waitForTimeout(1200); a = await s(); await p.waitForTimeout(500); b = await s()
  ok(a.page === 0 && b.x.every((x, i) => near(x, a.x[i], 0.01)) && b.line > a.line + 30, 'Noten stehen, der Strich wandert', `${Math.round(a.line)} auf ${Math.round(b.line)}`)
  await f.tap(a.x[at(a.last[0])] + 4, y); await p.waitForTimeout(60); b = await s(); ok(b.play && b.page === 0 && b.t >= a.last[0] - 0.05, 'Antippen springt zur Note und spielt weiter', b.t.toFixed(2))
  await p.waitForFunction(() => window.__player.state.page === 1); b = await s(); ok(b.t > a.last[0] + 0.05 && near(b.t, a.a[1], 0.45), 'Umblättern am Seitenende', `${b.t.toFixed(2)} bei ${a.a[1].toFixed(2)}`)
  await p.waitForTimeout(600); b = await s(); ok(b.line < 260 && near(b.x[at(a.a[1])], 70, 2), 'Neue Seite beginnt links, der Strich auch', Math.round(b.line)); await p.pic('seite-2')
  await p.click('#pl-play'); const t = (await s()).t
  // Wischen: die Seite hängt am Finger, danach steht der Strich am Seitenanfang
  await f.pull(700, y, -300, 0); b = await s(); ok(near(b.x[at(a.a[2])], a.x[at(a.a[2])] - (a.x[at(a.a[1])] - 70) - 292, 3) && b.t === t, 'Beim Wischen folgt die Seite dem Finger'); await p.pic('seite-wischen'); await f.end(); await p.waitForTimeout(500)
  b = await s(); ok(b.page === 2 && near(b.t, a.a[2], 0.01) && !b.play && /Weiter ab Takt 9/.test(await hint()), 'Nach links gewischt: nächste Seite, Strich am Anfang', await hint())
  await f.flick(500, y, 90, 0); await p.waitForTimeout(500); b = await s(); ok(b.page === 1 && near(b.t, a.a[1], 0.01), 'Kurzer Schwung nach rechts: eine Seite zurück')
  await f.pull(700, y, -60, 0); await f.end(); await p.waitForTimeout(400); b = await s(); ok(b.page === 1 && near(b.x[at(a.a[1])], 70, 1), 'Zu kurz gewischt: Seite springt zurück')
  await f.pull(700, y, 0, 60); await f.end(); await p.waitForTimeout(100); ok((await s()).t === b.t, 'Senkrecht über die Noten gewischt: nichts passiert')
  // Strich ziehen: folgt dem Finger über die Seite und rastet auf der nächsten Note ein
  await f.pull(b.line, y, 330, 0); let c = await s(); ok(c.page === 1 && near(c.line - b.line, 322, 3), 'Der rote Strich folgt dem Finger', `${Math.round(c.line - b.line)} px`); await p.pic('strich'); await f.end(); await p.waitForTimeout(400)
  c = await s(); ok(c.stops.some(x => near(x, c.t, 0.001)) && c.goal === c.t && c.page === 1, 'Losgelassen: rastet auf einer Note ein', c.t.toFixed(2))
  await f.pull(c.line, y, 900, 0); await f.end(); await p.waitForTimeout(400); c = await s(); ok(c.page === 1 && near(c.t, a.last[1], 0.01), 'Der Strich bleibt auf seiner Seite')
  await p.click('#pl-play'); await p.waitForFunction(() => window.__player.state.page === 2); await p.click('#pl-play'); await p.waitForTimeout(100); ok((await s()).page === 2, 'Pause beim Umblättern: die neue Seite bleibt liegen')
  // Während das Blatt noch gleitet, gilt die Note, die beim Aufsetzen unter dem Finger lag
  await p.evaluate(() => { const nv = document.querySelector('#pl-notes'), r = nv.getBoundingClientRect(), g = window.__player.state, i = window.__player.song.notes.findIndex(n => n.s > g.pg[2].a - 0.01) + 6, send = (t, clientX) => nv.dispatchEvent(new PointerEvent(t, { pointerId: 98, isPrimary: true, clientX, clientY: r.top + 70 })); nv.setPointerCapture = () => {}
    send('pointerdown', 700); send('pointermove', 500); send('pointercancel', 500); const x = g.X(window.__player.song.notes[i].s) + 4; send('pointerdown', x); setTimeout(() => { send('pointerup', x); delete nv.setPointerCapture }, 250) })
  await p.waitForTimeout(500); c = await s(); ok(near(c.t, notes[at(a.a[2]) + 6], 0.01), 'Antippen in der Bewegung trifft die berührte Note', `${c.t.toFixed(2)} statt ${notes[at(a.a[2]) + 6].toFixed(2)}`)
  // Kommt das Loslassen eines Fingers nie an, hängt danach nichts
  await p.evaluate(() => { const nv = document.querySelector('#pl-notes'), send = (t, clientX) => nv.dispatchEvent(new PointerEvent(t, { pointerId: 99, isPrimary: true, clientX, clientY: nv.getBoundingClientRect().top + 70 })); nv.setPointerCapture = () => {}; send('pointerdown', 700); send('pointermove', 640); delete nv.setPointerCapture })
  c = await s(); await f.tap(c.x[at(a.a[2]) + 3] + 4, y); await p.waitForTimeout(300); ok(near((await s()).t, notes[at(a.a[2]) + 3], 0.01), 'Ein verlorener Finger blockiert nichts')
  // Im Abschnitt gibt es nur die eine Seite, und sie sieht aus wie im ganzen Stück
  await p.click('[data-sec="1"]'); await p.waitForTimeout(100); c = await s(); ok(c.a.length === 1 && near(c.x[at(a.a[1]) + 5], b.x[at(a.a[1]) + 5], 0.5), 'Ein Abschnitt sieht immer gleich aus')
  await f.flick(700, y, -200, 0); await p.waitForTimeout(400); c = await s(); ok(c.a.length === 1 && c.page === 0 && c.goal == null && /roten Griffen/.test(await hint()), 'Am Abschnittsende geht es nicht weiter', await hint())
  await p.waitForFunction(() => !/Griffen/.test(document.querySelector('#pl-hint').textContent)); await f.tap(1160, y); await p.waitForTimeout(60); ok((await s()).goal == null && /roten Griffen/.test(await hint()), 'Antippen dahinter nennt den Grund')
  // Schmaler: wo ein Abschnitt nicht passt, wird am Takt geteilt
  await p.click('[data-sec=all]')
  for (const [w, h] of [[1024, 768], [744, 1133], [390, 844]]) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(200); await p.pic('seite-' + w); const bars = await p.evaluate(() => window.__player.song.bars); c = await s(); ok(c.a.every(x => bars.includes(x)) && (w < 600 ? c.a.length > 4 : c.a.length === 4), `Seiten bei ${w} px`, c.a.length) }
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
// Spulen am Hintergrund der Fallnoten, und was danach gewertet wird
async function scrub() {
  const p = await page(), f = await finger(p), s = () => state(p), hint = () => p.textContent('#pl-hint')
  const bar = i => p.evaluate(i => window.__player.bar(window.__player.song.notes[i]), i), items = () => p.evaluate(() => JSON.parse(localStorage['klavier.v1']).items)
  await p.goto(url + '#stueck-ode'); await p.click('.way .now'); await p.waitForSelector('.player'); await p.waitForTimeout(150)
  const c = await p.locator('#pl-stage').boundingBox(), x = c.x + 30, y = c.y + 260
  // Warten: zurückschieben, Finger liegt
  await p.click('#pl-play'); await p.waitForTimeout(700); await play(p, 6); await p.waitForTimeout(800); let a = await s(), b
  await f.pull(x, y, 0, -60); const y1 = (await bar(8)).y; await f.move(x, y - 60, 0, -100); await p.waitForTimeout(60); const y2 = (await bar(8)).y; b = await s()
  ok(near(y2 - y1, -100, 2) && b.t < a.t - 0.5, 'Fallnoten folgen dem Finger', `${(y2 - y1).toFixed(1)} px`); ok(await hint() === 'Takt ' + await p.evaluate(t => window.__player.song.bars.filter(x => x < t + 0.02).length, b.t), 'Beim Spulen steht der Takt da', await hint()); await p.pic('spulen')
  await p.waitForTimeout(200); ok((await s()).t === b.t && b.hits === a.hits, 'Solange der Finger liegt, steht alles still')
  await f.end(); await p.waitForTimeout(500); b = await s(); ok(b.play && b.goal == null && b.gi < a.gi && near(b.t, b.g[b.gi], 0.03) && b.from === b.t && b.stops.includes(b.t), 'Losgelassen: rastet ein und wartet auf diese Note', `Griff ${b.gi} statt ${a.gi}`)
  ok(b.hits === b.gi, 'Was nach der Stelle kam, ist vergessen', b.hits)
  await play(p, 1); ok((await s()).gi === b.gi + 1, 'Spielen geht dort weiter')
  // Bis zum Ende: Ergebnis ja, geschafft nein. Ein Durchlauf am Stück zählt.
  await wait(p); ok(/^100 %/.test(await p.textContent('.result')) && /Du hast gespult/.test(await p.textContent('.result')) && !(await items())['s:ode:0:R'], 'Gespulter Durchlauf zählt nicht als geschafft', await p.textContent('.result')); await p.pic('gespult')
  // Nach dem Ergebnis zurückschieben und von dort weiter
  await f.pull(x, y, 0, -200); ok(await p.locator('.result').count() === 0, 'Spulen räumt das Ergebnis weg'); await f.end(); await p.waitForTimeout(300); b = await s(); ok(!b.play && b.goal === b.t && /Weiter ab Takt/.test(await hint()), 'In der Pause wartet die Stelle auf Start', await hint())
  await p.click('#pl-play'); await p.waitForTimeout(60); b = await s(); ok(b.play && b.from > 0 && b.gi > 0 && near(b.t, b.from, 0.03), 'Start beginnt an der Stelle')
  // Ganz nach vorn geschnippt ist ein neuer Durchlauf
  for (let i = 0; i < 12 && (await s()).t > 0; i++) await f.flick(x, y + 100, 0, -240)
  await p.waitForTimeout(900); b = await s(); ok(b.play && !b.cut && b.gi === 0 && b.hits === 0, 'Mit Schwung an den Anfang: neuer Durchlauf'); await wait(p); ok(/^100 %/.test(await p.textContent('.result')) && /Feld geschafft/.test(await p.textContent('.result')) && (await items())['s:ode:0:R']?.n === 0, 'Von vorn am Stück gespielt zählt'); await p.click('.result >> text=Fertig')
  // Antippen und Abbruch ändern nichts, ein Balken ist kein Hintergrund
  await p.click('text=Ganz durchgehen'); await p.click('#pl-play'); await p.waitForTimeout(700); await play(p, 5); await p.waitForTimeout(800); await p.evaluate(() => { key(30); key(30, false) }); a = await s()
  await f.tap(x, y); await f.pull(x, y, 0, 100); await f.send('touchCancel'); await p.waitForTimeout(60); b = await s(); ok(b.t === a.t && b.gi === a.gi && !b.cut && b.play, 'Antippen und Abbruch ändern nichts')
  await f.pull(x, y, 0, -40); await f.move(x, y - 40, 0, 42); await p.waitForTimeout(120); await f.end(); await p.waitForTimeout(60); b = await s(); ok(b.gi === a.gi && !b.cut && await p.evaluate(() => { const s = window.__player.state; return s.groups[s.gi].err === 1 }), 'Hin und zurück: der Fehlgriff bleibt stehen')
  { const i = await p.evaluate(() => window.__player.song.notes.find(n => n.h === 'R' && window.__player.bar(n)?.y > 60 && window.__player.bar(n).y < 250).i), q = await bar(i); await f.pull(c.x + q.x + q.w / 2, c.y + q.y + q.h / 2, 0, -80); ok((await s()).t === a.t && await p.locator('#pl-pick').isVisible(), 'Am Balken wird nicht gespult'); await f.end(); await p.keyboard.press('Escape') }
  // Im Tempo: zurück heißt mit Einzähler neu ansetzen, vorwärts lässt Töne aus, ohne sie anzukreiden
  await p.click('[data-hand=R]'); await p.click('[data-mode=tempo]'); await p.click('#pl-play'); await p.waitForFunction(() => window.__player.state.t > 3.2); a = await s(); ok(a.miss.length > 3, 'Im Tempo: nichts gespielt, alles verpasst', a.miss.length)
  await f.pull(x, y, 0, -200); await f.end(); await p.waitForTimeout(300); b = await s(); ok(b.play && b.goal === b.t && b.miss.length === a.miss.length, 'Im Tempo: liegt nach dem Loslassen kurz still, zum Nachfassen')
  await p.waitForTimeout(700); b = await s(); ok(b.play && b.from > 0 && b.from < a.t - 0.5 && b.t < b.from - 1 && b.miss.length && b.miss.every(m => m < b.from) && b.cut, 'Im Tempo: Einzähler vor der Stelle, davor bleibt die Wertung', `${b.t.toFixed(2)} vor ${b.from.toFixed(2)}`); await p.pic('spulen-tempo')
  const end = b.stops.at(-1); for (let i = 0; i < 20 && (await s()).t < end - 7; i++) await f.flick(x, y - 120, 0, 240)
  await p.waitForTimeout(1500); b = await s(); ok(b.from >= end - 8 && b.miss.every(m => m < a.t), 'Vorgespult: Übersprungenes ist kein Fehler', `ab ${b.from.toFixed(2)} von ${end.toFixed(2)}`)
  await robot(p); a = await s(); ok(a.hits > 5 && a.miss.length === b.miss.length && await p.textContent('.result .big') === Math.round(a.hits / (a.hits + a.miss.length) * 100) + ' %', 'Gewertet wird nur, was dran war', `${await p.textContent('.result .big')}, ${a.hits} getroffen, ${a.miss.length} verpasst`); await p.click('.result >> text=Fertig')
  // Vorspielen läuft ohne Einzähler weiter
  await p.click('.acts >> text=Vorspielen'); await p.click('#pl-play'); await p.waitForFunction(() => window.__player.state.t > 2.4); await f.pull(x, y, 0, -160); await f.end(); await p.waitForTimeout(100); b = await s(); await p.waitForTimeout(1000); a = await s(); ok(b.play && b.t < 2 && b.t === b.goal && a.from === b.t && a.t > b.t + 0.2 && a.t < b.t + 1.2, 'Vorspielen läuft an der Stelle weiter', `${b.t.toFixed(2)}, dann ${a.t.toFixed(2)}`)
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
// Metronom, wie es zu hören ist. „Für Elise“ steht im 3/8-Takt und beginnt mit einem Auftakt auf der Drei.
async function beat() {
  const p = await page(), f = await finger(p), e = 60 / 66 / 2 // ein Achtel
  await p.evaluate(() => { window.__k = []; const go = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (at) { const s = window.__player.state; window.__k.push([s.t + (at - this.context.currentTime) * s.st.rate, this.frequency.value > 1000]); return go.call(this, at) } })
  // Alle Klicks als Achtel gezählt, der Auftakt ist 0. Betont sein darf nur jede Eins: -5, -2, 1, 4 ...
  const heard = async (from, m) => { const k = await p.evaluate(() => window.__k.splice(0)); ok(k.length > 6 && k.every(([t, strong], i) => near(t / e, from + i, 0.4) && strong === ((from + i - 1) % 3 === 0)), m, k.map(([t, strong]) => (t / e).toFixed(1) + (strong ? '!' : '')).join(' ')) }
  const until = t => p.waitForFunction(t => window.__player.state.t > t, t)
  await p.goto(url + '#stueck-elise'); await p.click('text=Ganz durchgehen'); await p.waitForSelector('.player'); await p.click('#pl-staff'); await p.click('[data-mode=tempo]'); await p.click('#pl-play'); await until(5 * e)
  await heard(-5, 'Für Elise: gleichmäßige Achtel, Einzähler ab der Eins, Auftakt unbetont')
  // Takt 2 beginnt beim vierten Achtel, sein zweites ist das fünfte
  const y = (await p.locator('#pl-notes').boundingBox()).y + 70, tap = async i => { const s = await state(p); await f.tap(s.x[s.x.findIndex((_, k) => near(s.n[k], i * e, 0.02))] + 4, y); await p.waitForTimeout(100); await p.evaluate(() => { window.__k.length = 0 }); await until((i + 2.5) * e) }
  await tap(4); await heard(-2, 'Auf einen Taktanfang gespult: zwei Takte Einzähler')
  await tap(5); await heard(1, 'Mitten in den Takt gespult: kürzerer Einzähler, Betonung bleibt auf der Eins')
  await p.click('[data-sec="1"]'); await p.evaluate(() => { window.__k.length = 0 }); await p.click('#pl-play'); const a = await p.evaluate(() => window.__player.st.a); await until(a + 2.5 * e); await heard(Math.round(a / e) - 6, 'Zweiter Abschnitt: genug Zeit, die Hände zu holen')
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
// Beschriftung: „Für Elise“ hat Dis und Gis, nicht Es und As, und beginnt mit einem Auftakt statt mit Takt 0
async function labels() {
  const p = await page(); await p.goto(url + '#stueck-elise'); let t = await p.textContent('main')
  ok(/8 Takte/.test(t) && /Takt 1 bis 4/.test(t) && !/Takt 0/.test(t), 'Der Auftakt zählt nicht als Takt 0')
  await p.click('text=Ganz durchgehen'); await p.waitForSelector('.player'); t = (await p.locator('.strip button').evaluateAll(a => a.map(b => b.ariaLabel))).join(', '); ok(t === 'Takt 1 bis 4, Takt 5 bis 8' && await p.textContent('.strip') === '12345678', 'Abschnitte heißen 1 bis 4 und 5 bis 8, der Auftakt bleibt ohne Nummer', t)
  await p.click('[data-sec="0"]'); await p.click('#pl-play'); await p.waitForTimeout(700); await p.evaluate(() => { for (let i = 0; i < 2; i++) { key(61); key(61, false) } }); await wait(p)
  t = await p.textContent('.result'); ok(/liegen im Auftakt\./.test(t), 'Fehler im Auftakt heißen auch so', t)
  await p.click('.result >> text=Nochmal'); await p.click('[data-mode=tempo]'); await p.click('[data-rate="1"]'); await p.click('#pl-play'); await p.waitForSelector('.result', { timeout: 30000 })
  t = await p.textContent('.result'); ok(/Gis nicht gespielt/.test(t) && !/\b(As|Es)\b/.test(t), 'Auswertung nennt Gis, nicht As', t); await p.click('.result >> text=Fertig')
  await p.goto(url + '#fingersatz'); await p.selectOption('#fs-song', 'elise'); await p.click('.nt >> nth=1'); t = await p.textContent('.detail h2'); ok(/^Dis mit Finger/.test(t), 'Werkstatt nennt Dis, nicht Es', t)
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
// Endlosmodus: startet mit dem ersten Griff, wächst beim Spielen, hält an, wenn nichts mehr kommt, und nimmt danach eine Hand ab
async function endless() {
  const p = await page(), hint = () => p.textContent('#pl-hint'), items = () => p.evaluate(() => JSON.parse(localStorage['klavier.v1']))
  const s = () => p.evaluate(() => { const { t, goal, run, st, need } = window.__player.state, { rounds, song } = window.__player.flow; return { t, goal, play: st.play, rate: st.rate, from: run.from, hits: run.hit.size, extra: run.extra.length, need: [...need], bars: song.bars, a: rounds.map(r => r.a), roles: rounds.map(r => r.role).join(''), loops: rounds.map(r => r.loop), sign: window.__player.flow.sign(rounds.at(-1)) } })
  const until = (f, x) => p.waitForFunction(f, x, { timeout: 25000 }), rate = x => p.evaluate(x => { window.__player.st.rate = x }, x)
  const grip = () => p.evaluate(() => { for (const x of [...window.__player.state.need]) key(x) })
  // Was die App spielt, geht hier über den MIDI-Ausgang und steht dann in __app, nach Rollen sortiert
  await p.click('[aria-label=Einstellungen]'); await p.selectOption('#se-out', 'Testklavier'); await p.click('text=Schließen'); const old = await items()
  await p.evaluate(() => { window.__app = { L: [], R: [], B: [] }; window.__out.send = ([c, n]) => { const w = window.__player; if (c === 0x90) window.__app[w.flow.at(w.state.t + 0.15).role].push(n) } })
  // Der Zufall wählt als zweite Schleife die Welle. Die hat weniger Noten je Takt, beim Anhalten muss also auch die Notenseite neu werden.
  await p.evaluate(() => { let n = 0; Math.random = () => (n++ === 1 ? 0 : 0.9) })
  await p.click('[data-a=endlos]'); await p.waitForSelector('.player'); await p.waitForTimeout(300); let a = await s(), b
  ok(!a.play && a.t === 0 && a.need.join() === '53,57,60' && /Spiel den ersten Griff/.test(await hint()), 'Endlos wartet auf den ersten Griff', await hint()); await p.pic('endlos')
  await p.evaluate(() => { for (const x of [50, 53, 57, 60]) { key(x); key(x, false) } key(53); key(57) }); await p.waitForTimeout(150); a = await s(); ok(!a.play && a.need.join() === '60', 'Ein halber Griff startet nicht, Suchen auch nicht', a.need)
  await p.evaluate(() => key(60)); b = await s(); await p.waitForTimeout(300); a = await s(); ok(a.play && b.t >= 0 && a.t > b.t && a.t < 0.6 && a.hits === 3 && !a.extra, 'Der ganze Griff startet, ohne Einzähler', a.t.toFixed(2))
  // Lange Balken verblassen, wenn die Taste zu früh hochgeht. Das Pedal hält sie auch. Gezählt wird das nicht.
  const shade = () => p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => { const w = window.__player, q = w.bar(w.song.notes[0]), c = document.getElementById('pl-stage'), d = c.width / c.clientWidth; r(c.getContext('2d').getImageData((q.x + 5) * d, (q.y + 30) * d, 1, 1).data[0]) }))))
  await until(() => window.__player.state.t > 0.5); const held = await shade(); await p.evaluate(() => { for (const x of [53, 57, 60]) key(x, false) }); const gone = await shade(); await p.evaluate(() => window.__in.onmidimessage({ data: [0xb0, 64, 127] })); const pedal = await shade(); await p.evaluate(() => window.__in.onmidimessage({ data: [0xb0, 64, 0] })); a = await s()
  ok(held > 240 && gone < 190 && pedal === held && a.hits === 3 && !a.extra && a.play, 'Zu früh losgelassen: der Balken verblasst, mehr nicht', [held, gone, pedal].join(' '))
  await p.evaluate(() => { key(69); key(69, false) }); a = await s(); await p.evaluate(() => { key(68); key(68, false) }); b = await s(); ok(!a.extra && b.extra === 1, 'Die Hand der App mitspielen ist kein Fehler, eine falsche Taste schon', `${a.extra}, ${b.extra}`)
  // Der Roboter spielt alles, was dran ist. Links, rechts, zweimal beide, dann geht es gleich beidhändig weiter.
  await p.evaluate(() => { window.bot = true; const seen = new Set(); const f = () => { const w = window.__player; if (!w) return; const { groups, run, st, t } = w.state; if (window.bot && st.play) for (const g of groups) for (const n of g.notes) { const k = n.i + '/' + n.s + '/' + run.from; if (!seen.has(k) && !run.hit.has(n.i) && n.s > run.from - 0.02 && t >= n.s - 0.02 && t < n.s + 0.5) { seen.add(k); key(n.p); setTimeout(() => key(n.p, false), 60) } } setTimeout(f, 8) }; f() })
  // In dreifachem Tempo ist die Minute noch lange nicht um, also wechselt zuerst das Muster und nicht die Akkorde.
  const top = x => p.evaluate(x => { window.__player.flow.top = x }, x)
  await rate(3); await top(3); await until(() => window.__player.state.t > window.__player.flow.rounds[3]?.b - 3.3); await rate(1.4); await top(0.6); b = await s()
  ok(b.roles === 'LRBBB' && b.loops.join('') === '11112' && b.sign.join() === 'Welle', 'Erst links, dann rechts, dann beide, danach gleich beidhändig', `${b.roles} ${b.sign}`)
  const app = await p.evaluate(() => window.__app); ok(app.L.length === 32 && app.L.every(x => x > 61) && app.R.length === 12 && app.R.every(x => x < 63) && !app.B.length, 'Die App spielt genau die andere Hand', `${app.L.length}, ${app.R.length}, ${app.B.length}`)
  ok(b.hits > 105 && b.extra === 1 && b.play && await hint() === '', 'Der Strom läuft ohne Unterbrechung durch', `${b.hits} getroffen`); await p.pic('endlos-beide')
  // Im letzten Takt einer Runde die Hände weg: Er hält am Anfang dieses Takts, die Runde danach wird neu gewählt. Die Noten oben müssen dazu passen.
  await p.click('#pl-staff'); await until(() => window.__player.state.t > window.__player.flow.rounds[3].b - 2.5); await p.evaluate(() => { window.bot = false }); await until(() => !window.__player.state.st.play); await p.waitForTimeout(500); a = await s()
  const n = a.a.findIndex(x => x > a.goal), at = a.bars.indexOf(a.goal); ok(a.t === a.goal && at % 4 === 3 && a.rate === 1.25 && /^Angehalten.*Tempo 125 weiter/.test(await hint()), 'Hände weg: hält am Taktanfang und wird langsamer', `Takt ${at + 1}, ${await hint()}`); await p.pic('endlos-halt')
  ok(n === 4 && /^LRBB[LR]$/.test(a.roles) && a.loops[4] === 1 && /^Nur (links|rechts)$/.test(a.sign.join()), 'Danach nimmt die App eine Hand ab', `${a.roles} ${a.sign}`)
  ok(await p.evaluate(() => { const { pg, X } = window.__player.state, ns = window.__player.song.notes, d = ns.map((n, i) => X(n.s) - pg.at[i]); return pg.at.length === ns.length && d.every(x => Math.abs(x - d[0]) < 0.01) }), 'Notenseite passt zur neuen Runde')
  await p.evaluate(() => { window.bot = true }); await grip(); await p.waitForTimeout(100); b = await s(); ok(b.play && b.from === a.goal && b.t >= a.goal && b.t < a.goal + 0.5, 'Der Griff setzt ihn dort fort', `${b.t.toFixed(2)} ab ${a.goal.toFixed(2)}`)
  await until(x => window.__player.state.t > x, a.a[n] + 0.5); ok((await s()).play, 'und er läuft in die nächste Runde')
  // Pause geht an den Taktanfang, Start zählt ein
  await p.click('#pl-play'); a = await s(); ok(!a.play && near(a.goal, a.a[n], 0.01) && a.rate === 1.25 && /^Pause\. Bisher \d+ % getroffen\. Spiel den ersten Ton/.test(await hint()), 'Pause sagt, wie es lief, und bremst nicht', await hint())
  await p.click('#pl-play'); await p.waitForTimeout(100); b = await s(); ok(b.play && b.from === a.goal && b.t < a.goal - 1.5 && b.t > a.goal - 3.5, 'Start zählt ein', `${b.t.toFixed(2)} vor ${b.from.toFixed(2)}`)
  await until(x => window.__player.state.t > x, a.goal + 1); await p.click('[data-rate="-1"]'); a = await s(); ok(a.play && a.rate === 1.2 && await p.textContent('#pl-rate') === '120 bpm', 'Tempo ändert sich im Spiel, ohne Neustart', await p.textContent('#pl-rate'))
  const end = a.bars.length; await until(x => window.__player.flow.song.bars.length > x, end); ok(true, 'Es kommt immer noch eine Runde')
  // Übezeit zählt, der Lernstand bleibt, wie er war. Das Tempo merkt sich die App, solange sie offen ist.
  await p.click('[data-p=exit]'); const now = await items(); ok(Object.values(now.days).reduce((x, y) => x + y, 0) >= 15 && JSON.stringify({ ...now, days: 0, set: 0 }) === JSON.stringify({ ...old, days: 0, set: 0 }), 'Minuten zählen, der Lernstand bleibt unberührt', JSON.stringify(now.days))
  await p.click('[data-a=endlos]'); await p.waitForSelector('.player'); a = await s(); ok(a.rate === 1.2 && a.roles === 'L' && a.t === 0, 'Neu geöffnet: von vorn im gewählten Tempo')
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
// Die Taktleiste mit echten Berührungen bedienen
const made = (n, left) => { const notes = []; for (let i = 0; i < n; i++) { for (let j = 0; j < 4; j++) notes.push({ p: 60 + [0, 2, 4, 5, 7][(i + j) % 5], s: i * 2.4 + j * 0.6, e: i * 2.4 + j * 0.6 + 0.55, q: 1, h: 'R' }); if (i >= left) notes.push({ p: 48, s: i * 2.4, e: i * 2.4 + 2.3, q: 4, h: 'L' }) } return { title: 'Eigenes', by: '', bpm: 100, meter: 4, beat: 0.6, pick: 0, hands: ['R', 'L'], notes: notes.sort((a, b) => a.s - b.s), bars: [...Array(n)].map((_, i) => i * 2.4), end: n * 2.4 } }
async function strip(p) {
  const f = await finger(p), sub = () => p.textContent('#pl-sub'), hint = () => p.textContent('#pl-hint')
  const cells = () => p.locator('.strip i').evaluateAll(a => a.map(e => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2, on: e.classList.contains('on'), grip: /\b[az]\b/.test(e.className) } }))
  const drag = async (x0, y0, x1, y1 = y0, last = 'touchEnd') => { await f.send('touchStart', x0, y0); await f.move(x0, y0, x1 - x0, y1 - y0); await p.waitForTimeout(60); const h = await hint(); await f.send(last); await p.waitForTimeout(60); return h }
  return { f, sub, cells, drag, open: async h => { await p.goto(url + h); await p.waitForSelector('.way') }, whole: async () => { await p.click('text=Ganz durchgehen'); await p.waitForSelector('.strip') } }
}
// Taktleiste in Stücken: Antippen wählt einen Abschnitt, Wischen beliebige Takte, an den roten Griffen lässt sich die Auswahl ziehen
async function bars() {
  const p = await page(), { f, sub, cells, drag, open, whole } = await strip(p); await seed(p, { songs: { elang: made(100, 0) } })
  await open('#stueck-ode'); await whole(); let c = await cells(), y = c[0].y
  ok(c.length === 16 && c.every(q => q.on && !q.grip) && await p.getAttribute('[data-sec=all]', 'aria-pressed') === 'true', 'Am Anfang ist das ganze Stück gewählt, ohne Griffe')
  const h = await drag(c[0].x, y, c[9].x); c = await cells()
  ok(await sub() === 'Takt 1 bis 10' && h === 'Takt 1 bis 10' && c.every((q, i) => q.on === i < 10 && q.grip === (i === 0 || i === 9)), 'Wischen wählt Takt 1 bis 10', `${await sub()}, unterwegs ${h}`); await p.pic('takte')
  ok(await p.evaluate(() => { const { st, groups } = window.__player.state, { bars, notes } = window.__player.song; return st.a === 0 && st.b === bars[10] && groups.at(-1).s < bars[10] && groups.flatMap(g => g.notes).length === notes.filter(n => n.s < bars[10] - 0.02).length }), 'und geübt werden genau diese Takte')
  // Griffe: das andere Ende bleibt. Zieht man darüber hinaus, gilt alles vom Griff bis zum Finger.
  await drag(c[9].r, y, c[6].r); let t = [await sub()]; await drag(c[0].l + 5, y, c[3].l + 5); t.push(await sub()); await drag(c[3].l, y, c[11].x); t.push(await sub()); await drag(c[11].r - 6, y, c[1].x); t.push(await sub())
  ok(t.join() === 'Takt 1 bis 7,Takt 4 bis 7,Takt 4 bis 12,Takt 2 bis 12', 'Beide Griffe ziehen, auch über das andere Ende', t.join(', '))
  await f.tap(c[1].l + 3, y); await p.waitForTimeout(60); t = [await sub()]; await f.tap(c[4].x, y); await p.waitForTimeout(60); t.push(await sub()); await drag(c[6].x, y, c[8].x); t.push(await sub()); await drag(c[2].x, y, c[5].x, y, 'touchCancel'); t.push(await sub())
  ok(t.join() === 'Takt 2 bis 12,Takt 4 bis 6,Takt 7 bis 9,Takt 7 bis 9' && (await cells()).filter(q => q.on).length === 3, 'Tipp auf den Griff ändert nichts, Tipp auf Takte wählt den Abschnitt, Wischen gleich daneben beginnt neu, Abbruch lässt alles', t.join(', '))
  await p.click('#pl-play'); await p.waitForTimeout(300); await drag(c[14].x, y, c[12].x); let q = await p.evaluate(() => { const { t, st } = window.__player.state; return { d: t - st.a, play: st.play } }); ok(!q.play && q.d < 0 && await sub() === 'Takt 13 bis 15', 'Wischen hält das Stück an, auch rückwärts gewischt', await sub())
  // Hundert Takte stehen in zwei Zeilen, jeder Abschnitt ist breit genug zum Antippen, und Wischen geht über die Zeile hinaus
  await open('#stueck-elang'); await whole(); c = await cells(); const w = await p.locator('.strip button').evaluateAll(a => Math.min(...a.map(b => b.getBoundingClientRect().width)))
  await drag(c[0].x, c[0].y, c[79].x, c[79].y); t = [await sub()]; await drag(c[79].r, c[79].y, c[80].r, c[80].y); t.push(await sub()); await f.tap(c[61].x, c[61].y); await p.waitForTimeout(60); t.push(await sub())
  ok(c.length === 100 && new Set(c.map(q => q.y)).size === 2 && w >= 36 && t.join() === 'Takt 1 bis 80,Takt 1 bis 81,Takt 61 bis 63', 'Langes Stück: zwei Zeilen, auf den Takt genau', `${t.join(', ')}, ${Math.round(w)} px`); await p.pic('takte-lang')
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
// Übeweg mit frei gewählten Takten: Jeder ganz enthaltene Abschnitt zählt für sich, und die Auswahl bleibt für die nächsten Schritte
async function way() {
  const p = await page(), { sub, cells, drag, open, whole } = await strip(p); await seed(p, { songs: { epause: made(8, 4) } })
  const row = async (i, k) => (await p.locator(`.way tbody tr >> nth=${i} >> td button >> nth=${k}`).getAttribute('class')) === 'ok'
  await open('#stueck-ode'); await whole(); const c = await cells(), y = c[0].y; let r, t
  await drag(c[0].x, y, c[6].x); await p.click('[data-hand=R]'); await p.click('#pl-play'); await wait(p); r = await p.textContent('.result'); await p.click('.result >> text=Fertig')
  ok(/^100 %/.test(r) && /Im Übeweg: 2 Felder geschafft/.test(r) && await row(0, 0) && await row(1, 0) && !await row(2, 0) && !await row(0, 1), 'Takt 1 bis 7 rechts: Abschnitt 1 bis 3 und 4 bis 6 sind im Übeweg geschafft, 7 bis 9 nicht', r)
  await p.click('.way tbody tr >> nth=2 >> td button >> nth=0'); await p.waitForSelector('.strip'); t = await sub(); await drag(c[8].r, y, c[11].r); t += ', ' + await sub(); await p.click('#pl-play')
  const n = await p.evaluate(async () => { // zwei Fehlgriffe, beide in Takt 7 bis 9
    const end = window.__player.song.bars[9]; let n = 0
    for (;;) { const s = window.__player.state, g = s.groups[s.gi]; if (!g || document.querySelector('.result')) return s.groups.filter(g => g.s < end - 0.02).length; if (n < 2 && g.s < end) { n++; key(g.notes[0].p + 1); key(g.notes[0].p + 1, false) } key(g.notes[0].p); key(g.notes[0].p, false); await new Promise(r => setTimeout(r, 40)) }
  }); await p.waitForSelector('.result'); r = await p.textContent('.result')
  ok(t === 'Takt 7 bis 9, Takt 7 bis 12' && +/^\d+/.exec(r)[0] >= 90 && r.includes(`Takt 7 bis 9: ${Math.round((n - 2) / n * 100)} %. Ab 90 % zählt das Feld.`), 'Größer gezogen: Für das Feld zählen nur seine eigenen Takte', r)
  await p.click('.result >> text=Nochmal'); await wait(p); r = await p.textContent('.result'); ok(/^100 %/.test(r) && /Feld geschafft\. Weiter geht es mit Takt 1 bis 3, Links\./.test(r), 'Takt 10 bis 12 war schon geschafft, jetzt auch 7 bis 9', r)
  await p.click('.result [data-p=next]'); await p.waitForSelector('.strip'); await drag(c[2].r, y, c[8].r); await p.click('#pl-play'); await wait(p); r = await p.textContent('.result'); ok(/3 Felder geschafft\. Weiter geht es mit Takt 1 bis 9, Zusammen\./.test(r), 'Weiter überspringt, was schon mitgespielt ist', r)
  // und behält die eigene Auswahl, bis dort alles sitzt: erst zusammen, dann im Tempo. Danach kommt der nächste Abschnitt.
  await p.click('.result [data-p=next]'); await p.waitForSelector('.strip'); t = await p.evaluate(() => { const { a, b, hand, mode } = window.__player.st; return [a, b === window.__player.song.bars[9], hand, mode].join() }); ok(t === '0,true,B,warten' && await sub() === 'Takt 1 bis 9', 'Weiter behält die eigene Auswahl', `${await sub()}, ${t}`)
  await p.click('#pl-play'); await wait(p); r = await p.textContent('.result'); await p.click('.result [data-p=next]'); await p.waitForSelector('.strip'); t = await sub(); await p.evaluate(() => { window.__player.st.rate = 3 }); await p.click('#pl-play'); await robot(p); r += await p.textContent('.result')
  ok(/Takt 1 bis 9, Tempo 60 %/.test(r) && t === 'Takt 1 bis 9' && /6 Felder geschafft\. Weiter geht es mit Takt 10 bis 12, Links\./.test(r), 'Sitzt die Auswahl in allen Schritten, geht es mit dem nächsten Abschnitt weiter', r)
  // Hat eine Hand in einem Abschnitt Pause, hängt der Übeweg nicht daran fest
  await p.click('.result >> text=Fertig'); await open('#stueck-epause'); await p.click('.way tbody tr >> nth=0 >> td button >> nth=1'); await p.evaluate(() => { window.__player.st.rate = 3 }); await p.click('#pl-play'); await p.waitForSelector('.result', { timeout: 30000 }); r = await p.textContent('.result')
  ok(/hat diese Hand Pause/.test(r) && /Feld geschafft/.test(r), 'Nichts zu spielen heißt nicht durchgefallen', r); await p.click('.result >> text=Fertig')
  // Im Tempo zählt nur, was schnell genug war: 85 % reichen für das Feld mit 60 %, nicht für das mit 90 %
  await p.click('.way tbody tr >> nth=2 >> td button >> nth=3'); await p.waitForSelector('.strip'); await p.evaluate(() => { window.__player.st.rate = 0.85 }); await p.click('#pl-play'); await robot(p); r = await p.textContent('.result'); await p.click('.result >> text=Fertig')
  ok(/^(9\d|100) %/.test(r) && /Feld geschafft\./.test(r) && await row(2, 3) && !await row(2, 4) && !await row(2, 2), 'Mit 85 % Tempo zählt das Feld für 60 %, das für 90 % nicht', r)
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
// Endlosmodus, Zeile oben: Warten oder im Tempo, welche Hand, welche Töne
async function tune() {
  const p = await page(), hint = () => p.textContent('#pl-hint'), set = (k, v) => p.click(`.tune [data-${k}=${v}]`), on = async () => (await p.locator('.tune [aria-pressed=true]').allTextContents()).join(', ')
  const s = () => p.evaluate(() => { const { t, goal, gi, groups, run, st, need, used } = window.__player.state, { rounds, name, at, song } = window.__player.flow, r = at(t); return { t, goal, gi, used, play: st.play, hits: run.hit.size, extra: run.extra.length, need: [...need], next: groups[gi]?.s, own: groups.slice(gi).flatMap(g => g.notes.map(n => n.h)).filter((h, i, a) => a.indexOf(h) === i).join(''), size: groups[gi]?.notes.length, roles: rounds.map(r => r.role).join(''), name: name(r), a: r.a, first: song.notes.slice(0, rounds[1]?.first).map(n => n.p).join() } })
  const start = async () => { await p.click('[data-a=endlos]'); await p.waitForSelector('.tune'); await p.waitForTimeout(100) }
  /** Spielt n Griffe, so schnell es geht. Neue Takte hängt die App erst beim nächsten Bild an, darauf wartet er. slip(h) sagt, ob diese Hand vorher danebengreift. */
  const rush = (n, slip = '', ms = 30) => p.evaluate(async ([n, slip, ms]) => { const st = () => window.__player.state; while (n--) { while (!st().groups[st().gi]) await new Promise(requestAnimationFrame); const { groups, gi } = st(), ns = groups[gi].notes, two = new Set(ns.map(x => x.h)).size > 1; if (two && slip) { const q = ns.filter(x => x.h === slip).map(x => x.p), x = slip === 'L' ? Math.min(...q) - 1 : Math.max(...q) + 1; key(x); key(x, false) } for (const x of ns) key(x.p); await new Promise(r => setTimeout(r, ms)); for (const x of ns) key(x.p, false) } }, [n, slip, ms])
  await p.click('[aria-label=Einstellungen]'); await p.selectOption('#se-out', 'Testklavier'); await p.click('text=Schließen'); await start(); let a, b
  ok(await on() === 'Im Tempo, Auto, Gemischt', 'Ohne Wahl bleibt es wie bisher', await on())
  await set('hand', 'R'); a = await s(); await set('kind', 'chord'); b = await s(); ok(a.roles === 'R' && a.own === 'R' && b.own === 'R' && b.size === 3 && b.need.length === 3 && /Alberti/.test(b.name) && !b.play && b.t === b.goal, 'Rechts und Akkorde gewählt: Rechts spielt Dreiklänge', `${b.name}, ${b.need}`); await p.pic('endlos-rechts')
  await set('kind', 'note'); await set('mode', 'warten'); a = await s(); ok(a.own === 'R' && a.size === 1 && await on() === 'Warten, Rechts, Einzeltöne' && /wartet auf jeden Ton/.test(await hint()), 'Einzeltöne und Warten', await hint())
  // Warten: Der erste Ton zählt sofort, dann steht die Zeit vor dem nächsten, so lange es dauert. Danebengreifen hält nichts an.
  await rush(1); await p.waitForTimeout(1300); a = await s(); await p.waitForTimeout(500); b = await s(); ok(a.play && a.hits === 1 && a.gi === 1 && a.t === a.next && b.t === a.t && await hint() === '', 'Die App wartet auf den nächsten Ton', b.t.toFixed(2))
  await p.evaluate(() => { for (const x of [73, 75, 78]) { key(x); key(x, false) } }); a = await s(); ok(a.extra === 3 && a.play && a.gi === 1, 'Falsche Tasten halten den Strom beim Warten nicht an')
  // Weggehen zählt nicht als Üben: Die Uhr springt eine halbe Minute weiter
  await p.waitForTimeout(300); b = await s(); await p.evaluate(() => { const now = performance.now.bind(performance); performance.now = () => now() + 31000 }); a = await s(); await p.waitForTimeout(400); const idle = (await s()).used - a.used; await rush(1); await p.waitForTimeout(700); const busy = (await s()).used - a.used - idle; ok(idle < 0.05 && busy > 0.4, 'Eine halbe Minute ohne Taste: Die Übezeit steht, bis wieder eine kommt', `${idle.toFixed(2)} s, dann ${busy.toFixed(2)} s`)
  // Vorausspielen mit einem Akkord je Takt, über das Ende der Runde hinweg. Was die App dazwischen gehabt hätte, bleibt weg. Mehr als ein Dreiklang klingt nie auf einmal.
  await set('kind', 'chord'); await p.evaluate(() => { const send = window.__out.send; window.__at = []; window.__out.send = d => { if (d[0] === 0x90) window.__at.push(Math.round(window.__player.state.t * 50)); send.call(window.__out, d) } })
  await p.evaluate(() => { window.__player.flow.top = 0.4 }) // so langsam dauern zwei Runden schon fast eine Minute, dann wechseln die Akkorde und das Muster bleibt
  await rush(10); await p.evaluate(() => { key(73); key(73, false) }); await rush(10); await p.evaluate(() => { window.__player.flow.top = 0.6 }); b = await s(); const many = await p.evaluate(() => Math.max(...Object.values(Object.groupBy(window.__at, x => x)).map(x => x.length)))
  ok(b.gi === 20 && b.hits === 60 && b.extra === 1 && b.play && /^R{5,}$/.test(b.roles) && many <= 3, 'Vorausspielen geht über Runden hinweg, ohne hängen zu bleiben und ohne Tonhaufen', `${b.gi} Griffe, ${b.roles}, höchstens ${many} Töne auf einmal`)
  await p.click('#pl-play'); ok(/^Pause\. Bisher 95 % auf Anhieb gefunden\. Spiel einfach weiter/.test(await hint()), 'Pause sagt auch beim Warten, wie es lief', await hint()); await rush(1); b = await s(); ok(b.play && b.gi === 21, 'und der nächste Griff setzt ihn ohne Umweg fort')
  // Mitten im Lauf umstellen: Er steht am Anfang der laufenden Runde, davor bleibt alles
  await set('hand', 'B'); a = await s(); ok(!a.play && near(a.goal, b.a, 0.01) && a.own.length === 2, 'Beide Hände gewählt: die laufende Runde beginnt neu', `${a.roles}, ${a.own}`)
  ok(a.first === b.first && a.roles.slice(0, -1) === b.roles.slice(0, a.roles.length - 1) && a.roles.at(-1) === 'B' && !/Pause|Angehalten/.test(await hint()), 'Davor bleibt alles, wie es war', await hint())
  await set('mode', 'tempo'); a = await s(); await p.evaluate(() => { for (const x of [...window.__player.state.need]) key(x) }); await p.waitForTimeout(1500); b = await s(); ok(!a.hits && !a.extra && b.play && b.t > a.t + 0.5 && b.next < b.t, 'Im Tempo läuft er nach dem ersten Griff von allein weiter, gewertet wird neu', b.t.toFixed(2))
  // Automatisch: Die Hand, die danebengreift, übt danach allein, auch beim Warten
  for (const h of ['L', 'R']) {
    await p.click('[data-p=exit]'); await start(); await set('hand', 'auto'); await set('kind', 'chord'); await set('mode', 'warten'); await rush(16, '', 90); await rush(8, h, 90); await p.waitForTimeout(100); // unter 60 ms hielte der Echo-Filter gleiche Töne für die der App
    a = await s(); ok(a.roles === 'LRB' + h && a.play && await p.textContent('#pl-rate') === '60 bpm', `${h} greift daneben, dann übt ${h} allein. Angehalten oder gebremst wird beim Warten nie`, a.roles)
  }
  // Hält links einen Akkord, während rechts spielt, bleibt die gezeichnete linke Hand liegen, bis sie wieder dran ist
  await p.click('[data-p=exit]'); await start(); await set('hand', 'R'); await set('kind', 'note'); await set('kind', 'mix'); await set('hand', 'B') // über rechts und Einzeltöne landet man bei der Harfe
  const lie = () => p.evaluate(() => ['L', 'R'].map(window.__player.state.segAt).join()), step = async n => { await rush(n, '', 90); await p.waitForTimeout(60); return lie() }, name = (await s()).name
  const lies = [await lie(), await step(1), await step(6), await step(1)]; ok(/Harfe/.test(name) && lies.join(' ') === '0,0 0,0 0,0 1,1', 'Die haltende Hand bleibt liegen, bis sie wieder dran ist', `${name}: ${lies.join(' ')}`)
  // Nach etwa einer Minute kommen andere Akkorde, und rechts spielt auch Finger 4
  await set('hand', 'R'); await set('kind', 'note'); await p.evaluate(() => { Math.random = () => 0.5 }); await p.click('[data-p=exit]'); await start(); await rush(140, '', 8)
  const w = await p.evaluate(() => { const { flow, song } = window.__player, { run } = window.__player.state; return { progs: flow.rounds.map(r => r.prog), sign: flow.sign(flow.rounds[4]), chords: [0, 1, 2, 3, 16, 17, 18, 19].map(i => flow.label(i, 'de')).join(' '), four: song.notes.filter(n => n.h === 'R' && n.f === 4 && run.hit.has(n.i)).length, extra: run.extra.length } })
  ok(new Set(w.progs.slice(0, 4)).size === 1 && w.progs[4] !== w.progs[0] && w.sign.includes('Andere Akkorde') && w.chords !== 'F G Em Am F G Em Am', 'Nach vier Runden kommen andere Akkorde', w.chords); ok(w.four >= 8 && !w.extra, 'Finger 4 rechts ist dabei und zählt', `${w.four} Töne`); await p.pic('endlos-finger4')
  // Die Wahl überlebt Neuladen, steht aber nicht im Lernstand
  await set('hand', 'L'); await set('kind', 'chord'); await p.click('[data-rate="1"]'); const old = await p.evaluate(() => localStorage['klavier.v1']); await reload(p); await start(); a = await s()
  ok(await on() === 'Warten, Links, Akkorde' && a.roles === 'L' && await p.textContent('#pl-rate') === '65 bpm' && !/warten|chord/.test(old), 'Beim nächsten Mal ist alles noch eingestellt, außerhalb des Lernstands', `${await on()}, ${await p.textContent('#pl-rate')}`)
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
// Von Griff zu Griff: Das Bild zeigt, wer welche Taste übernimmt, und die Übungen lassen sich schaffen
async function grips() {
  const p = await page()
  for (const [id, want, neu] of [['ur', '135125135', '55'], ['ul', '531531521', '11']]) {
    await p.goto(url + '#lektion-' + id); await p.waitForSelector('.ladder'); await p.pic('griffe-' + id)
    const f = async q => (await p.locator(q).allTextContents()).join('')
    ok(await f('.ladder .tip text') === want && await f('.ladder .tip.new text') === neu && await p.locator('.ladder .arc').count() === 4, `${id}: Griffe untereinander mit Pfeilen`, await f('.ladder .tip text'))
    ok(await p.locator('.dr').count() === 4, `${id}: vier Übungen`)
  }
  await p.goto(url + '#lektion-ur'); await p.click('.dr >> nth=0 >> text=Langsam'); await p.click('#pl-play'); await wait(p); await p.waitForSelector('.result'); ok(await p.textContent('.result .big') === '100 %', 'Wechsel im Warten gespielt')
  await p.click('.result .go >> text=Jetzt im Tempo'); await robot(p); await p.waitForSelector('.result'); ok(await p.locator('text=Übung geschafft').count() === 1, 'Wechsel im Tempo geschafft', await p.textContent('.result .big'))
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
// Gerollte Akkorde: MIDI so, wie MuseScore sie schreibt (jeder Ton 66 ms nach dem vorigen, alle enden zusammen), und MusicXML mit Schlange
async function arpeggio() {
  const p = await page(), put = async (name, buffer, bpm) => { await p.goto(url + '#stuecke'); await p.setInputFiles('#file', { name, mimeType: 'application/octet-stream', buffer }); await p.waitForSelector('#impf'); if (bpm) await p.fill('#imp-bpm', bpm); await p.click('text=Fingersatz berechnen'); await p.waitForSelector('.way') }
  const open = async mode => { await p.click('text=Ganz durchgehen'); await p.waitForSelector('.player'); await p.click(`[data-mode=${mode}]`) }
  const seen = () => p.evaluate(() => { const s = window.__player.song, r = [...new Set(s.notes.map(n => n.roll).filter(Boolean))]; return { r: r.map(r => (r.up ? '' : '-') + s.notes.filter(n => n.roll === r).map(n => n.p).join('.')).join(' '), g: window.__player.state.groups.map(g => g.notes.length).join(), gap: Math.round(r.reduce((m, r) => Math.max(m, (r.z - r.s) / (s.notes.filter(n => n.roll === r).length - 1)), 0) * 1000) } })
  // 480 Ticks je Viertel bei 120: 64 Ticks sind 67 ms. Akkord aufwärts, Akkord abwärts, gegriffener Akkord, dann ein Lauf genauso schnell.
  const evs = l => { let t = 0; return l.sort((a, b) => a[0] - b[0] || a[2] - b[2]).map(([at, p, v]) => { const d = at - t; t = at; return [...vlq(d), 0x90, p, v] }) }
  const notes = (ps, at, step, end) => ps.flatMap((k, i) => [[at + i * step, k, 80], [end ?? at + (i + 1) * step - 2, k, 0]])
  const right = evs([...notes([60, 64, 67, 72], 0, 64, 950), ...notes([72, 67, 64], 960, 64, 1900), ...notes([60, 64, 67], 1920, 0, 2870), ...notes([60, 62, 64, 65, 67, 69, 71, 72], 2880, 64)]), left = evs(notes([36, 43, 48], 0, 64, 1900))
  await put('schlange.mid', mid([...head, ...right, ...eot], [...left, ...eot])); await open('warten')
  let s = await seen(); ok(s.r === '36.43.48 60.64.67.72 -72.67.64' && s.g === '7,3,3,1,1,1,1,1,1,1,1', 'Gerollte Akkorde erkannt, der schnelle Lauf bleibt ein Lauf', JSON.stringify(s))
  ok(await p.evaluate(() => { const n = window.__player.song.notes.filter(n => n.roll && n.h === 'R').slice(0, 4); return n.map(n => n.f).join('') === '1235' && new Set(n.map(n => n.pos)).size === 1 && new Set(n.map(n => n.q)).size === 1 }), 'Ein gerollter Akkord hat den Fingersatz eines Griffs')
  await p.click('#pl-staff'); await p.waitForTimeout(300); await p.pic('arpeggio')
  await p.click('#pl-play'); await wait(p); await p.waitForSelector('.result'); ok(await p.textContent('.result .big') === '100 %', 'Gerollt im Warten gespielt')
  await p.click('.result >> text=Fertig'); await open('tempo'); await p.click('#pl-play'); await robot(p); await p.waitForSelector('.result'); ok(/^(9\d|100) %/.test(await p.textContent('.result .big')), 'Gerollt im Tempo gespielt', await p.textContent('.result .big'))
  // Halb so schnell importiert: Der Akkord dauert länger, gerollt wird er so schnell wie vorher
  await p.click('.result >> text=Fertig'); await put('langsam.mid', mid([...head, ...right, ...eot], [...left, ...eot]), '60'); await open('warten')
  s = await seen(); ok(s.r === '36.43.48 60.64.67.72 -72.67.64' && s.gap === 67, 'Langsamer importiert rollt es gleich schnell', JSON.stringify(s)); await p.click('[data-p=exit]')
  // Aus „Shelter“: weiter als die Hand, trotzdem eine Lage und Finger der Reihe nach. Ein Ton darf kürzer sein als der Rest.
  const wide = evs([...notes([38, 45, 53], 0, 64, 950), ...notes([38, 45, 53], 960, 64, 1900), ...notes([53, 60], 1920, 64, 3830), [2048, 69, 80], [2880, 69, 0]])
  await put('weit.mid', mid([...head, ...mel([72, 74, 76, 77, 79, 81, 79, 77], 0), ...eot], [...wide, ...eot])); await open('warten')
  s = await p.evaluate(() => { const s = window.__player.song, r = [...new Set(s.notes.map(n => n.roll).filter(Boolean))]; return r.map(r => { const c = s.notes.filter(n => n.roll === r); return c.map(n => n.p).join('.') + '/' + c.map(n => n.f).join('') + '/' + new Set(c.map(n => n.pos)).size }).join(' ') })
  ok(/^38\.45\.53\/5[23]1\/1 38\.45\.53\/5[23]1\/1 53\.60\.69\/5[23]1\/1$/.test(s), 'Gerollte Dezimen: eine Lage, Finger der Reihe nach', s); await p.click('[data-p=exit]')
  const C = (ps, staff, a) => ps.map((k, i) => `<note>${i ? '<chord/>' : ''}<pitch><step>${k[0]}</step><octave>${k[1]}</octave></pitch><duration>2</duration><staff>${staff}</staff>${a ? `<notations><arpeggiate${a}/></notations>` : ''}</note>`).join('')
  const bars = [[' ', ' '], [' direction="down"', ''], [' number="1"', ' number="1"']].map(([r, l], i) => `<measure number="${i + 1}">${i ? '' : '<attributes><divisions>1</divisions><time><beats>2</beats><beat-type>4</beat-type></time></attributes><sound tempo="100"/>'}${C(['E4', 'G4', 'C5'], 1, r)}<backup><duration>2</duration></backup>${C(['C3', 'G3'], 2, l)}</measure>`).join('')
  await put('schlange.musicxml', Buffer.from(`<?xml version="1.0"?><score-partwise><part-list><score-part id="P1"><part-name>Klavier</part-name></score-part></part-list><part id="P1">${bars}</part></score-partwise>`)); await open('warten')
  s = await seen(); ok(s.r === '48.55 64.67.72 -72.67.64 48.55.64.67.72' && s.g === '5,5,5' && s.gap === 66, 'Schlange aus MusicXML: je Hand, abwärts und durch beide Systeme', JSON.stringify(s))
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
// Rollen üben: die Lektion und die gerollten Muster im Endlosmodus. Wer den Akkord auf einen Schlag greift, macht keinen Fehler.
async function rolling() {
  const p = await page(), sizes = () => p.evaluate(() => window.__player.state.groups.map(g => g.notes.length).join())
  await p.goto(url + '#lektion-w4'); await p.waitForSelector('.les'); ok(await p.locator('.dr').count() === 4 && (await p.locator('.fig .tip text').allTextContents()).join('') === '125', 'Lektion „Gerollter Akkord“ mit Bild und vier Übungen'); await p.pic('rollen-lektion')
  await p.click('.dr >> nth=2 >> text=Im Tempo'); await p.waitForSelector('.player'); ok(await sizes() === '3,3,3,3,3', 'Jede gerollte Dezime ist ein Griff', await sizes()); await p.pic('rollen-dezime')
  await p.click('#pl-play'); await robot(p); await p.waitForSelector('.result'); ok(await p.textContent('.result .big') === '100 %' && await p.locator('text=Übung geschafft').count() === 1, 'Dezimen gerollt: geschafft', await p.textContent('.result .big')); await p.click('.result >> text=Fertig')
  await p.click('.dr >> nth=3 >> text=Im Tempo'); await p.waitForSelector('.player'); await p.click('#pl-play')
  await p.evaluate(() => new Promise(res => { const done = new Set(), f = () => { const s = window.__player?.state; if (!s || document.querySelector('.result')) return res(); for (const g of s.groups) if (!done.has(g) && s.t >= g.s) { done.add(g); for (const n of g.notes) { key(n.p); setTimeout(() => key(n.p, false), 60) } } setTimeout(f, 8) }; f() }))
  await p.waitForSelector('.result'); ok(await p.textContent('.result .big') === '100 %', 'Auf einen Schlag gegriffen zählt genauso', await p.textContent('.result .big')); await p.click('.result >> text=Fertig')
  // Endlos mit beiden Händen und Akkorden: Nach dem Choral wählt der Zufall das gerollte Muster
  await p.goto(url + '#heute'); await p.evaluate(() => { let n = 0; Math.random = () => (n++ === 2 ? 0 : 0.9) })
  await p.click('[data-a=endlos]'); await p.waitForSelector('.tune'); for (const [k, v] of [['mode', 'warten'], ['hand', 'B'], ['kind', 'chord']]) await p.click(`.tune [data-${k}=${v}]`)
  const grip = () => p.evaluate(async () => { const st = () => window.__player.state; while (!st().groups[st().gi]) await new Promise(requestAnimationFrame); const ns = st().groups[st().gi].notes; for (const n of ns) key(n.p); await new Promise(r => setTimeout(r, 70)); for (const n of ns) key(n.p, false); return ns.filter(n => n.roll).length })
  let n = 0, got = 0; while (n++ < 40 && !got) got = await grip()
  ok(got === 6, 'Endlos: ein gerollter Griff mit beiden Händen kommt dran', `nach ${n - 1} Griffen`)
  const sign = await p.evaluate(() => { const f = window.__player.flow, q = f.at(window.__player.state.t + 0.1); return f.sign(q).join() + ' / ' + f.name(q) }); ok(/^Gerollt \/ C-Dur, Gerollt$/.test(sign), 'Das Schild sagt, dass gerollt wird', sign)
  await p.click('#pl-staff'); await p.waitForTimeout(700); await p.pic('endlos-gerollt')
  await p.click('.tune [data-mode=tempo]'); await p.evaluate(() => { for (const x of [...window.__player.state.need]) key(x) })
  const res = await p.evaluate(() => new Promise(res => { const done = new Set(), end = performance.now() + 7000, f = () => { const s = window.__player.state; if (performance.now() > end) return res([s.run.hit.size, s.run.miss.size, s.run.extra.length, s.groups.filter(g => g.s < s.t - 0.5 && g.s > s.run.from - 0.02).every(g => g.notes.every(n => n.roll))]); for (const g of s.groups) for (const n of g.notes) if (!done.has(n.i) && !s.run.hit.has(n.i) && n.s > s.run.from - 0.02 && s.t >= n.s) { done.add(n.i); key(n.p); setTimeout(() => key(n.p, false), 200) } setTimeout(f, 8) }; f() }))
  ok(res[0] >= 18 && !res[1] && !res[2] && res[3], 'Gerollt im Tempo: alles getroffen', res.join())
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
// Ein langer Ton behält seine Zahl, solange er klingt, und im Warten bleibt die Hand so lange auf ihm liegen
async function holding() {
  const p = await page(); await p.evaluate(() => { const go = CanvasRenderingContext2D.prototype.fillText; window.__txt = []; CanvasRenderingContext2D.prototype.fillText = function (t, x, y) { window.__txt.push([t, x, y]); return go.apply(this, arguments) } })
  // Menuett, Takt 5: Links liegt ein punktiertes A, rechts kommen fünf Töne. Danach wandert die linke Hand.
  const open = async m => { await p.evaluate(() => { location.hash = '#stueck-menuett' }); await p.click('text=Ganz durchgehen'); await p.waitForSelector('.player'); await p.click('[data-sec="1"]'); await p.click(`[data-mode=${m}]`); await p.click('#pl-play') }
  const look = () => p.evaluate(async () => { window.__txt.length = 0; await new Promise(r => setTimeout(r, 80)); const { song, bar, st, state } = window.__player, n = song.notes.find(n => n.h === 'L' && n.s > st.a - 0.02), q = bar(n); return { f: n.f, on: !!q && window.__txt.some(([t, x, y]) => t === n.f && Math.abs(x - q.x - q.w / 2) < 1 && y > q.y && y < q.y + q.h), hand: state.segAt('L') - n.pos, gi: state.gi, past: state.t - n.s } })
  const grip = async () => { await p.evaluate(() => { const s = window.__player.state; for (const n of s.groups[s.gi].notes) { key(n.p); key(n.p, false) } }); await p.waitForTimeout(900) }
  await open('warten'); await p.waitForTimeout(1300); let a = await look(); ok(a.on && a.hand === 0 && a.gi === 0, 'Vor dem Anschlag steht die Zahl im Balken', JSON.stringify(a))
  for (let i = 1; i < 5; i++) { await grip(); a = await look(); ok(a.gi === i && a.past > 0.3 && a.on && a.hand === 0, `Ton ${i + 1} rechts: Der liegende Basston behält Zahl und Hand`, JSON.stringify(a)) }
  await grip(); a = await look(); ok(a.gi === 5 && a.hand === 1, 'Ist die Hand wieder dran, liegt sie auf dem nächsten Griff', JSON.stringify(a))
  for (const m of ['tempo', 'hoeren']) { await p.click('[data-p=exit]'); await open(m); await p.waitForFunction(() => window.__player.state.t > window.__player.st.a + 0.9); a = await look(); ok(a.past > 0.8 && a.on, `Die Zahl bleibt auch im Modus ${m}`, JSON.stringify(a)) }
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
// Wiederholtes behält seinen Fingersatz: eine Figur bis zum letzten Ton, auch wenn danach ein Sprung kommt, und ein kurzes Motiv überall im Stück
async function repeats() {
  const p = await page(), b = 480, evs = []
  const put = (ps, at, d) => { for (const k of ps) evs.push([at * b, k, 80], [(at + d) * b - 4, k, 0]) }
  // Rechte Hand aus „Shelter“, Takt 1 bis 9: [Takt, Schlag, Dauer, Tasten]
  for (let m = 0; m < 8; m++) if (m % 4 < 3) { if (m !== 6) put([72], m * 4, 1); else put([79], 24, 1); put([81], m * 4 + 1, 0.25); put([79], m * 4 + 1.25, 0.5) } else for (let i = 0; i < 12; i++) put([[76, 72, 74][i % 3]], m * 4 + i / 3, 1 / 3)
  for (const [m, at, d, ps] of [[0, 1.75, 2.25, [72]], [1, 1.75, 1.25, [71, 74]], [1, 3, 0.5, [74]], [1, 3.5, 0.5, [72]], [2, 1.75, 1.75, [72]], [2, 3.5, 0.5, [76]], [4, 1.75, 2.25, [72]], [5, 1.75, 1.25, [74]], [5, 3, 0.5, [76]], [5, 3.5, 0.5, [79]], [6, 1.75, 1.75, [72]], [6, 3.5, 0.5, [76]], [8, 0, 1, [65, 69, 72]], [8, 1, 0.25, [69, 81]], [8, 1.25, 0.5, [67, 79]], [8, 1.75, 1.75, [65, 69, 72]]]) put(ps, m * 4 + at, d)
  let t = 0; const right = evs.sort((x, y) => x[0] - y[0] || x[2] - y[2]).flatMap(([at, k, v]) => { const d = Math.round(at) - t; t = Math.round(at); return [...vlq(d), 0x90, k, v] })
  await p.goto(url + '#stuecke'); await p.setInputFiles('#file', { name: 'figur.mid', mimeType: 'application/octet-stream', buffer: mid([...head, ...right, ...eot], [...mel(Array(9).fill(41), 0), ...eot]) }); await p.waitForSelector('#impf'); await p.fill('#imp-bpm', '90'); await p.click('text=Fingersatz berechnen'); await p.waitForSelector('.way')
  await p.click('text=Ganz durchgehen'); await p.waitForSelector('.player')
  const f = await p.evaluate(() => { const spb = 60 / 90, r = window.__player.song.notes.filter(n => n.h === 'R'), at = m => r.filter(n => n.s > m * 4 * spb - 0.02 && n.s < (m + 1) * 4 * spb - 0.02).map(n => n.f).join(''); return [0, 2, 3, 4, 7].map(at) })
  ok(f[2] === '312312312312' && f[4] === f[2], 'Triolen behalten 3 1 2 bis zum Schluss, auch vor dem Sprung zum Akkord', `${f[2]} ${f[4]}`)
  ok(f[0] === '1541' && f[1].startsWith('1541') && f[3] === '1541', 'Dasselbe Motiv bekommt in jedem Takt dieselben Finger', `${f[0]} ${f[1]} ${f[3]}`)
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
// Aus „Sweden“: Bassschleife, Akkorde mit Melodie darüber und Oktaven
async function loops() {
  const p = await page(), b = 480
  const track = ns => { let t = 0; return ns.flatMap(([ps, at, d]) => ps.flatMap(k => [[at * b, k, 80], [(at + d) * b - 4, k, 0]])).sort((x, y) => x[0] - y[0] || x[2] - y[2]).flatMap(([at, k, v]) => { const d = at - t; t = at; return [...vlq(d), 0x90, k, v] }) }
  const R = [], L = []
  for (let i = 0; i < 4; i++) { // je zwei Takte
    const o = i * 8; [40, 42, 43, 47, 45, 43].forEach((k, j) => L.push([[k], o + j, 1])); L.push([[38], o + 6, 2])
    R.push([[52, 55, 59], o, 1], [[69], o + 1, 0.5], [[71], o + 1.5, 0.5], [[57, 62, 66], o + 2, 1.5], [[62], o + 3.5, 0.25], [[64], o + 3.75, 0.25], [[54, 57, 61], o + 4, 1.5], [[66], o + 5.5, 0.25], [[69], o + 5.75, 0.25], i % 2 ? [[57, 69], o + 6, 2] : [[57, 61, 64], o + 6, 2])
  }
  await p.goto(url + '#stuecke'); await p.setInputFiles('#file', { name: 'schleife.mid', mimeType: 'application/octet-stream', buffer: mid([...head, ...track(R), ...eot], [...track(L), ...eot]) }); await p.waitForSelector('#impf'); await p.fill('#imp-bpm', '44'); await p.click('text=Fingersatz berechnen'); await p.waitForSelector('.way')
  await p.click('text=Ganz durchgehen'); await p.waitForSelector('.player')
  const r = await p.evaluate(() => { const s = window.__player.song, grip = ps => [...new Set(s.notes.filter(n => n.h === 'R' && n.p === ps[0]).map(n => s.notes.filter(m => m.h === 'R' && m.s === n.s)).filter(c => c.map(n => n.p).join() === ps.join()).map(c => c.map(n => n.f).join('')))].join(); return { bass: s.notes.filter(n => n.h === 'L').map(n => n.f).join(''), egh: grip([52, 55, 59]), adf: grip([57, 62, 66]), okt: grip([57, 69]), stay: s.hands.flatMap(h => s.pos[h]).filter(q => q.move?.hold && !q.keys[q.move.hold] && q.notes.filter(i => Math.abs(s.notes[i].s - q.s) < 0.03).length > 1).length } })
  ok(/^(4321\d\d5){4}$/.test(r.bass), 'Bassschleife: 4 auf E, dann liegt die 5 schon auf dem tiefen D', r.bass)
  ok(r.egh === '135' && /^\d{3}$/.test(r.adf), 'Derselbe Akkord bekommt immer denselben Griff', `${r.egh} ${r.adf}`)
  ok(r.okt === '15', 'Oktaven greifen 1 und 5', r.okt); ok(r.stay === 0, 'Vor einem ganzen Akkord heißt es nicht, ein Finger bleibe liegen')
  ok(!p.errs.length, 'keine Skriptfehler', p.errs.join(' | '))
}
const all = { loops, repeats, holding, rolling, arpeggio, grips, spot, today, why, redo, flows, workshop, files, small, header, fingers, onward, leaves, scrub, beat, labels, endless, bars, way, tune }
const want = process.argv.slice(2)
if (want.length) for (const k of Object.keys(all)) if (!want.includes(k)) delete all[k]
const limit = (f, ms) => Promise.race([f(), new Promise((_, no) => setTimeout(() => no(new Error('Zeit überschritten')), ms))])
// Höchstens zehn Abläufe zugleich: Laufen alle auf einmal, ruckelt der Browser, und Tests mit genauen Zeiten schlagen grundlos fehl
const todo = [...Object.values(all).entries()], res = []
await Promise.all(Array.from({ length: 10 }, async () => { while (todo.length) { const [i, f] = todo.shift(); [res[i]] = await Promise.allSettled([limit(f, 80000)]) } }))
res.forEach((r, i) => { if (r.status === 'rejected') ok(false, Object.keys(all)[i], r.reason.message.split('\n').slice(0, 4).join(' ')) })
await b.close()
console.log(bad ? `${bad} Fehler` : 'Alles in Ordnung'); process.exit(bad ? 1 : 0)
