# Klavier lernen

Klavierlehrer im Browser: Fallnoten mit sichtbarer Hand, Lernpfad für Lagenwechsel, Stücke aus MuseScore und ein Fingersatz-Rechner. Alles steckt in einer Datei, `docs/index.html`. Kein Server, kein Konto, keine Daten nach außen.

## Benutzen

- **iPad:** <https://timbittner.github.io/piano-fingers/> im Browser [MIDIWeb](https://midiweb.app/) öffnen. Safari kann kein Web-MIDI.
- **Laptop:** dieselbe Adresse oder `docs/index.html` in Chrome oder Edge öffnen und MIDI erlauben.
- **Ohne Klavier:** Tasten antippen oder die Buchstabenreihe A bis Ö spielen. Leertaste startet und pausiert, R beginnt von vorn.
- **Spulen:** den Hintergrund zwischen den fallenden Balken anfassen und hoch- oder runterschieben. Oder oben „Noten“ einblenden: Wischen blättert eine Seite, Antippen setzt den roten Strich auf eine Note, ziehen lässt er sich auch. Für den Lernstand zählt nur ein Durchlauf am Stück.
- **Takte wählen:** in der Leiste über den fallenden Balken, ein Kästchen je Takt. Antippen wählt einen Abschnitt, Wischen beliebige Takte, etwa 1 bis 10. An den roten Griffen lässt sich die Auswahl verlängern und kürzen. Im Übeweg zählt jeder Abschnitt, der ganz darin liegt.
- **Endlos:** auf „Heute“ unter „Zum Weiterspielen“. Akkordfolgen ohne Schluss, nach jeder Schleife wechselt die Tonart, die Akkordfolge oder das Muster, immer nur eins davon. Oben stellst du ein:
  - *Warten* oder *Im Tempo*. Beim Warten steht die Musik vor jedem Griff, bis er stimmt. Im Tempo hält sie nur an, wenn du einen Takt lang fast nichts triffst, und der erste Griff setzt sie etwas langsamer fort.
  - *Links*, *Beide*, *Rechts* oder *Auto*. Die andere Hand spielt die App. Auto beginnt mit jeder Hand allein, dann kommen beide, und wackelt es, nimmt die App für eine Runde eine ab.
  - *Einzeltöne*, *Akkorde* oder *Gemischt*.

  In den Lernstand geht davon nur die Übezeit ein.

## Entwickeln

    npm install
    npm run build        # src/ nach docs/index.html
    node tests/content.mjs   # Lektionen, Stücke und Endlosmodus auf Fehler prüfen
    node tests/bench.mjs -v  # Fingersatz gegen Lehrbuch messen
    node tests/browser.mjs   # Abläufe mit simuliertem MIDI-Klavier (braucht Playwright)

| Datei | Inhalt |
| --- | --- |
| `src/fingering.js` | Fingersatz, Handlagen, Handtrennung |
| `src/music.js` | MIDI- und MusicXML-Import, Kurzschrift, Tonnamen, Begründungen |
| `src/player.js` | Fallnoten, Notenseiten, Klaviatur, Spulen, Übemodi, Auswertung |
| `src/path.js`, `src/songs.js` | Lernpfad und Stücke |
| `src/stream.js` | Endlosmodus: Akkordfolgen, Handmuster und was als Nächstes kommt |
| `src/io.js` | Speicher, Klang, MIDI |
| `src/main.js`, `src/ui.js` | Ansichten |

Fingersätze ändern: im Spieler einen fallenden Balken nach links oder rechts ziehen, oder ihn antippen und die Zahl wählen. Der Rest der Hand wird neu gerechnet. In den Lektionen ist der Fingersatz fest.

GitHub Pages liefert den Ordner `docs` aus dem Zweig `main` aus. Nach Änderungen in `src/` also bauen und `docs/` mit einchecken.

## Herkunft

- Regeln: Parncutt u. a. 1997, Balliauw u. a. 2017. Spannweiten-Tabellen aus [@ac-kit/media-piano-fingering](https://www.npmjs.com/package/@ac-kit/media-piano-fingering), BSD-3-Clause.
- Zweites Modell: nach [PianoPlayer](https://github.com/marcomusy/pianoplayer) von Marco Musy, MIT.
- Tonnamen (Dis oder Es): Verfahren ps13 nach David Meredith 2006. An 313.000 gedruckten Noten gemessen trifft es 98 %, bei schwarzen Tasten 96 %.
- Schriften: Figtree und Bravura (Auszug), beide SIL Open Font License 1.1.

Lizenztexte stehen in `LICENSES.txt`.
