# Services and data format

[English](#english) · [Deutsch](#deutsch)

## English

The identifiers of the data format are German: they are part of the stored files
and stay the same for compatibility. All texts are free; lengths are limited.

### Services (administrators and automations)

`survey_builder.manage` – one action, returns its result (`return_response: true`).

| Field | Meaning |
|---|---|
| `action` | `liste`, `neu` (`data`), `lesen`, `speichern` (`data`, optional `base_rev`), `veroeffentlichen`, `status` (`status`: `aktiv` / `geschlossen`), `duplizieren`, `ergebnisse`, `antwort_loeschen` / `ergebnisse_loeschen` (→ trash), `antwort_wiederherstellen` / `antwort_endgueltig` (without `answer_id`: the whole answer trash), `archivieren`, `papierkorb`, `wiederherstellen`, `endgueltig_loeschen`, `papierkorb_leeren`, `verwerfen` / `verwerfen_rueckgaengig`, `seiten_erneuern`, `vorlage`, `links_liste`, `link_neu` (`data`: `ziel`, `titel`, `code`, `passwort`), `link_aendern` (`data`: `code` + `ziel` / `titel` / `aktiv` / `passwort`), `link_papierkorb`, `link_wiederherstellen`, `link_endgueltig` (`data`: `code`) |
| `survey_id` | 12 hex characters |
| `data`, `status`, `answer_id`, `base_rev` | see above |

`survey_builder.build` – changes the draft card by card; nothing is published.
`changes` is a list of operations:

- `{op: umfrage, felder: {titel, beschreibung, farbe, frist "YYYY-MM-DDTHH:MM", danke, datenschutz, passwort, benachrichtigung [notify services], max_antworten, plaetze_anzeigen, einmal, symbol_art (standard | emoji | bild), symbol_emoji, symbol_flaeche}}`
- `{op: hinzufuegen, karte: {...}, position | nach | vor}`, `{op: aendern, id, felder}`, `{op: verschieben, id, position | nach | vor}`, `{op: entfernen, id}`

Every result has `erfolg` (true/false) and, on failure, `fehler` (German text).

### Cards

All: `id` (a–z, 0–9, up to 24), `typ`, `titel`, `text`, optional
`bedingung: {frage: <id of an earlier choice question>, optionen: [...]}`.
Questions also have `pflicht` (grid: all rows).

| `typ` | Fields |
|---|---|
| `text`, `seite` (page break) | – |
| `bild` | `url` (uploaded image) |
| `video` | `quelle` (`youtube` + link in `url`, or `upload`) |
| `kurztext`, `langtext`, `sterne` | – |
| `skala` | `von` (0/1), `bis` (2–10), `links`, `rechts` |
| `auswahl` | `optionen` (text list or `{id, text, max}`), `mehrfach`, `sonstiges`, `kontingent` |
| `datum` | `art`: `datum` / `zeit` / `datumzeit` |
| `zahl` | `min`, `max`, `ganz`, `einheit` |
| `raster` | `zeilen`, `spalten` |

### Files

`<config>/umfragen/<id>/umfrage.json` (draft `entwurf`, published `veroeffentlicht`,
`token`, `kurz`, `medien`, `status`, `ablage`, `rev` …), `antworten.jsonl` and
`antworten_papierkorb.jsonl` (one answer per line: `id`, `zeit`, `a` = answers by
card id; choice: `{o: [option ids], s: other text}`), `<config>/umfragen/links.json`
(own short links), `kurzlinks.json` (table for the redirects).

## Deutsch

Die Bezeichner des Datenformats sind deutsch: Sie stehen in den gespeicherten
Dateien und bleiben aus Kompatibilitätsgründen gleich. Alle Texte sind frei;
die Längen sind begrenzt.

### Dienste (Administratoren und Automationen)

`survey_builder.manage` – eine Aktion, gibt das Ergebnis zurück (`return_response: true`).
Felder und Aktionen wie in der Tabelle oben (`action`, `survey_id`, `data`,
`status`, `answer_id`, `base_rev`).

`survey_builder.build` – ändert den Entwurf Karte für Karte; veröffentlicht wird
nicht. `changes` ist eine Liste von Operationen wie oben (`umfrage`,
`hinzufuegen`, `aendern`, `verschieben`, `entfernen`).

Jedes Ergebnis hat `erfolg` (true/false) und bei Fehlern `fehler` (deutscher Text).

### Karten

Kartentypen und Felder wie in der Tabelle oben: `text`, `seite`, `bild`, `video`,
`kurztext`, `langtext`, `sterne`, `skala`, `auswahl`, `datum`, `zahl`, `raster`;
alle mit `id`, `typ`, `titel`, `text`, optional `bedingung`; Fragen mit `pflicht`.

### Dateien

`<config>/umfragen/<id>/umfrage.json` (Entwurf `entwurf`, veröffentlicht
`veroeffentlicht`, `token`, `kurz`, `medien`, `status`, `ablage`, `rev` …),
`antworten.jsonl` und `antworten_papierkorb.jsonl` (eine Antwort pro Zeile: `id`,
`zeit`, `a` = Antworten nach Karten-ID; Auswahl: `{o: [Options-IDs], s: Sonstiges-Text}`),
`<config>/umfragen/links.json` (eigene Kurzlinks), `kurzlinks.json` (Tabelle für die
Weiterleitungen).
