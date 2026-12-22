// Baut alles in eine einzige Datei: docs/index.html. Läuft ohne Server und ohne Netz.
import { build } from 'esbuild'
import fs from 'node:fs'
const font = (n, f, w) => `@font-face{font-family:${n};src:url(data:font/woff2;base64,${fs.readFileSync('assets/' + f).toString('base64')}) format('woff2');font-weight:${w};font-display:swap}`
const r = await build({ entryPoints: ['src/main.js'], bundle: true, write: false, format: 'iife', target: ['safari17', 'chrome120'], charset: 'utf8' })
const css = font('Figtree', 'figtree-latin-wght-normal.woff2', '300 900') + font('Noten', 'noten.woff2', '400') + fs.readFileSync('src/style.css', 'utf8')
const js = r.outputFiles[0].text.replace(/<\/script/g, '<\\/script')
fs.mkdirSync('docs', { recursive: true })
fs.writeFileSync('docs/index.html', fs.readFileSync('src/index.html', 'utf8').replace('/*CSS*/', () => css).replace('/*JS*/', () => js))
console.log('docs/index.html', Math.round(fs.statSync('docs/index.html').size / 1024), 'KB')
