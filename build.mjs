// Baut alles in eine einzige Datei: docs/index.html. Läuft ohne Server und ohne Netz.
import { build } from 'esbuild'
import fs from 'node:fs'
import { createHash } from 'node:crypto'
const font = (n, f, w) => `@font-face{font-family:${n};src:url(data:font/woff2;base64,${fs.readFileSync('assets/' + f).toString('base64')}) format('woff2');font-weight:${w};font-display:swap}`
const r = await build({ entryPoints: ['src/main.js'], bundle: true, write: false, format: 'iife', target: ['safari17', 'chrome120'], charset: 'utf8' })
const css = font('Figtree', 'figtree-latin-wght-normal.woff2', '300 900') + font('Noten', 'noten.woff2', '400') + fs.readFileSync('src/style.css', 'utf8')
const js = r.outputFiles[0].text.replace(/<\/script/g, '<\\/script')
fs.mkdirSync('docs', { recursive: true })
const html = fs.readFileSync('src/index.html', 'utf8').replace('/*CSS*/', () => css).replace('/*JS*/', () => js)
// Version = Bauzeit und Prüfsumme des Inhalts. Ohne Änderung bleibt die alte Bauzeit stehen.
const sum = createHash('sha256').update(html).digest('hex').slice(0, 7)
const old = fs.existsSync('docs/index.html') && fs.readFileSync('docs/index.html', 'utf8').match(/\d\d\.\d\d\.\d{4}, \d\d:\d\d \([0-9a-f]{7}\)/)?.[0]
const version = old && old.includes(sum) ? old : `${new Date().toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })} (${sum})`
fs.writeFileSync('docs/index.html', html.replaceAll('__VERSION__', version))
console.log('Version', version, 'docs/index.html', Math.round(fs.statSync('docs/index.html').size / 1024), 'KB')
