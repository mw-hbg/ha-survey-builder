# Survey Builder

[English](#english) · [Deutsch](#deutsch)

[![Open in the Marketplace](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=mw-hbg&repository=ha-survey-builder&category=integration)
[![Add integration](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=survey_builder)
[![Test](https://github.com/mw-hbg/ha-survey-builder/actions/workflows/test.yaml/badge.svg)](https://github.com/mw-hbg/ha-survey-builder/actions/workflows/test.yaml)
[![Release](https://img.shields.io/github/v/release/mw-hbg/ha-survey-builder?label=release)](https://github.com/mw-hbg/ha-survey-builder/releases)
![Marketplace: add from link](https://img.shields.io/badge/Marketplace-add%20from%20link-41BDF5)
![Stage: experimental](https://img.shields.io/badge/stage-experimental-orange)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-support-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/mwhbg)

## English

Build surveys in Home Assistant – like Google Forms, but on your own server.
Publish them as a public page, share a short link or QR code and evaluate the
answers as charts, Excel, PDF or image. Nothing goes to a cloud service.

> **Status: in development (0.x)** – experimental until version 1.0.

### What it does

| | |
|---|---|
| **Sidebar page "Surveys"** | List of all surveys (current, archive, trash), the builder, a preview (phone, tablet, desktop), results and short links – administrators only. |
| **Builder** | Cards for headings and text, images, videos (upload or YouTube), short and long text, single and multiple choice (with "Other" and places per option), stars, scale, grid, date/time, number and page breaks. Conditions ("only show if …"), required questions, undo/redo, cancel. |
| **Public page** | Mobile-friendly page without login. Entries are kept on the device until sending. Deadline, limit of places, one answer per device, password protection, privacy notice, thank-you text, own colour and tab icon, link preview for WhatsApp & co. |
| **Answers** | Checked against the published survey (known questions only, required questions, lengths, deadline, places) with spam brakes. Push message to chosen phones for new answers. |
| **Results** | Evaluation per question and single answers; Excel, PDF and JPG export (also in the Home Assistant app). Nothing is deleted directly: answers and surveys go to a trash first. |
| **Short links** | `https://your-address/ab3k` for every survey, plus own short links to any address (custom name, optional password, pause, click counter). |
| **Services** | `survey_builder.manage` and `survey_builder.build` for automations and AI assistants (e.g. Claude) – see [FORMAT.md](FORMAT.md). |

### Installation

1. Settings → **Marketplace** → ⋮ → **Add from link** → `https://github.com/mw-hbg/ha-survey-builder`, type *Integration* (or use the button above).
2. Install **Survey Builder** and restart Home Assistant.
3. Settings → Devices & services → **Add integration** → *Survey Builder*.
4. Open **Surveys** in the sidebar.

Requirements: Home Assistant 2026.11 or newer. For people outside your home
network, Home Assistant must be reachable from the internet (e.g. Home Assistant
Cloud, a reverse proxy or a tunnel).

### Settings

Everything is set on the **Settings** button on the start page of the builder (the
dialog under Devices & services → Survey Builder → *Configure* only points there).
The settings are also saved as a file in the data folder and taken over again after a
new installation.

| Option | Meaning |
|---|---|
| Public address | Address used in links, QR codes and link previews. Empty = Home Assistant's external URL. |
| Language of the public pages | German or English (default: like Home Assistant). The builder itself follows the language of each user. |
| Push messages | All notify services and notify entities of Home Assistant. Choose which ones are offered (all services by default; notify entities are switched off until you enable them), give them your own names and mark favourites with a star (they are listed first). Per survey you pick one or more of them. |
| Name / icon in the sidebar | Default "Surveys" (German "Umfragen"). |

### Where the data lives

| What | Where | Public? |
|---|---|---|
| Surveys, answers, passwords, own links | `<config>/umfragen/` | no |
| Public pages, images, tab icons | `<config>/www/umfragen/` → `/local/umfragen/…` | yes – only what the page shows |
| Short-link table, click counter | `<config>/umfragen/kurzlinks.json`, `kurzlink_klicks.json` | no |

The folders are part of Home Assistant backups. Uninstalling the integration
keeps them; delete them yourself if you want everything gone. Browsers keep
`/local` files for up to 31 days – the page therefore always loads its data
fresh, so changes show after reloading.

### Moving from the Pyscript version

If you used the earlier survey builder made with Pyscript (`pyscript/umfragen.py`,
the dashboard card `/local/umfragen-card.js` and the integration `umfrage_kurzlink`),
Survey Builder takes over everything unchanged: surveys, answers, passwords, public
pages, long links (`/local/umfragen/<token>.html`), short links and the webhook of
the published pages.

1. Make a backup.
2. Install Survey Builder from the Marketplace (do not add it yet).
3. Rename `pyscript/umfragen.py` (e.g. to `umfragen.py.old`) – Pyscript then stops it at once.
4. Delete the folder `custom_components/umfrage_kurzlink` and remove the line `umfrage_kurzlink:` from `configuration.yaml`. The recorder exclusion `pyscript.file_umfragen_umfrage_antwort_empfangen` is no longer needed either.
5. Restart Home Assistant.
6. Add the integration. It shows how many surveys it found and takes them over.
7. Remove the resource `/local/umfragen-card.js` (Settings → Dashboards → ⋮ → Resources) and the old dashboard; the file `www/umfragen-card.js` can go. Keep `www/umfragen/`!

As long as parts of the old setup are active, Settings → **Repairs** says which.

### Privacy and security

See [SECURITY.md](SECURITY.md). In short: the builder, results and services are
for administrators only; public pages contain only what participants see (with a
password: no questions at all until the password is entered); answers are never
written to the recorder database; exports for the app are reachable only with a
login or a signed link and are deleted after 15 minutes.

### Uninstalling

Settings → Devices & services → Survey Builder → ⋮ → **Delete**, then remove it in
the Marketplace. Short links stop working; surveys and pages stay in the folders
above.

### Languages

German and English. More languages: see [TRANSLATING.md](TRANSLATING.md).

### Support

This is a hobby project. If you like it, you can support it voluntarily on
[Ko-fi](https://ko-fi.com/mwhbg) – without anything in return. Not tax-deductible.

[![Ko-fi](https://img.shields.io/badge/Ko--fi-support-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/mwhbg)

### License

MIT – see [LICENSE](LICENSE). Third-party code: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Deutsch

Umfragen in Home Assistant bauen – wie Google Forms, aber auf dem eigenen
Server. Als öffentliche Seite veröffentlichen, per Kurzlink oder QR-Code teilen
und die Antworten als Diagramme, Excel, PDF oder Bild auswerten. Nichts geht an
einen Cloud-Dienst.

> **Stand: in Entwicklung (0.x)** – experimentell bis Version 1.0.

### Was es kann

| | |
|---|---|
| **Seitenleiste „Umfragen“** | Liste aller Umfragen (Aktuell, Archiv, Papierkorb), Baukasten, Vorschau (Handy, Tablet, Desktop), Ergebnisse und Kurzlinks – nur für Administratoren. |
| **Baukasten** | Karten für Überschriften und Text, Bilder, Videos (Upload oder YouTube), Kurz- und Langtext, Einfach- und Mehrfachauswahl (mit „Sonstiges“ und Plätzen je Option), Sterne, Skala, Raster, Datum/Uhrzeit, Zahl und Seitenumbrüche. Bedingungen („nur anzeigen, wenn …“), Pflichtfragen, Rückgängig/Wiederherstellen, Abbrechen. |
| **Öffentliche Seite** | Handytaugliche Seite ohne Anmeldung. Eingaben bleiben bis zum Absenden auf dem Gerät. Frist, Platzbegrenzung, einmal pro Gerät, Passwortschutz, Datenschutzhinweis, Dankestext, eigene Farbe und eigenes Tab-Symbol, Vorschau beim Teilen per WhatsApp & Co. |
| **Antworten** | Werden gegen die veröffentlichte Umfrage geprüft (nur bekannte Fragen, Pflichtfragen, Längen, Frist, Plätze), mit Spam-Bremse. Push-Nachricht an ausgewählte Handys bei neuen Antworten. |
| **Ergebnisse** | Auswertung je Frage und Einzelantworten; Excel-, PDF- und JPG-Export (auch in der Home-Assistant-App). Nichts wird direkt gelöscht: Antworten und Umfragen landen erst im Papierkorb. |
| **Kurzlinks** | `https://deine-adresse/ab3k` für jede Umfrage, dazu eigene Kurzlinks auf beliebige Adressen (Wunschname, optional Passwort, Pausieren, Klickzähler). |
| **Dienste** | `survey_builder.manage` und `survey_builder.build` für Automationen und KI-Assistenten (z. B. Claude) – siehe [FORMAT.md](FORMAT.md). |

### Installation

1. Einstellungen → **Marketplace** → ⋮ → **Über Link hinzufügen** → `https://github.com/mw-hbg/ha-survey-builder`, Typ *Integration* (oder der Knopf oben).
2. **Survey Builder** installieren und Home Assistant neu starten.
3. Einstellungen → Geräte & Dienste → **Integration hinzufügen** → *Survey Builder*.
4. In der Seitenleiste **Umfragen** öffnen.

Voraussetzungen: Home Assistant 2026.11 oder neuer. Damit Personen außerhalb
deines Heimnetzes antworten können, muss Home Assistant aus dem Internet
erreichbar sein (z. B. Home Assistant Cloud, Reverse-Proxy oder Tunnel).

### Einstellungen

Alles wird über den Knopf **Einstellungen** auf der Startseite des Baukastens eingestellt
(der Dialog unter Geräte & Dienste → Survey Builder → *Konfigurieren* verweist nur dorthin).
Die Einstellungen werden zusätzlich als Datei im Datenordner gesichert und bei einer
Neuinstallation wieder übernommen.

| Option | Bedeutung |
|---|---|
| Öffentliche Adresse | Adresse für Links, QR-Codes und die Vorschau beim Teilen. Leer = externe URL von Home Assistant. |
| Sprache der öffentlichen Seiten | Deutsch oder Englisch (Standard: wie Home Assistant). Der Baukasten selbst folgt der Sprache der jeweiligen Person. |
| Push-Nachrichten | Alle Benachrichtigungsdienste und -entitäten von Home Assistant. Du legst fest, welche angeboten werden (standardmäßig alle Dienste; Benachrichtigungsentitäten sind aus, bis du sie einschaltest), vergibst eigene Namen und markierst Favoriten mit einem Stern (sie stehen ganz oben). Je Umfrage wählst du ein oder mehrere Ziele. |
| Name / Symbol in der Seitenleiste | Standard „Umfragen“ (auf Englisch „Surveys“). |

### Wo die Daten liegen

| Was | Wo | Öffentlich? |
|---|---|---|
| Umfragen, Antworten, Passwörter, eigene Links | `<config>/umfragen/` | nein |
| Öffentliche Seiten, Bilder, Tab-Symbole | `<config>/www/umfragen/` → `/local/umfragen/…` | ja – nur, was die Seite zeigt |
| Kurzlink-Tabelle, Klickzähler | `<config>/umfragen/kurzlinks.json`, `kurzlink_klicks.json` | nein |

Die Ordner sind Teil der Home-Assistant-Sicherungen. Beim Deinstallieren bleiben
sie erhalten; lösche sie selbst, wenn alles weg soll. Browser behalten
`/local`-Dateien bis zu 31 Tage – die Seite lädt ihre Daten deshalb immer frisch,
Änderungen sieht man nach dem Neuladen.

### Umstieg von der Pyscript-Fassung

Wer den bisherigen Umfrage-Baukasten mit Pyscript benutzt hat
(`pyscript/umfragen.py`, Dashboard-Karte `/local/umfragen-card.js` und die
Integration `umfrage_kurzlink`): Survey Builder übernimmt alles unverändert –
Umfragen, Antworten, Passwörter, öffentliche Seiten, lange Links
(`/local/umfragen/<token>.html`), Kurzlinks und den Webhook der veröffentlichten
Seiten.

1. Sicherung erstellen.
2. Survey Builder im Marketplace installieren (noch nicht hinzufügen).
3. `pyscript/umfragen.py` umbenennen (z. B. in `umfragen.py.alt`) – Pyscript beendet das Skript sofort.
4. Den Ordner `custom_components/umfrage_kurzlink` löschen und die Zeile `umfrage_kurzlink:` aus der `configuration.yaml` entfernen. Den Recorder-Ausschluss `pyscript.file_umfragen_umfrage_antwort_empfangen` braucht es auch nicht mehr.
5. Home Assistant neu starten.
6. Die Integration hinzufügen. Sie zeigt, wie viele Umfragen sie gefunden hat, und übernimmt sie.
7. Die Ressource `/local/umfragen-card.js` entfernen (Einstellungen → Dashboards → ⋮ → Ressourcen) und das alte Dashboard; die Datei `www/umfragen-card.js` kann weg. `www/umfragen/` bleibt!

Solange Teile der alten Einrichtung aktiv sind, steht unter Einstellungen →
**Reparaturen**, welche.

### Datenschutz und Sicherheit

Siehe [SECURITY.md](SECURITY.md). Kurz: Baukasten, Ergebnisse und Dienste nur für
Administratoren; öffentliche Seiten enthalten nur, was Teilnehmende sehen (mit
Passwort gar keine Fragen, bis das Passwort eingegeben ist); Antworten landen nie
in der Recorder-Datenbank; Exporte für die App sind nur mit Anmeldung oder
signiertem Link erreichbar und nach 15 Minuten gelöscht.

### Deinstallieren

Einstellungen → Geräte & Dienste → Survey Builder → ⋮ → **Löschen**, danach im
Marketplace entfernen. Kurzlinks funktionieren dann nicht mehr; Umfragen und
Seiten bleiben in den Ordnern oben.

### Sprachen

Deutsch und Englisch. Weitere Sprachen: siehe [TRANSLATING.md](TRANSLATING.md).

### Unterstützen

Das ist ein Hobbyprojekt. Wenn es dir gefällt, kannst du es freiwillig über
[Ko-fi](https://ko-fi.com/mwhbg) unterstützen – ohne Gegenleistung. Nicht
steuerlich absetzbar.

[![Ko-fi](https://img.shields.io/badge/Ko--fi-support-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/mwhbg)

### Lizenz

MIT – siehe [LICENSE](LICENSE). Fremdcode: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
