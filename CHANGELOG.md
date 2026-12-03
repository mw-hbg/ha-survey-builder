# Changelog

## Unreleased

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
