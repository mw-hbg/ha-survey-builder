# Changelog

## Unreleased

- Changed: notify entities are switched off by default; notify services stay on. Enable entities in the settings under "Push messages" (entities already chosen in a survey keep working).

---

- Geändert: Benachrichtigungsentitäten sind standardmäßig ausgeschaltet, Benachrichtigungsdienste bleiben an. Entitäten schaltest du in den Einstellungen unter „Push-Nachrichten“ ein (bereits in einer Umfrage gewählte funktionieren weiter).

## 0.4.1

- New: **Settings** button on the start page: public address, language of the public pages, name and icon in the sidebar and the push targets, in sections with a description for every element. The options dialog of Home Assistant only points to it. The settings are also saved in the data folder and taken over after a new installation.
- New: push messages can go to every notify service and notify entity (several per survey); targets can be hidden, renamed and marked with a star (starred targets are listed first, for all administrators).
- New: for a closed, already published survey the button at the bottom reads "Publish and reopen" and does both.
- New: results view with a section "Export results: Excel, PDF, JPG"; the delete button is separate.
- New: link dialog copies nothing on its own; separate buttons "Copy link" and "Copy password". QR code image with the short link above and, if there is a password, the password below (can be switched off); the downloaded image is identical.
- Fixed: the webhook of the former installation is also taken over when all surveys are closed (read from the old Pyscript file).
- Fixed: error message about a listener when removing the integration.

---

- Neu: Knopf **Einstellungen** auf der Startseite: öffentliche Adresse, Sprache der öffentlichen Seiten, Name und Symbol in der Seitenleiste und die Push-Ziele, gegliedert und mit Beschreibung zu jedem Element. Der Optionen-Dialog von Home Assistant verweist nur darauf. Die Einstellungen werden zusätzlich im Datenordner gesichert und bei einer Neuinstallation übernommen.
- Neu: Push-Nachrichten an jeden Benachrichtigungsdienst und jede Benachrichtigungsentität (mehrere je Umfrage); Ziele lassen sich ausblenden, umbenennen und mit einem Stern markieren (markierte stehen ganz oben, für alle Administratoren).
- Neu: Bei einer geschlossenen, bereits veröffentlichten Umfrage heißt der untere Knopf „Veröffentlichen und wieder öffnen“ und macht beides.
- Neu: Ergebnisansicht mit Bereich „Ergebnisse exportieren: Excel, PDF, JPG“; der Löschknopf steht separat.
- Neu: Der Link-Dialog kopiert nichts von selbst; getrennte Knöpfe „Link kopieren“ und „Passwort kopieren“. QR-Code als Bild mit dem Kurzlink darüber und, falls vorhanden, dem Passwort darunter (abschaltbar); das heruntergeladene Bild ist identisch.
- Behoben: Der Webhook der bisherigen Einrichtung wird auch übernommen, wenn alle Umfragen geschlossen sind (aus der alten Pyscript-Datei gelesen).
- Behoben: Fehlermeldung über einen Listener beim Entfernen der Integration.

## 0.4.0

- New: Survey Builder as a Home Assistant integration for the Marketplace – the survey builder formerly made with Pyscript, a dashboard card and an own short-link integration, now in one package that everybody can install.
- New: own sidebar page "Surveys" (administrators only) with the builder, preview, results and short links; the card `custom:survey-builder-card` is still available for dashboards.
- New: set-up and options in the UI: public address, language of the public pages, notify services for push messages, name and icon in the sidebar.
- New: English user interface (builder, public pages, password page of short links, push messages); German stays as it was.
- New: take-over of existing surveys: surveys, answers, passwords, public pages, long and short links and the webhook of the published pages stay unchanged. Repairs show parts of the former setup that are still active.
- New: services `survey_builder.manage` and `survey_builder.build` (administrators, automations and AI assistants).
- Changed: the builder talks to Home Assistant over its own WebSocket command – survey data and uploaded images are no longer written to the recorder database, and the recorder exclusion is no longer needed.
- Fixed: PDF export in the Home Assistant app (the media source served only images); exports now have their own download address that needs a login or a signed link.

---

- Neu: Survey Builder als Home-Assistant-Integration für den Marketplace – der bisher mit Pyscript, einer Dashboard-Karte und einer eigenen Kurzlink-Integration gebaute Umfrage-Baukasten, jetzt in einem Paket, das jeder installieren kann.
- Neu: Eigene Seite „Umfragen“ in der Seitenleiste (nur Administratoren) mit Baukasten, Vorschau, Ergebnissen und Kurzlinks; die Karte `custom:survey-builder-card` gibt es weiter für Dashboards.
- Neu: Einrichtung und Optionen in der Oberfläche: öffentliche Adresse, Sprache der öffentlichen Seiten, Benachrichtigungsdienste für Push-Nachrichten, Name und Symbol in der Seitenleiste.
- Neu: Englische Oberfläche (Baukasten, öffentliche Seiten, Passwortseite der Kurzlinks, Push-Nachrichten); Deutsch bleibt, wie es war.
- Neu: Übernahme vorhandener Umfragen: Umfragen, Antworten, Passwörter, öffentliche Seiten, lange und kurze Links und der Webhook der veröffentlichten Seiten bleiben unverändert. Reparaturen zeigen noch aktive Teile der bisherigen Einrichtung.
- Neu: Dienste `survey_builder.manage` und `survey_builder.build` (Administratoren, Automationen und KI-Assistenten).
- Geändert: Der Baukasten spricht über einen eigenen WebSocket-Befehl mit Home Assistant – Umfragedaten und hochgeladene Bilder landen nicht mehr in der Recorder-Datenbank, der Recorder-Ausschluss ist nicht mehr nötig.
- Behoben: PDF-Export in der Home-Assistant-App (die Medienquelle lieferte nur Bilder); Exporte haben jetzt eine eigene Download-Adresse, die eine Anmeldung oder einen signierten Link braucht.
