"""Constants for Survey Builder."""

from __future__ import annotations

DOMAIN = "survey_builder"
NAME = "Survey Builder"

# Folders below the Home Assistant configuration directory. The names stay
# German: they were used by the former Pyscript version and existing surveys,
# public pages and links depend on them.
DATA_FOLDER = "umfragen"  # private: definitions, answers, links (NOT below www/)
PUBLIC_FOLDER = ("www", "umfragen")  # public: /local/umfragen/...
TEMPLATE_FILE = "vorlage.html"  # shipped with the integration
SETTINGS_FILE = "einstellungen.json"  # copy of the settings in the data folder (survives re-installing)

# Options
CONF_BASE_URL = "base_url"  # public address for links and link previews (empty = HA's external URL)
CONF_LANGUAGE = "language"  # language of the public survey pages: de | en
CONF_NOTIFY = (
    "notify"  # push targets: {"hidden": [services off], "shown": [entities on], "names": {id: name}, "starred": [...]}
)
CONF_PANEL_TITLE = "panel_title"  # empty = "Umfragen" / "Surveys" by system language
CONF_PANEL_ICON = "panel_icon"

# Entry data
CONF_WEBHOOK_ID = "webhook_id"

LANGUAGES = ["de", "en"]
DEFAULT_ICON = "mdi:clipboard-text-outline"

DEFAULT_OPTIONS = {
    CONF_BASE_URL: "",
    CONF_LANGUAGE: "",  # empty = by system language
    CONF_NOTIFY: {"hidden": [], "shown": [], "names": {}, "starred": []},
    CONF_PANEL_TITLE: "",
    CONF_PANEL_ICON: DEFAULT_ICON,
}

PANEL_URL = "survey-builder"
PANEL_ELEMENT = "survey-builder-panel"
FRONTEND_URL_BASE = "/survey_builder_static"
CARD_FILE = "umfragen-card.js"
PANEL_FILE = "survey-builder-panel.js"

EXPORT_URL = "/api/survey_builder/export"

# Former setup (Pyscript + own short-link integration), used to recognise a
# take-over and to warn while parts of it are still active.
OLD_SHORTLINK_DOMAIN = "umfrage_kurzlink"
OLD_PYSCRIPT_SERVICE = ("pyscript", "umfrage_verwalten")
OLD_CARD_RESOURCE = "/local/umfragen-card.js"

# Spam brakes of the public webhook (same values as before)
MAX_PER_MINUTE = 120  # per survey
MAX_TOTAL_MINUTE = 300  # all surveys together
MIN_TIME_MS = 2500  # nobody fills in a survey faster
