# Translating

[English](#english) · [Deutsch](#deutsch)

## English

Survey Builder has three groups of texts. English is the fallback for every
language that is missing.

| Group | Files | Key |
|---|---|---|
| Set-up, options, repairs, services | `custom_components/survey_builder/translations/<lang>.json` (English: also `strings.json`) | like every Home Assistant integration |
| Sidebar page and builder | `custom_components/survey_builder/frontend/i18n/<lang>.json` | the **German** text of the interface; `re:<regular expression>` for texts with numbers or names in them (`$1`, `$2` …) |
| Public survey pages | `custom_components/survey_builder/vorlage.html` (`SPRACHE_EN`) and `views.py` (`TEXTS`) | German text |

New language for the sidebar page: copy `frontend/i18n/en.json` to
`frontend/i18n/<lang>.json` and translate the values (keep the keys). The check
`translations-check` makes sure every language has the same keys and
placeholders. The public pages are German and English for now.

## Deutsch

Survey Builder hat drei Gruppen von Texten. Englisch ist der Ersatz für jede
fehlende Sprache.

| Gruppe | Dateien | Schlüssel |
|---|---|---|
| Einrichtung, Optionen, Reparaturen, Dienste | `custom_components/survey_builder/translations/<lang>.json` (Englisch: auch `strings.json`) | wie bei jeder Home-Assistant-Integration |
| Seitenleiste und Baukasten | `custom_components/survey_builder/frontend/i18n/<lang>.json` | der **deutsche** Text der Oberfläche; `re:<regulärer Ausdruck>` für Texte mit Zahlen oder Namen darin (`$1`, `$2` …) |
| Öffentliche Umfrageseiten | `custom_components/survey_builder/vorlage.html` (`SPRACHE_EN`) und `views.py` (`TEXTS`) | deutscher Text |

Neue Sprache für die Seitenleiste: `frontend/i18n/en.json` nach
`frontend/i18n/<lang>.json` kopieren und die Werte übersetzen (Schlüssel bleiben).
Die Prüfung `translations-check` sorgt dafür, dass jede Sprache dieselben
Schlüssel und Platzhalter hat. Die öffentlichen Seiten gibt es vorerst auf
Deutsch und Englisch.
