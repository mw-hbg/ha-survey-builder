# Security policy

[English](#english) · [Deutsch](#deutsch)

## English

### Reporting a vulnerability

Please **do not** open a public issue for security problems. Use GitHub's
private reporting instead: **Security → Report a vulnerability** in this
repository. This is a hobby project, so please allow a few days for an answer.

Helpful details: Survey Builder and Home Assistant version, what an attacker could
do and how to reproduce it.

### Good to know

* **Who can do what.** The builder, results, short links and both services are for
  Home Assistant administrators only (WebSocket command with `require_admin`;
  services check the calling user; automations without a user are allowed). The
  sidebar page is registered with `require_admin`.
* **Private data** – surveys, answers, passwords in plain text, own short links –
  is stored in `<config>/umfragen/`, outside `www/`, not reachable via any web
  address. Anyone with access to the configuration folder (File editor, Samba,
  SSH apps) can read it, like every other file there. It is part of backups.
* **Public files** in `<config>/www/umfragen/` contain only what the survey page
  shows. With a password, the page contains no questions: they are stored in a
  file whose name is derived from the password (PBKDF2-SHA256, 100,000 rounds,
  salt = survey token), and the link preview shows no description. Pages and data
  are written only for published surveys; surveys in the trash have no public page
  (their images stay until the survey is deleted permanently).
* **Answers** arrive through a Home Assistant webhook (no login – otherwise nobody
  could answer). Every answer is checked against the published survey (known
  questions and options only, required questions, lengths, deadline, status,
  places, password key), with a hidden spam field, a minimum filling time and
  limits of 120 answers per minute per survey and 300 per minute in total. Answers
  are not written to the recorder database or the log.
* **Short links** (`/<code>`, 3–30 characters with at least one digit, so Home
  Assistant's own pages are never taken) only redirect to published surveys or to
  `http(s)` addresses entered by an administrator. Password-protected links store
  only a SHA-256 hash in the link table; wrong passwords are limited to 8 per
  device and 40 per link in 10 minutes. Pages are sent with `noindex`,
  `no-referrer` and `no-store`.
* **Uploads** (images, videos) need an administrator, are checked by type and size
  (images 15 MB, videos 100 MB) and get random file names.
* **Exports for the Home Assistant app** (PDF/JPG) are uploaded with a one-time key
  (valid 10 minutes), stored in a private temporary folder and offered at
  `/api/survey_builder/export/<32 hex>/<name>` – only with a login or a signed
  link, only `.pdf`/`.jpg` files made by the integration, deleted after 15 minutes.
* **No connections to the outside.** The integration itself contacts no other
  server. Survey pages embed YouTube videos (via `youtube-nocookie.com`) only if a
  survey contains one.
* Restricting what a webhook or a public page can do does **not** replace
  securing Home Assistant itself (current version, strong passwords, TLS).

## Deutsch

### Sicherheitslücke melden

Bitte **kein** öffentliches Issue für Sicherheitsprobleme. Stattdessen die private
Meldung von GitHub nutzen: **Security → Report a vulnerability** in diesem Repo.
Das ist ein Hobbyprojekt, bitte ein paar Tage Zeit für die Antwort lassen.

Hilfreich: Version von Survey Builder und Home Assistant, was ein Angreifer tun
könnte und wie es sich nachstellen lässt.

### Gut zu wissen

* **Wer darf was.** Baukasten, Ergebnisse, Kurzlinks und beide Dienste nur für
  Administratoren von Home Assistant (WebSocket-Befehl mit `require_admin`; die
  Dienste prüfen den aufrufenden Benutzer; Automationen ohne Benutzer sind
  erlaubt). Die Seite in der Seitenleiste ist mit `require_admin` angelegt.
* **Private Daten** – Umfragen, Antworten, Passwörter im Klartext, eigene
  Kurzlinks – liegen in `<config>/umfragen/`, außerhalb von `www/`, unter keiner
  Web-Adresse erreichbar. Wer Zugriff auf den Konfigurationsordner hat
  (File editor, Samba, SSH-Apps), kann sie lesen wie jede andere Datei dort. Sie
  sind Teil der Sicherungen.
* **Öffentliche Dateien** in `<config>/www/umfragen/` enthalten nur, was die
  Umfrageseite zeigt. Mit Passwort enthält die Seite keine Fragen: Sie liegen in
  einer Datei, deren Name aus dem Passwort abgeleitet wird (PBKDF2-SHA256,
  100.000 Runden, Salz = Umfrage-Token), und die Vorschau beim Teilen zeigt keine
  Beschreibung. Seiten entstehen nur für veröffentlichte Umfragen; Umfragen im
  Papierkorb haben keine öffentliche Seite (ihre Bilder bleiben, bis die Umfrage
  endgültig gelöscht ist).
* **Antworten** kommen über einen Webhook von Home Assistant (ohne Anmeldung –
  sonst könnte niemand antworten). Jede Antwort wird gegen die veröffentlichte
  Umfrage geprüft (nur bekannte Fragen und Optionen, Pflichtfragen, Längen, Frist,
  Status, Plätze, Passwort-Schlüssel), mit verstecktem Spam-Feld, Mindestzeit fürs
  Ausfüllen und Grenzen von 120 Antworten pro Minute je Umfrage und 300 pro Minute
  insgesamt. Antworten landen weder in der Recorder-Datenbank noch im Log.
* **Kurzlinks** (`/<code>`, 3–30 Zeichen mit mindestens einer Ziffer, damit nie
  eine Seite von Home Assistant belegt wird) leiten nur auf veröffentlichte
  Umfragen oder auf `http(s)`-Adressen weiter, die ein Administrator eingetragen
  hat. Passwortgeschützte Links stehen in der Link-Tabelle nur als SHA-256-Hash;
  falsche Passwörter sind auf 8 je Gerät und 40 je Link in 10 Minuten begrenzt.
  Seiten werden mit `noindex`, `no-referrer` und `no-store` ausgeliefert.
* **Uploads** (Bilder, Videos) brauchen einen Administrator, werden nach Typ und
  Größe geprüft (Bilder 15 MB, Videos 100 MB) und bekommen zufällige Dateinamen.
* **Exporte für die Home-Assistant-App** (PDF/JPG) werden mit einem
  Einmal-Schlüssel (10 Minuten gültig) hochgeladen, in einem privaten temporären
  Ordner abgelegt und unter `/api/survey_builder/export/<32 hex>/<name>`
  angeboten – nur mit Anmeldung oder signiertem Link, nur von der Integration
  erzeugte `.pdf`/`.jpg`-Dateien, nach 15 Minuten gelöscht.
* **Keine Verbindungen nach außen.** Die Integration selbst spricht mit keinem
  anderen Server. Umfrageseiten binden YouTube-Videos (über
  `youtube-nocookie.com`) nur ein, wenn eine Umfrage eines enthält.
* Was ein Webhook oder eine öffentliche Seite darf, zu begrenzen, ersetzt **nicht**
  die Absicherung von Home Assistant selbst (aktuelle Version, starke Passwörter, TLS).
