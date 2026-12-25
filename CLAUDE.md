# Arbeitsweise

Tim arbeitet allein an diesem Projekt und testet am iPad auf der veröffentlichten Seite. GitHub Pages liefert `docs/` aus `main` aus.

- Direkt auf `main` committen und pushen. Kein Branch, kein Pull Request, keine Rückfrage zum Mergen.
- Vor jedem Push, der `src/`, `assets/`, `tests/` oder `build.mjs` ändert: `npm install`, dann `npm test`. Das baut auch `docs/index.html`. Nur pushen, wenn alles durchläuft, und `docs/` mit einchecken.
- Neues Verhalten bekommt einen Test in `tests/browser.mjs`.
- Nach dem Push prüfen, ob die Veröffentlichung geklappt hat, und Tim die neue Version nennen (steht unten auf der Startseite).
- Geht am iPad etwas schief: Commit mit `git revert` zurücknehmen, nie die Geschichte von `main` umschreiben.
- Bei größeren Umbauten Tim die Commit-Nummer des letzten Stands nennen, der am Klavier funktioniert hat. Ein Tag ist nicht nötig, Cloud-Sitzungen können ohnehin keine pushen (403).
- Ausnahme: Riskantes erst auf einen Branch und nachfragen. Vor allem alles, was das Format der gespeicherten Fortschritte ändert (`klavier.v1` in `src/io.js`). Die liegen nur auf Tims iPad und lassen sich nicht zurückholen.
- Keine Feature-Flags. Für ein Experiment reicht ein Schalter in den Einstellungen.
